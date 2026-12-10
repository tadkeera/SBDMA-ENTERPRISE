import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  timingSafeEqual,
} from 'crypto';
import { QueryResultRow } from 'pg';
import { AuthenticatedActor } from '../auth/actor.decorator';
import { DatabaseService } from '../database/database.service';
import { IdentityError } from './identity-error';
import { PasswordHasher, validatePasswordPolicy } from './password-hasher';
import { SessionMeta, SessionService, hashToken } from './session.service';
import { TotpService } from './totp.service';

interface UserRow extends QueryResultRow {
  id: string;
  username: string;
  staff_id: string | null;
  is_active: boolean;
  account_status: string;
  password_hash: string | null;
  failed_login_count: number;
  locked_until: Date | string | null;
  must_change_password: boolean;
  mfa_enabled: boolean;
  mfa_secret_ciphertext: string | null;
  staff_active: boolean | null;
}

export type LoginResult =
  | {
      status: 'SUCCESS';
      accessToken: string;
      userId: string;
      staffId: string;
      mustChangePassword: boolean;
    }
  | { status: 'MFA_REQUIRED'; mfaToken: string };

export interface BootstrapAdminInput {
  username: string;
  displayName: string;
  staffId: string;
  password: string;
}

const USER_SELECT = `
  SELECT u.id, u.username, u.staff_id, u.is_active, u.account_status,
         u.password_hash, u.failed_login_count, u.locked_until,
         u.must_change_password, u.mfa_enabled, u.mfa_secret_ciphertext,
         s.is_active AS staff_active
    FROM core.app_users u
    LEFT JOIN core.staff s ON s.id = u.staff_id`;

/**
 * Local database-backed authentication (owner decision 2026-12-10). External
 * identity providers are not used. Every failure is indistinguishable where
 * required (unknown user vs wrong password) and every attempt is recorded in
 * security.login_attempts. Passwords exist only as salted scrypt hashes.
 */
@Injectable()
export class AuthService {
  constructor(
    private readonly db: DatabaseService,
    private readonly hasher: PasswordHasher,
    private readonly sessions: SessionService,
    private readonly totp: TotpService,
  ) {}

  async login(
    username: string,
    password: string,
    meta: SessionMeta = {},
    mfaCode?: string,
  ): Promise<LoginResult> {
    const row = await this.loadByUsername(username);
    if (!row) {
      await this.recordAttempt(username, null, 'FAILURE', meta);
      throw new IdentityError('INVALID_CREDENTIALS');
    }
    if (this.isLocked(row)) {
      await this.recordAttempt(username, row.id, 'LOCKED', meta);
      throw new IdentityError('ACCOUNT_LOCKED');
    }
    if (!row.password_hash) {
      await this.recordAttempt(username, row.id, 'FAILURE', meta);
      throw new IdentityError('INVALID_CREDENTIALS');
    }
    const passwordOk = await this.hasher.verify(password, row.password_hash);
    if (!passwordOk) {
      const locked = await this.registerFailure(row, 'FAILURE', meta);
      throw new IdentityError(locked ? 'ACCOUNT_LOCKED' : 'INVALID_CREDENTIALS');
    }
    if (!this.isAccountActive(row)) {
      await this.recordAttempt(username, row.id, 'FAILURE', {
        ...meta,
        details: { reason: 'ACCOUNT_DISABLED' },
      });
      throw new IdentityError('ACCOUNT_DISABLED');
    }
    await this.resetCounters(row.id);

    if (row.mfa_enabled) {
      if (!mfaCode) {
        const pending = await this.sessions.create(
          row.id,
          'MFA_PENDING',
          this.mfaPendingTtlMinutes(),
          meta,
        );
        await this.recordAttempt(username, row.id, 'MFA_REQUIRED', meta);
        return { status: 'MFA_REQUIRED', mfaToken: pending.token };
      }
      const mfaOk = await this.verifyMfa(row, mfaCode);
      if (!mfaOk) {
        const locked = await this.registerFailure(row, 'MFA_FAILURE', meta);
        throw new IdentityError(locked ? 'ACCOUNT_LOCKED' : 'INVALID_MFA_CODE');
      }
    }

    const full = await this.sessions.create(
      row.id,
      'FULL',
      this.sessionTtlMinutes(),
      meta,
    );
    await this.recordAttempt(username, row.id, 'SUCCESS', meta);
    return {
      status: 'SUCCESS',
      accessToken: full.token,
      userId: row.id,
      staffId: row.staff_id ?? '',
      mustChangePassword: row.must_change_password,
    };
  }

