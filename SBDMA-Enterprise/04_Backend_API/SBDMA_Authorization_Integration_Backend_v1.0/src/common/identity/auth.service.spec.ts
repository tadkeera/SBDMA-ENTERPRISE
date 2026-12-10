import { PasswordHasher } from './password-hasher';
import { AuthService } from './auth.service';
import { TotpService } from './totp.service';

const PASSWORD = 'Correct-Horse-1!';

async function setup(userOverrides: Record<string, unknown> = {}) {
  const storedHash = await new PasswordHasher().hash(PASSWORD);
  const userRow = {
    id: 'user-1',
    username: 'phase4_active',
    staff_id: 'staff-1',
    is_active: true,
    account_status: 'ACTIVE',
    password_hash: storedHash,
    failed_login_count: 0,
    locked_until: null,
    must_change_password: false,
    mfa_enabled: false,
    mfa_secret_ciphertext: null,
    staff_active: true,
    ...userOverrides,
  };
  const updates: unknown[][] = [];
  const db = {
    query: jest.fn(async (sql: string, params?: unknown[]) => {
      if (sql.includes('security.login_attempts')) return { rows: [] };
      if (sql.includes('UPDATE core.app_users')) {
        updates.push(params ?? []);
        return { rows: [], rowCount: 1 };
      }
      if (sql.includes('FROM core.app_users')) {
        if (params?.[0] === 'ghost') return { rows: [] };
        return { rows: [userRow] };
      }
      if (sql.includes('permission_code')) {
        return { rows: [{ permission_code: 'inventory.receive' }] };
      }
      return { rows: [] };
    }),
  };
  const sessions = {
    create: jest.fn().mockResolvedValue({ token: 'session-token', sessionId: 's1' }),
    validateMfaPending: jest.fn().mockResolvedValue({ sessionId: 's1', userId: 'user-1' }),
    revokeByToken: jest.fn().mockResolvedValue(undefined),
    revokeAllForUser: jest.fn().mockResolvedValue(undefined),
    revokeAllForUserExcept: jest.fn().mockResolvedValue(undefined),
  };
  const service = new AuthService(
    db as never,
    new PasswordHasher(),
    sessions as never,
    new TotpService(),
  );
  return { service, db, sessions, userRow, updates };
}

describe('AuthService.login', () => {
  it('logs in an active user and creates a FULL session', async () => {
    const { service, sessions } = await setup();
    const result = await service.login('phase4_active', PASSWORD, {});
    expect(result).toMatchObject({ status: 'SUCCESS', accessToken: 'session-token' });
    expect(sessions.create).toHaveBeenCalledWith('user-1', 'FULL', expect.any(Number), {});
  });

  it('rejects a wrong password and increments the failure counter', async () => {
    const { service, updates } = await setup();
    await expect(service.login('phase4_active', 'Wrong-Horse-1!', {})).rejects.toMatchObject({
      code: 'INVALID_CREDENTIALS',
    });
    expect(updates.some((p) => p[1] === 1)).toBe(true);
  });

  it('locks the account when the threshold is reached', async () => {
    const { service } = await setup({ failed_login_count: 4 });
    await expect(service.login('phase4_active', 'Wrong-Horse-1!', {})).rejects.toMatchObject({
      code: 'ACCOUNT_LOCKED',
    });
  });

  it('rejects a currently locked account even with the correct password', async () => {
    const { service, sessions } = await setup({
      locked_until: new Date(Date.now() + 600_000),
    });
    await expect(service.login('phase4_active', PASSWORD, {})).rejects.toMatchObject({
      code: 'ACCOUNT_LOCKED',
    });
    expect(sessions.create).not.toHaveBeenCalled();
  });

  it('returns the same error for an unknown username', async () => {
    const { service } = await setup();
    await expect(service.login('ghost', PASSWORD, {})).rejects.toMatchObject({
      code: 'INVALID_CREDENTIALS',
    });
  });

  it('rejects a suspended account after a correct password', async () => {
    const { service } = await setup({ account_status: 'SUSPENDED' });
    await expect(service.login('phase4_active', PASSWORD, {})).rejects.toMatchObject({
      code: 'ACCOUNT_DISABLED',
    });
  });

  it('requires MFA instead of a full session when MFA is enabled', async () => {
    const { service, sessions } = await setup({ mfa_enabled: true });
    const result = await service.login('phase4_active', PASSWORD, {});
    expect(result).toMatchObject({ status: 'MFA_REQUIRED' });
    expect(sessions.create).toHaveBeenCalledWith(
      'user-1',
      'MFA_PENDING',
      expect.any(Number),
      {},
    );
  });

  it('rejects a wrong MFA code at login', async () => {
    process.env.AUTH_MFA_ENCRYPTION_KEY = 'ab'.repeat(32);
    try {
      const { service, userRow, updates } = await setup();
      const enrolled = await service.enrollMfa('user-1');
      expect(enrolled.secret).toMatch(/^[A-Z2-7]+$/);
      const cipherUpdate = updates.find(
        (p) => typeof p[1] === 'string' && (p[1] as string).split('.').length === 3,
      );
      userRow.mfa_enabled = true;
      (userRow as { mfa_secret_ciphertext: string | null }).mfa_secret_ciphertext =
        cipherUpdate?.[1] as string;
      await expect(
        service.login('phase4_active', PASSWORD, {}, '000000'),
      ).rejects.toMatchObject({ code: 'INVALID_MFA_CODE' });
    } finally {
      delete process.env.AUTH_MFA_ENCRYPTION_KEY;
    }
  });

  it('enforces the password policy on change-password', async () => {
    const { service } = await setup();
    await expect(
      service.changePassword('user-1', PASSWORD, 'weak'),
    ).rejects.toMatchObject({ code: 'WEAK_PASSWORD' });
  });
});
