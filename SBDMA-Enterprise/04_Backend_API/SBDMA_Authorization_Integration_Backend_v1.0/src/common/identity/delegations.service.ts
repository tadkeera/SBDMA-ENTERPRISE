import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { PoolClient, QueryResultRow } from 'pg';
import { AuthenticatedActor } from '../auth/actor.decorator';
import { DatabaseService } from '../database/database.service';

export interface CreateDelegationInput {
  delegateUserId: string;
  permissionCodes: string[];
  organizationId?: string;
  facilityId?: string;
  startsAt: string;
  endsAt: string;
  documentRef?: string;
  reason?: string;
}

interface DelegationRow extends QueryResultRow {
  id: string;
  delegator_user_id: string;
  delegate_user_id: string;
  permission_codes: string[];
  organization_id: string | null;
  facility_id: string | null;
  starts_at: string;
  ends_at: string;
  status: string;
  document_ref: string | null;
  reason: string | null;
  approved_by: string | null;
  approved_at: string | null;
  revoked_by: string | null;
  revoked_at: string | null;
  revoke_reason: string | null;
  created_at: string;
  updated_at: string;
}

const ADMIN_PERMISSION = 'security.users.manage';

/**
 * Phase 11 delegation management. A delegation is a time-bound, explicitly
 * approved transfer of a permission subset from delegator to delegate.
 * Approval by a different administrator is mandatory, a delegator can never
 * delegate permissions they do not hold, and enforcement lives in
 * security.require_permission (expired/revoked delegations never authorize).
 */
@Injectable()
export class DelegationsService {
  constructor(private readonly db: DatabaseService) {}

  private isAdmin(actor: AuthenticatedActor): boolean {
    return (
      Array.isArray(actor.permissions) &&
      actor.permissions.includes(ADMIN_PERMISSION)
    );
  }

  private async heldPermissionCodes(userId: string): Promise<string[]> {
    const res = await this.db.query<{ permission_code: string }>(
      `SELECT DISTINCT p.permission_code
         FROM core.user_roles ur
         JOIN core.role_permissions rp ON rp.role_id = ur.role_id
         JOIN core.permissions p ON p.id = rp.permission_id
        WHERE ur.user_id = $1 AND ur.revoked_at IS NULL`,
      [userId],
    );
    return res.rows.map((r) => r.permission_code);
  }

  private async audit(
    client: PoolClient,
    actor: AuthenticatedActor,
    code: string,
    delegationId: string,
  ): Promise<void> {
    await client.query(
      `INSERT INTO security.authorization_action_history(
         actor_user_id, permission_code, entity_schema, entity_table, entity_id)
       VALUES ($1, $2, 'security', 'delegations', $3)`,
      [actor.userId, code, delegationId],
    );
  }