  async completeMfa(
    mfaToken: string,
    code: string,
    meta: SessionMeta = {},
  ): Promise<Extract<LoginResult, { status: 'SUCCESS' }>> {
    const pending = await this.sessions.validateMfaPending(mfaToken);
    const row = await this.loadById(pending.userId);
    if (!row || !row.mfa_enabled || !this.isAccountActive(row)) {
      throw new IdentityError('INVALID_TOKEN');
    }
    const mfaOk = await this.verifyMfa(row, code);
    if (!mfaOk) {
      const locked = await this.registerFailure(row, 'MFA_FAILURE', meta);
      throw new IdentityError(locked ? 'ACCOUNT_LOCKED' : 'INVALID_MFA_CODE');
    }
    await this.sessions.revokeByToken(mfaToken);
    const full = await this.sessions.create(
      row.id,
      'FULL',
      this.sessionTtlMinutes(),
      meta,
    );
    await this.recordAttempt(row.username, row.id, 'SUCCESS', meta);
    return {
      status: 'SUCCESS',
      accessToken: full.token,
      userId: row.id,
      staffId: row.staff_id ?? '',
      mustChangePassword: row.must_change_password,
    };
  }

  /** Builds the trusted actor from the database (permissions are display/guard hints; SQL decides). */
  async loadActor(userId: string, requestId: string): Promise<AuthenticatedActor> {
    const row = await this.loadById(userId);
    if (!row || !this.isAccountActive(row)) {
      throw new IdentityError('ACCOUNT_DISABLED');
    }
    const permResult = await this.db.query<{ permission_code: string }>(
      `SELECT DISTINCT p.permission_code
         FROM core.user_roles ur
         JOIN core.role_permissions rp ON rp.role_id = ur.role_id
         JOIN core.permissions p ON p.id = rp.permission_id
        WHERE ur.user_id = $1
          AND ur.revoked_at IS NULL
          AND (ur.effective_from IS NULL OR ur.effective_from <= CURRENT_DATE)
          AND (ur.effective_to IS NULL OR ur.effective_to >= CURRENT_DATE)
        ORDER BY p.permission_code`,
      [userId],
    );
    return {
      userId: row.id,
      staffId: row.staff_id ?? '',
      requestId,
      permissions: permResult.rows.map((r) => r.permission_code),
    };
  }

  async logout(rawToken: string): Promise<void> {
    await this.sessions.revokeByToken(rawToken);
  }

  async changePassword(
    userId: string,
    currentPassword: string,
    newPassword: string,
    keepRawToken?: string,
  ): Promise<void> {
    const policyError = validatePasswordPolicy(newPassword);
    if (policyError) {
      throw new IdentityError('WEAK_PASSWORD', policyError);
    }
    const row = await this.loadById(userId);
    if (!row || !row.password_hash) {
      throw new IdentityError('INVALID_CREDENTIALS');
    }
    if (this.isLocked(row)) {
      throw new IdentityError('ACCOUNT_LOCKED');
    }
    const ok = await this.hasher.verify(currentPassword, row.password_hash);
    if (!ok) {
      const locked = await this.registerFailure(row, 'FAILURE', {});
      throw new IdentityError(locked ? 'ACCOUNT_LOCKED' : 'INVALID_CREDENTIALS');
    }
    const hash = await this.hasher.hash(newPassword);
    await this.db.query(
      `UPDATE core.app_users
          SET password_hash = $2, password_changed_at = now(),
              must_change_password = false, failed_login_count = 0,
              locked_until = NULL
        WHERE id = $1`,
      [userId, hash],
    );
    await this.sessions.revokeAllForUserExcept(userId, keepRawToken);
  }

