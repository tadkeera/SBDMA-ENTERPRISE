import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { PoolClient, QueryResultRow } from 'pg';
import { AuthenticatedActor } from '../auth/actor.decorator';
import { DatabaseService } from '../database/database.service';
import { PasswordHasher, validatePasswordPolicy } from './password-hasher';

export interface RoleAssignmentInput {
  roleId: string;
  organizationId?: string;
  organizationalUnitId?: string;
  facilityId?: string;
  effectiveFrom?: string;
  effectiveTo?: string;
  grantReason?: string;
}

export interface CreateUserInput {
  username: string;
  displayName: string;
  staffId: string;
  initialPassword: string;
  assignments?: RoleAssignmentInput[];
}

export type AccountStatus = 'ACTIVE' | 'SUSPENDED' | 'DEACTIVATED';

export interface AssignmentConflict {
  type: 'SELF_ESCALATION' | 'SOD_PAIR';
  roleCode?: string;
  ruleCode?: string;
  firstPermission?: string;
  secondPermission?: string;
}

interface RolePermRow extends QueryResultRow {
  permission_code: string;
}

const PRIVILEGED_PERMISSIONS = [
  'security.users.manage',
  'security.roles.manage',
  'security.roles.assign',
];

/**
 * User and role-assignment administration. Every sensitive mutation runs in
 * one actor transaction with an append-only audit event, and role conflicts
 * (SoD pairs and self-escalation) are detected before anything is saved.
 */
@Injectable()
export class UserAdminService {
  constructor(
    private readonly db: DatabaseService,
    private readonly hasher: PasswordHasher,
  ) {}

  async createUser(
    actor: AuthenticatedActor,
    input: CreateUserInput,
  ): Promise<{ userId: string }> {
    const staff = await this.db.query<{ id: string; is_active: boolean }>(
      'SELECT id, is_active FROM core.staff WHERE id = $1',
      [input.staffId],
    );
    const staffRow = staff.rows[0];
    if (!staffRow || !staffRow.is_active) {
      throw new UnprocessableEntityException({
        code: 'STAFF_NOT_FOUND_OR_INACTIVE',
      });
    }
    const existing = await this.db.query(
      'SELECT id FROM core.app_users WHERE username = $1',
      [input.username],
    );
    if (existing.rows.length > 0) {
      throw new ConflictException({ code: 'USERNAME_EXISTS' });
    }
    const policyError = validatePasswordPolicy(
      input.initialPassword,
      input.username,
    );
    if (policyError) {
      throw new BadRequestException({ code: 'WEAK_PASSWORD' });
    }
    const assignments = input.assignments ?? [];
    this.assertScopeWindow(assignments);
    const conflicts = await this.detectConflicts(actor.userId, null, assignments);
    if (conflicts.length > 0) {
      throw new ConflictException({
        code: 'ROLE_ASSIGNMENT_CONFLICT',
        conflicts,
      });
    }
    const hash = await this.hasher.hash(input.initialPassword);
    let newUserId = '';
    await this.db.withActorTransaction(actor, async (client) => {
      const created = await client.query<{ id: string }>(
        `INSERT INTO core.app_users(
           staff_id, username, display_name, password_hash,
           must_change_password, account_status, is_active)
         VALUES ($1, $2, $3, $4, true, 'ACTIVE', true)
         RETURNING id`,
        [input.staffId, input.username, input.displayName, hash],
      );
      newUserId = created.rows[0].id;
      for (const assignment of assignments) {
        await this.insertAssignment(client, actor, newUserId, assignment);
      }
    });
    return { userId: newUserId };
  }