  private toDto(row: DelegationRow) {
    return {
      id: row.id,
      delegatorUserId: row.delegator_user_id,
      delegateUserId: row.delegate_user_id,
      permissionCodes: row.permission_codes,
      organizationId: row.organization_id,
      facilityId: row.facility_id,
      startsAt: row.starts_at,
      endsAt: row.ends_at,
      status: row.status,
      documentRef: row.document_ref,
      reason: row.reason,
      approvedBy: row.approved_by,
      approvedAt: row.approved_at,
      revokedBy: row.revoked_by,
      revokedAt: row.revoked_at,
      revokeReason: row.revoke_reason,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  private async findDelegation(id: string): Promise<DelegationRow> {
    const res = await this.db.query<DelegationRow>(
      'SELECT * FROM security.delegations WHERE id = $1',
      [id],
    );
    const row = res.rows[0];
    if (!row) {
      throw new NotFoundException({ code: 'DELEGATION_NOT_FOUND' });
    }
    return row;
  }

  async createDelegation(
    actor: AuthenticatedActor,
    input: CreateDelegationInput,
  ): Promise<{ id: string; status: string }> {
    if (input.delegateUserId === actor.userId) {
      throw new BadRequestException({ code: 'DELEGATION_SELF_FORBIDDEN' });
    }
    const startsAt = new Date(input.startsAt);
    const endsAt = new Date(input.endsAt);
    if (
      Number.isNaN(startsAt.getTime()) ||
      Number.isNaN(endsAt.getTime()) ||
      endsAt.getTime() <= startsAt.getTime()
    ) {
      throw new BadRequestException({ code: 'DELEGATION_WINDOW_INVALID' });
    }
    const permissionCodes = [
      ...new Set(
        (input.permissionCodes ?? [])
          .map((c) => c.trim())
          .filter((c) => c.length > 0),
      ),
    ];
    if (permissionCodes.length === 0) {
      throw new BadRequestException({ code: 'DELEGATION_PERMISSIONS_EMPTY' });
    }
    const delegate = await this.db.query(
      'SELECT id FROM core.app_users WHERE id = $1 AND is_active',
      [input.delegateUserId],
    );
    if (delegate.rows.length === 0) {
      throw new NotFoundException({ code: 'DELEGATE_NOT_FOUND' });
    }
    const held = await this.heldPermissionCodes(actor.userId);
    const missing = permissionCodes.filter((c) => !held.includes(c));
    if (missing.length > 0) {
      throw new UnprocessableEntityException({
        code: 'DELEGATION_PERMISSION_EXCESS',
        missing,
      });
    }
    let newId = '';
    await this.db.withActorTransaction(actor, async (client) => {
      const created = await client.query<{ id: string }>(
        `INSERT INTO security.delegations(
           delegator_user_id, delegate_user_id, permission_codes,
           organization_id, facility_id, starts_at, ends_at,
           document_ref, reason)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         RETURNING id`,
        [
          actor.userId,
          input.delegateUserId,
          permissionCodes,
          input.organizationId ?? null,
          input.facilityId ?? null,
          startsAt.toISOString(),
          endsAt.toISOString(),
          input.documentRef ?? null,
          input.reason ?? null,
        ],
      );
      newId = created.rows[0].id;
      await this.audit(client, actor, 'security.delegations.create', newId);
    });
    return { id: newId, status: 'PENDING_APPROVAL' };
  }

  async decideDelegation(
    actor: AuthenticatedActor,
    id: string,
    decision: 'ACTIVE' | 'REJECTED',
  ): Promise<{ id: string; status: string }> {
    const row = await this.findDelegation(id);
    if (row.delegator_user_id === actor.userId) {
      throw new ForbiddenException({ code: 'DELEGATION_SELF_APPROVAL_FORBIDDEN' });
    }
    if (row.status !== 'PENDING_APPROVAL') {
      throw new ConflictException({ code: 'DELEGATION_NOT_PENDING' });
    }
    await this.db.withActorTransaction(actor, async (client) => {
      await client.query(
        `UPDATE security.delegations
            SET status = $2, approved_by = $3, approved_at = clock_timestamp(),
                updated_at = clock_timestamp()
          WHERE id = $1`,
        [id, decision, actor.userId],
      );
      await this.audit(
        client,
        actor,
        decision === 'ACTIVE'
          ? 'security.delegations.approve'
          : 'security.delegations.reject',
        id,
      );
    });
    return { id, status: decision };
  }

  async revokeDelegation(
    actor: AuthenticatedActor,
    id: string,
    reason?: string,
  ): Promise<{ id: string; status: string }> {
    const row = await this.findDelegation(id);
    if (row.delegator_user_id !== actor.userId && !this.isAdmin(actor)) {
      throw new ForbiddenException({ code: 'DELEGATION_REVOKE_FORBIDDEN' });
    }
    if (row.status === 'REVOKED' || row.status === 'REJECTED') {
      throw new ConflictException({ code: 'DELEGATION_NOT_REVOCABLE' });
    }
    await this.db.withActorTransaction(actor, async (client) => {
      await client.query(
        `UPDATE security.delegations
            SET status = 'REVOKED', revoked_by = $2, revoked_at = clock_timestamp(),
                revoke_reason = $3, updated_at = clock_timestamp()
          WHERE id = $1`,
        [id, actor.userId, reason ?? null],
      );
      await this.audit(client, actor, 'security.delegations.revoke', id);
    });
    return { id, status: 'REVOKED' };
  }

  async listDelegations(actor: AuthenticatedActor, scope?: string) {
    const seeAll = scope === 'all' && this.isAdmin(actor);
    const res = seeAll
      ? await this.db.query<DelegationRow>(
          'SELECT * FROM security.delegations ORDER BY created_at DESC LIMIT 200',
        )
      : await this.db.query<DelegationRow>(
          `SELECT * FROM security.delegations
            WHERE delegator_user_id = $1 OR delegate_user_id = $1
            ORDER BY created_at DESC LIMIT 200`,
          [actor.userId],
        );
    return res.rows.map((r) => this.toDto(r));
  }

  async getDelegation(actor: AuthenticatedActor, id: string) {
    const row = await this.findDelegation(id);
    const involved =
      row.delegator_user_id === actor.userId ||
      row.delegate_user_id === actor.userId;
    if (!involved && !this.isAdmin(actor)) {
      throw new NotFoundException({ code: 'DELEGATION_NOT_FOUND' });
    }
    return this.toDto(row);
  }
}