  async requestPasswordReset(
    adminUserId: string,
    targetUserId: string,
  ): Promise<{ resetToken: string; expiresAt: Date }> {
    const exists = await this.db.query(
      'SELECT id FROM core.app_users WHERE id = $1',
      [targetUserId],
    );
    if (exists.rows.length === 0) {
      throw new NotFoundException({ code: 'USER_NOT_FOUND' });
    }
    const token = randomBytes(32).toString('base64url');
    const ttlMinutes = Number(process.env.AUTH_PASSWORD_RESET_TTL_MINUTES ?? 60);
    const expiresAt = new Date(Date.now() + ttlMinutes * 60000);
    await this.db.query(
      `INSERT INTO security.password_resets(user_id, token_hash, expires_at, created_by)
       VALUES ($1, $2, $3, $4)`,
      [targetUserId, hashToken(token), expiresAt, adminUserId],
    );
    return { resetToken: token, expiresAt };
  }

  async redeemPasswordReset(token: string, newPassword: string): Promise<void> {
    const policyError = validatePasswordPolicy(newPassword);
    if (policyError) {
      throw new IdentityError('WEAK_PASSWORD', policyError);
    }
    if (!token?.trim()) {
      throw new IdentityError('INVALID_TOKEN');
    }
    const found = await this.db.query<{ id: string; user_id: string; username: string }>(
      `SELECT pr.id, pr.user_id, u.username
         FROM security.password_resets pr
         JOIN core.app_users u ON u.id = pr.user_id
        WHERE pr.token_hash = $1 AND pr.used_at IS NULL AND pr.expires_at > now()`,
      [hashToken(token.trim())],
    );
    const row = found.rows[0];
    if (!row) {
      throw new IdentityError('INVALID_TOKEN');
    }
    const hash = await this.hasher.hash(newPassword);
    await this.db.query(
      'UPDATE security.password_resets SET used_at = now() WHERE id = $1',
      [row.id],
    );
    await this.db.query(
      `UPDATE core.app_users
          SET password_hash = $2, password_changed_at = now(),
              must_change_password = false, failed_login_count = 0,
              locked_until = NULL
        WHERE id = $1`,
      [row.user_id, hash],
    );
    await this.sessions.revokeAllForUser(row.user_id);
    await this.recordAttempt(row.username, row.user_id, 'SUCCESS', {
      details: { passwordResetRedeemed: true },
    });
  }

  /**
   * Secure first-admin provisioning: only with the bootstrap token from the
   * environment and only while no local-password account exists yet. No
   * default password is ever shipped in the repository.
   */
  async bootstrapAdmin(
    headerToken: string | undefined,
    input: BootstrapAdminInput,
  ): Promise<{ userId: string }> {
    const envToken = process.env.AUTH_BOOTSTRAP_TOKEN ?? '';
    if (!envToken || !headerToken || !AuthService.safeEqual(headerToken, envToken)) {
      throw new ForbiddenException({ code: 'BOOTSTRAP_NOT_AUTHORIZED' });
    }
    const countResult = await this.db.query<{ c: number }>(
      'SELECT count(*)::int AS c FROM core.app_users WHERE password_hash IS NOT NULL',
    );
    if ((countResult.rows[0]?.c ?? 0) > 0) {
      throw new ConflictException({ code: 'BOOTSTRAP_ALREADY_DONE' });
    }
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
    const policyError = validatePasswordPolicy(input.password, input.username);
    if (policyError) {
      throw new BadRequestException({ code: 'WEAK_PASSWORD' });
    }
    const role = await this.db.query<{ id: string }>(
      "SELECT id FROM core.roles WHERE role_code = 'SYS_ADMIN'",
    );
    const roleRow = role.rows[0];
    if (!roleRow) {
      throw new InternalServerErrorException({ code: 'MATRIX_NOT_SEEDED' });
    }
    const hash = await this.hasher.hash(input.password);
    let newUserId = '';
    await this.db.withActorTransaction(
      { userId: randomBytes(16).toString('hex'), requestId: randomBytes(16).toString('hex') },
      async (client) => {
        const created = await client.query<{ id: string }>(
          `INSERT INTO core.app_users(
             staff_id, username, display_name, password_hash, password_changed_at,
             must_change_password, account_status, is_active)
           VALUES ($1, $2, $3, $4, now(), false, 'ACTIVE', true)
           RETURNING id`,
          [input.staffId, input.username, input.displayName, hash],
        );
        newUserId = created.rows[0].id;
        await client.query(
          `INSERT INTO core.user_roles(
             user_id, role_id, facility_id, organization_id,
             organizational_unit_id, granted_by, granted_at, grant_reason)
           VALUES ($1, $2, NULL, NULL, NULL, NULL, now(),
                   'Initial administrator provisioning (bootstrap)')`,
          [newUserId, roleRow.id],
        );
        await client.query(
          `INSERT INTO audit.security_events(
             event_type, outcome, actor_user_id, target_user_id, reason_code, details)
           VALUES ('ROLE_GRANTED', 'SUCCESS', $1, $1, 'BOOTSTRAP_ADMIN', $2::jsonb)`,
          [newUserId, JSON.stringify({ bootstrap: true, roleCode: 'SYS_ADMIN' })],
        );
      },
    );
    return { userId: newUserId };
  }