  async assignRoles(
    actor: AuthenticatedActor,
    userId: string,
    assignments: RoleAssignmentInput[],
  ): Promise<{ assigned: number }> {
    const user = await this.db.query(
      'SELECT id FROM core.app_users WHERE id = $1',
      [userId],
    );
    if (user.rows.length === 0) {
      throw new NotFoundException({ code: 'USER_NOT_FOUND' });
    }
    this.assertScopeWindow(assignments);
    const conflicts = await this.detectConflicts(actor.userId, userId, assignments);
    if (conflicts.length > 0) {
      throw new ConflictException({
        code: 'ROLE_ASSIGNMENT_CONFLICT',
        conflicts,
      });
    }
    await this.db.withActorTransaction(actor, async (client) => {
      for (const assignment of assignments) {
        await client.query(
          `UPDATE core.user_roles SET revoked_at = now()
            WHERE user_id = $1 AND role_id = $2 AND revoked_at IS NULL
              AND organization_id IS NOT DISTINCT FROM $3
              AND organizational_unit_id IS NOT DISTINCT FROM $4
              AND facility_id IS NOT DISTINCT FROM $5`,
          [
            userId,
            assignment.roleId,
            assignment.organizationId ?? null,
            assignment.organizationalUnitId ?? null,
            assignment.facilityId ?? null,
          ],
        );
        await this.insertAssignment(client, actor, userId, assignment);
      }
    });
    return { assigned: assignments.length };
  }

  async revokeRole(
    actor: AuthenticatedActor,
    userId: string,
    scope: {
      roleId: string;
      organizationId?: string;
      organizationalUnitId?: string;
      facilityId?: string;
    },
  ): Promise<{ revoked: boolean }> {
    let revoked = false;
    await this.db.withActorTransaction(actor, async (client) => {
      const updated = await client.query(
        `UPDATE core.user_roles SET revoked_at = now()
          WHERE user_id = $1 AND role_id = $2 AND revoked_at IS NULL
            AND organization_id IS NOT DISTINCT FROM $3
            AND organizational_unit_id IS NOT DISTINCT FROM $4
            AND facility_id IS NOT DISTINCT FROM $5`,
        [
          userId,
          scope.roleId,
          scope.organizationId ?? null,
          scope.organizationalUnitId ?? null,
          scope.facilityId ?? null,
        ],
      );
      revoked = (updated.rowCount ?? 0) > 0;
      if (!revoked) {
        throw new NotFoundException({ code: 'ASSIGNMENT_NOT_FOUND' });
      }
      await this.audit(client, actor, 'ROLE_REVOKED', userId, {
        roleId: scope.roleId,
      });
    });
    return { revoked };
  }

  async setAccountStatus(
    actor: AuthenticatedActor,
    userId: string,
    status: AccountStatus,
    reason?: string,
  ): Promise<{ userId: string; status: AccountStatus }> {
    await this.db.withActorTransaction(actor, async (client) => {
      const updated = await client.query(
        `UPDATE core.app_users
            SET account_status = $2, is_active = ($2 = 'ACTIVE')
          WHERE id = $1`,
        [userId, status],
      );
      if ((updated.rowCount ?? 0) === 0) {
        throw new NotFoundException({ code: 'USER_NOT_FOUND' });
      }
      if (status !== 'ACTIVE') {
        await client.query(
          `UPDATE security.sessions SET revoked_at = now()
            WHERE user_id = $1 AND revoked_at IS NULL`,
          [userId],
        );
      }
      await this.audit(client, actor, 'ADMIN_SECURITY_CHANGE', userId, {
        action: 'ACCOUNT_STATUS_CHANGED',
        status,
        reason: reason ?? null,
      });
    });
    return { userId, status };
  }

  async listUsers(
    search = '',
    accountStatus = '',
    limit = 100,
  ): Promise<unknown[]> {
    const safeLimit = Math.min(200, Math.max(1, limit));
    const result = await this.db.query(
      `SELECT u.id, u.username, u.display_name, u.staff_id, u.is_active,
              u.account_status, u.must_change_password, u.locked_until,
              u.mfa_enabled, u.last_login_at
         FROM core.app_users u
        WHERE ($1 = '' OR u.username ILIKE '%' || $1 || '%')
          AND ($2 = '' OR u.account_status = $2)
        ORDER BY u.username
        LIMIT $3`,
      [search, accountStatus, safeLimit],
    );
    return result.rows;
  }

