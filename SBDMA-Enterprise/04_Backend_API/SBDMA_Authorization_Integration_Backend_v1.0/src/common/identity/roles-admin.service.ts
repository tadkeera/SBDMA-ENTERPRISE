import {
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { AuthenticatedActor } from '../auth/actor.decorator';
import { DatabaseService } from '../database/database.service';

export interface CreateRoleInput {
  roleCode: string;
  roleNameAr: string;
  roleNameEn?: string;
  owningUnitId?: string;
}

const DRAFT_MARKER = 'DRAFT — PENDING INSTITUTIONAL APPROVAL';

/**
 * Role definitions, per-role permission sets, and the screen catalogue.
 * New roles inherit the DRAFT marker until the matrix is institutionally
 * approved (recorded in security.matrix_versions).
 */
@Injectable()
export class RoleAdminService {
  constructor(private readonly db: DatabaseService) {}

  async listRoles(): Promise<unknown[]> {
    const result = await this.db.query(
      `SELECT r.id, r.role_code, r.role_name_ar, r.role_name_en,
              r.is_system_role, r.owning_unit_id,
              (SELECT count(*)::int FROM core.role_permissions rp
                WHERE rp.role_id = r.id) AS permission_count
         FROM core.roles r
        ORDER BY r.role_code`,
    );
    return result.rows;
  }

  async createRole(
    actor: AuthenticatedActor,
    input: CreateRoleInput,
  ): Promise<{ roleId: string }> {
    const existing = await this.db.query(
      'SELECT id FROM core.roles WHERE role_code = $1',
      [input.roleCode],
    );
    if (existing.rows.length > 0) {
      throw new ConflictException({ code: 'ROLE_CODE_EXISTS' });
    }
    let roleId = '';
    await this.db.withActorTransaction(actor, async (client) => {
      const created = await client.query<{ id: string }>(
        `INSERT INTO core.roles(
           role_code, role_name_ar, role_name_en, is_system_role, owning_unit_id)
         VALUES ($1, $2, $3, false, $4)
         RETURNING id`,
        [
          input.roleCode,
          input.roleNameAr,
          input.roleNameEn ?? DRAFT_MARKER,
          input.owningUnitId ?? null,
        ],
      );
      roleId = created.rows[0].id;
      await client.query(
        `INSERT INTO audit.security_events(
           event_type, outcome, actor_user_id, request_id, reason_code, details)
         VALUES ('ADMIN_SECURITY_CHANGE', 'SUCCESS', $1, $2, 'ROLE_CREATED', $3::jsonb)`,
        [
          actor.userId,
          actor.requestId,
          JSON.stringify({ roleCode: input.roleCode, roleId }),
        ],
      );
    });
    return { roleId };
  }

  async setRolePermissions(
    actor: AuthenticatedActor,
    roleId: string,
    permissionCodes: string[],
  ): Promise<{ roleId: string; granted: number }> {
    const role = await this.db.query(
      'SELECT id, role_code FROM core.roles WHERE id = $1',
      [roleId],
    );
    const roleRow = role.rows[0] as { id: string; role_code: string } | undefined;
    if (!roleRow) {
      throw new NotFoundException({ code: 'ROLE_NOT_FOUND' });
    }
    const uniqueCodes = [...new Set(permissionCodes)];
    if (uniqueCodes.length > 0) {
      const found = await this.db.query<{ permission_code: string }>(
        'SELECT permission_code FROM core.permissions WHERE permission_code = ANY($1::text[])',
        [uniqueCodes],
      );
      const foundCodes = new Set(found.rows.map((r) => r.permission_code));
      const missing = uniqueCodes.filter((c) => !foundCodes.has(c));
      if (missing.length > 0) {
        throw new UnprocessableEntityException({
          code: 'UNKNOWN_PERMISSIONS',
          missing,
        });
      }
    }
    await this.db.withActorTransaction(actor, async (client) => {
      await client.query('DELETE FROM core.role_permissions WHERE role_id = $1', [
        roleId,
      ]);
      if (uniqueCodes.length > 0) {
        await client.query(
          `INSERT INTO core.role_permissions(role_id, permission_id)
           SELECT $1, p.id FROM core.permissions p
            WHERE p.permission_code = ANY($2::text[])`,
          [roleId, uniqueCodes],
        );
      }
      await client.query(
        `INSERT INTO audit.security_events(
           event_type, outcome, actor_user_id, request_id, reason_code, details)
         VALUES ('ADMIN_SECURITY_CHANGE', 'SUCCESS', $1, $2, 'ROLE_PERMISSIONS_REPLACED', $3::jsonb)`,
        [
          actor.userId,
          actor.requestId,
          JSON.stringify({
            roleCode: roleRow.role_code,
            permissionCodes: uniqueCodes,
          }),
        ],
      );
    });
    return { roleId, granted: uniqueCodes.length };
  }

  async getScreens(): Promise<unknown[]> {
    const result = await this.db.query(
      `SELECT screen_code, module_code, title_ar, title_en
         FROM security.screens
        ORDER BY module_code, screen_code`,
    );
    return result.rows;
  }

  async getRoleScreens(roleCode: string): Promise<unknown> {
    const role = await this.db.query(
      'SELECT id, role_code, role_name_ar, role_name_en FROM core.roles WHERE role_code = $1',
      [roleCode],
    );
    const roleRow = role.rows[0];
    if (!roleRow) {
      throw new NotFoundException({ code: 'ROLE_NOT_FOUND' });
    }
    const screens = await this.db.query(
      `SELECT s.screen_code, s.module_code, s.title_ar, s.title_en
         FROM security.role_screens rs
         JOIN security.screens s ON s.screen_code = rs.screen_code
        WHERE rs.role_id = $1
        ORDER BY s.module_code, s.screen_code`,
      [roleRow.id],
    );
    return { role: roleRow, screens: screens.rows };
  }

  async getMatrixVersions(): Promise<unknown[]> {
    const result = await this.db.query(
      `SELECT version, status, source_note, created_at
         FROM security.matrix_versions
        ORDER BY created_at DESC`,
    );
    return result.rows;
  }
}