  async enrollMfa(userId: string): Promise<{ secret: string; otpauthUrl: string }> {
    const row = await this.loadById(userId);
    if (!row) throw new NotFoundException({ code: 'USER_NOT_FOUND' });
    if (row.mfa_enabled) {
      throw new ConflictException({ code: 'MFA_ALREADY_ENABLED' });
    }
    const secret = this.totp.generateSecret();
    const ciphertext = this.encryptSecret(secret);
    await this.db.query(
      'UPDATE core.app_users SET mfa_secret_ciphertext = $2 WHERE id = $1',
      [userId, ciphertext],
    );
    return {
      secret,
      otpauthUrl: this.totp.buildOtpauthUrl(secret, row.username),
    };
  }

  async confirmMfa(userId: string, code: string): Promise<void> {
    const row = await this.loadById(userId);
    if (!row || !row.mfa_secret_ciphertext) {
      throw new ConflictException({ code: 'MFA_NOT_ENROLLED' });
    }
    if (!(await this.verifyMfa(row, code))) {
      throw new IdentityError('INVALID_MFA_CODE');
    }
    await this.db.query(
      'UPDATE core.app_users SET mfa_enabled = true WHERE id = $1',
      [userId],
    );
  }

  async disableMfa(userId: string, password: string, code: string): Promise<void> {
    const row = await this.loadById(userId);
    if (!row || !row.password_hash) {
      throw new IdentityError('INVALID_CREDENTIALS');
    }
    const passwordOk = await this.hasher.verify(password, row.password_hash);
    if (!passwordOk) {
      throw new IdentityError('INVALID_CREDENTIALS');
    }
    if (!row.mfa_enabled || !(await this.verifyMfa(row, code))) {
      throw new IdentityError('INVALID_MFA_CODE');
    }
    await this.db.query(
      `UPDATE core.app_users
          SET mfa_enabled = false, mfa_secret_ciphertext = NULL
        WHERE id = $1`,
      [userId],
    );
  }

  private async loadByUsername(username: string): Promise<UserRow | null> {
    const result = await this.db.query<UserRow>(`${USER_SELECT} WHERE u.username = $1`, [
      username,
    ]);
    return result.rows[0] ?? null;
  }

  private async loadById(userId: string): Promise<UserRow | null> {
    const result = await this.db.query<UserRow>(`${USER_SELECT} WHERE u.id = $1`, [
      userId,
    ]);
    return result.rows[0] ?? null;
  }

  private isLocked(row: UserRow): boolean {
    return (
      row.locked_until !== null &&
      new Date(row.locked_until).getTime() > Date.now()
    );
  }

  private isAccountActive(row: UserRow): boolean {
    return (
      row.account_status === 'ACTIVE' &&
      row.is_active === true &&
      row.staff_active === true &&
      row.staff_id !== null
    );
  }