  async getEffectivePermissions(userId: string): Promise<unknown> {
    const userResult = await this.db.query(
      `SELECT u.id, u.username, u.display_name, u.staff_id,
              u.account_status, u.must_change_password, u.mfa_enabled
         FROM core.app_users u
        WHERE u.id = $1`,
      [userId],
    );
    const user = userResult.rows[0] as
      | {
          id: string;
          username: string;
          display_name: string;
          staff_id: string | null;
          account_status: string;
          must_change_password: boolean;
          mfa_enabled: boolean;
        }
      | undefined;
    if (!user) {
      throw new NotFoundException({ code: 'USER_NOT_FOUND' });
    }
    const assignments = await this.db.query(
      `SELECT ur.id, r.role_code, r.role_name_ar,
              ur.organization_id, ur.organizational_unit_id, ur.facility_id,
              ur.effective_from, ur.effective_to, ur.granted_at,
              ur.grant_reason, gb.username AS granted_by_username
         FROM core.user_roles ur
         JOIN core.roles r ON r.id = ur.role_id
         LEFT JOIN core.app_users gb ON gb.id = ur.granted_by
        WHERE ur.user_id = $1 AND ur.revoked_at IS NULL
          AND (ur.effective_from IS NULL OR ur.effective_from <= CURRENT_DATE)
          AND (ur.effective_to IS NULL OR ur.effective_to >= CURRENT_DATE)
        ORDER BY ur.granted_at DESC`,
      [userId],
    );
    const permissions = await this.db.query<RolePermRow>(
      `SELECT DISTINCT p.permission_code
         FROM core.user_roles ur
         JOIN core.role_permissions rp ON rp.role_id = ur.role_id
         JOIN core.permissions p ON p.id = rp.permission_id
        WHERE ur.user_id = $1 AND ur.revoked_at IS NULL
          AND (ur.effective_from IS NULL OR ur.effective_from <= CURRENT_DATE)
          AND (ur.effective_to IS NULL OR ur.effective_to >= CURRENT_DATE)
        ORDER BY p.permission_code`,
      [userId],
    );
    const screens = await this.db.query(
      `SELECT DISTINCT s.screen_code, s.module_code, s.title_ar
         FROM core.user_roles ur
         JOIN security.role_screens rs ON rs.role_id = ur.role_id
         JOIN security.screens s ON s.screen_code = rs.screen_code
        WHERE ur.user_id = $1 AND ur.revoked_at IS NULL
          AND (ur.effective_from IS NULL OR ur.effective_from <= CURRENT_DATE)
          AND (ur.effective_to IS NULL OR ur.effective_to >= CURRENT_DATE)
        ORDER BY s.module_code, s.screen_code`,
      [userId],
    );
    return {
      user: {
        id: user.id,
        username: user.username,
        displayName: user.display_name,
        staffId: user.staff_id,
        accountStatus: user.account_status,
        mustChangePassword: user.must_change_password,
        mfaEnabled: user.mfa_enabled,
      },
      assignments: assignments.rows,
      permissions: permissions.rows.map((r) => r.permission_code),
      screens: screens.rows,
    };
  }

  private assertScopeWindow(assignments: RoleAssignmentInput[]): void {
    for (const a of assignments) {
      const scopes = [a.organizationId, a.organizationalUnitId, a.facilityId].filter(
        (v) => v !== undefined && v !== null,
      ).length;
      if (scopes > 1) {
        throw new BadRequestException({ code: 'SCOPE_INVALID' });
      }
      if (
        a.effectiveFrom &&
        a.effectiveTo &&
        a.effectiveTo < a.effectiveFrom
      ) {
        throw new BadRequestException({ code: 'EFFECTIVE_WINDOW_INVALID' });
      }
    }
  }

