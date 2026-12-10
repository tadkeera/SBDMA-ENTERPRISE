import { QueryResultRow } from 'pg';
import { DatabaseService } from '../database/database.service';
import { AccountLinker, LinkedAccount } from './account-linker.interface';

interface LinkRow extends QueryResultRow {
  identity_id: string;
  identity_status: string;
  user_id: string;
  staff_id: string | null;
  user_active: boolean;
  staff_active: boolean | null;
}

interface PermissionRow extends QueryResultRow {
  permission_code: string;
}

/**
 * Links verified provider identities to local users through
 * security.external_identities (contract sections 3 and 7). Never creates
 * accounts automatically. DISABLED links and inactive user/staff surface as
 * isActive=false so the caller maps them to ACCOUNT_DISABLED; UNLINKED and
 * missing rows surface as null (ACCOUNT_NOT_LINKED).
 */
export class DatabaseAccountLinker implements AccountLinker {
  constructor(private readonly db: DatabaseService) {}

  async findActiveUser(
    issuer: string,
    subject: string,
  ): Promise<LinkedAccount | null> {
    const result = await this.db.query<LinkRow>(
      `SELECT ei.id AS identity_id,
              ei.identity_status,
              u.id AS user_id,
              u.staff_id,
              u.is_active AS user_active,
              s.is_active AS staff_active
         FROM security.external_identities ei
         JOIN core.app_users u ON u.id = ei.user_id
         LEFT JOIN core.staff s ON s.id = u.staff_id
        WHERE ei.issuer = $1 AND ei.subject = $2`,
      [issuer, subject],
    );
    const row = result.rows[0];
    if (!row || row.identity_status === 'UNLINKED') {
      return null;
    }
    const isActive =
      row.identity_status === 'ACTIVE' &&
      row.user_active === true &&
      row.staff_active === true &&
      row.staff_id !== null;
    let permissions: string[] = [];
    if (isActive) {
      const permResult = await this.db.query<PermissionRow>(
        `SELECT DISTINCT p.permission_code
           FROM core.user_roles ur
           JOIN core.role_permissions rp ON rp.role_id = ur.role_id
           JOIN core.permissions p ON p.id = rp.permission_id
          WHERE ur.user_id = $1 AND ur.revoked_at IS NULL
          ORDER BY p.permission_code`,
        [row.user_id],
      );
      permissions = permResult.rows.map((r) => r.permission_code);
    }
    return {
      userId: row.user_id,
      staffId: row.staff_id ?? '',
      isActive,
      permissions,
      identityId: row.identity_id,
    };
  }

  async touchLastSeen(identityId: string): Promise<void> {
    // No last_seen_at column exists; updated_at (plus its trigger) records it.
    await this.db.query(
      'UPDATE security.external_identities SET updated_at = now() WHERE id = $1',
      [identityId],
    );
  }
}