  private async registerFailure(
    row: UserRow,
    outcome: 'FAILURE' | 'MFA_FAILURE',
    meta: SessionMeta & { details?: Record<string, unknown> },
  ): Promise<boolean> {
    const threshold = Math.max(1, Number(process.env.AUTH_LOCKOUT_THRESHOLD ?? 5));
    const minutes = Math.max(1, Number(process.env.AUTH_LOCKOUT_MINUTES ?? 15));
    const count = (row.failed_login_count ?? 0) + 1;
    const lockedUntil =
      count >= threshold ? new Date(Date.now() + minutes * 60000) : null;
    await this.db.query(
      'UPDATE core.app_users SET failed_login_count = $2, locked_until = $3 WHERE id = $1',
      [row.id, count, lockedUntil],
    );
    await this.recordAttempt(row.username, row.id, lockedUntil ? 'LOCKED' : outcome, meta);
    return lockedUntil !== null;
  }

  private async resetCounters(userId: string): Promise<void> {
    await this.db.query(
      `UPDATE core.app_users
          SET failed_login_count = 0, locked_until = NULL, last_login_at = now()
        WHERE id = $1`,
      [userId],
    );
  }

  private async recordAttempt(
    username: string,
    userId: string | null,
    outcome: string,
    meta: SessionMeta & { details?: Record<string, unknown> },
  ): Promise<void> {
    try {
      await this.db.query(
        `INSERT INTO security.login_attempts(
           username, user_id, outcome, ip_address, user_agent, details)
         VALUES ($1, $2, $3, $4, $5, $6::jsonb)`,
        [
          username,
          userId,
          outcome,
          meta.ipAddress ?? null,
          meta.userAgent ?? null,
          JSON.stringify(meta.details ?? {}),
        ],
      );
    } catch {
      // Attempt recording is best-effort; authentication result must not change.
    }
  }

  private async verifyMfa(row: UserRow, code: string): Promise<boolean> {
    if (!row.mfa_secret_ciphertext) return false;
    const secret = this.decryptSecret(row.mfa_secret_ciphertext);
    return this.totp.verify(secret, code);
  }

  private getMfaKey(): Buffer {
    const raw = process.env.AUTH_MFA_ENCRYPTION_KEY ?? '';
    if (/^[0-9a-fA-F]{64}$/.test(raw)) return Buffer.from(raw, 'hex');
    const decoded = Buffer.from(raw, 'base64');
    if (decoded.length === 32) return decoded;
    throw new IdentityError(
      'IDENTITY_PROVIDER_UNAVAILABLE',
      'AUTH_MFA_ENCRYPTION_KEY is not configured',
    );
  }

  private encryptSecret(plainText: string): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.getMfaKey(), iv);
    const encrypted = Buffer.concat([
      cipher.update(plainText, 'utf8'),
      cipher.final(),
    ]);
    const tag = cipher.getAuthTag();
    return [
      iv.toString('base64'),
      tag.toString('base64'),
      encrypted.toString('base64'),
    ].join('.');
  }

  private decryptSecret(stored: string): string {
    const parts = stored.split('.');
    if (parts.length !== 3) {
      throw new IdentityError('IDENTITY_PROVIDER_UNAVAILABLE', 'Stored MFA secret is malformed');
    }
    const [ivB64, tagB64, cipherB64] = parts;
    const decipher = createDecipheriv(
      'aes-256-gcm',
      this.getMfaKey(),
      Buffer.from(ivB64, 'base64'),
    );
    decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
    return Buffer.concat([
      decipher.update(Buffer.from(cipherB64, 'base64')),
      decipher.final(),
    ]).toString('utf8');
  }

  private sessionTtlMinutes(): number {
    return Math.max(1, Number(process.env.AUTH_SESSION_TTL_MINUTES ?? 480));
  }

  private mfaPendingTtlMinutes(): number {
    return Math.max(1, Number(process.env.AUTH_MFA_PENDING_TTL_MINUTES ?? 5));
  }

  private static safeEqual(a: string, b: string): boolean {
    const ba = Buffer.from(a, 'utf8');
    const bb = Buffer.from(b, 'utf8');
    return ba.length === bb.length && timingSafeEqual(ba, bb);
  }
}