  private async detectConflicts(
    actorUserId: string,
    targetUserId: string | null,
    proposed: RoleAssignmentInput[],
  ): Promise<AssignmentConflict[]> {
    const conflicts: AssignmentConflict[] = [];
    const proposedRoleIds = proposed.map((p) => p.roleId);
    if (proposedRoleIds.length === 0) return conflicts;

    const proposedPerms = await this.permissionsForRoles(proposedRoleIds);

    if (targetUserId !== null && actorUserId === targetUserId) {
      const escalating = proposedPerms.filter((p) =>
        PRIVILEGED_PERMISSIONS.includes(p),
      );
      if (escalating.length > 0) {
        conflicts.push({ type: 'SELF_ESCALATION' });
      }
    }

    let combined = new Set<string>(proposedPerms);
    if (targetUserId !== null) {
      const existing = await this.db.query<RolePermRow>(
        `SELECT DISTINCT p.permission_code
           FROM core.user_roles ur
           JOIN core.role_permissions rp ON rp.role_id = ur.role_id
           JOIN core.permissions p ON p.id = rp.permission_id
          WHERE ur.user_id = $1 AND ur.revoked_at IS NULL
            AND (ur.effective_from IS NULL OR ur.effective_from <= CURRENT_DATE)
            AND (ur.effective_to IS NULL OR ur.effective_to >= CURRENT_DATE)`,
        [targetUserId],
      );
      combined = new Set([
        ...combined,
        ...existing.rows.map((r) => r.permission_code),
      ]);
    }

    const rules = await this.db.query<{
      rule_code: string;
      first_permission_code: string;
      second_permission_code: string;
    }>(
      `SELECT rule_code, first_permission_code, second_permission_code
         FROM security.sod_rules
        WHERE is_active AND is_blocking`,
    );
    for (const rule of rules.rows) {
      if (
        combined.has(rule.first_permission_code) &&
        combined.has(rule.second_permission_code)
      ) {
        conflicts.push({
          type: 'SOD_PAIR',
          ruleCode: rule.rule_code,
          firstPermission: rule.first_permission_code,
          secondPermission: rule.second_permission_code,
        });
      }
    }
    return conflicts;
  }

  private async permissionsForRoles(roleIds: string[]): Promise<string[]> {
    const result = await this.db.query<RolePermRow>(
      `SELECT DISTINCT p.permission_code
         FROM core.role_permissions rp
         JOIN core.permissions p ON p.id = rp.permission_id
        WHERE rp.role_id = ANY($1::uuid[])`,
      [roleIds],
    );
    return result.rows.map((r) => r.permission_code);
  }

  private async insertAssignment(
    client: PoolClient,
    actor: AuthenticatedActor,
    userId: string,
    assignment: RoleAssignmentInput,
  ): Promise<void> {
    await client.query(
      `INSERT INTO core.user_roles(
         user_id, role_id, facility_id, organization_id,
         organizational_unit_id, granted_by, granted_at,
         effective_from, effective_to, grant_reason)
       VALUES ($1, $2, $3, $4, $5, $6, now(), $7, $8, $9)`,
      [
        userId,
        assignment.roleId,
        assignment.facilityId ?? null,
        assignment.organizationId ?? null,
        assignment.organizationalUnitId ?? null,
        actor.userId,
        assignment.effectiveFrom ?? null,
        assignment.effectiveTo ?? null,
        assignment.grantReason ?? null,
      ],
    );
    await this.audit(client, actor, 'ROLE_GRANTED', userId, {
      roleId: assignment.roleId,
      organizationId: assignment.organizationId ?? null,
      organizationalUnitId: assignment.organizationalUnitId ?? null,
      facilityId: assignment.facilityId ?? null,
      effectiveFrom: assignment.effectiveFrom ?? null,
      effectiveTo: assignment.effectiveTo ?? null,
    });
  }

  private async audit(
    client: PoolClient,
    actor: AuthenticatedActor,
    eventType: string,
    targetUserId: string,
    details: Record<string, unknown>,
  ): Promise<void> {
    await client.query(
      `INSERT INTO audit.security_events(
         event_type, outcome, actor_user_id, target_user_id, request_id, details)
       VALUES ($1, 'SUCCESS', $2, $3, $4, $5::jsonb)`,
      [eventType, actor.userId, targetUserId, actor.requestId, JSON.stringify(details)],
    );
  }
}
