import { IdentityError } from './identity-error';
import { SessionService, hashToken } from './session.service';

function makeDb(rows: unknown[] = []) {
  const query = jest.fn(async (sql: string, params?: unknown[]) => {
    if (sql.includes('INSERT INTO security.sessions')) {
      return {
        rows: [
          {
            id: 'session-1',
            user_id: params?.[0],
            kind: params?.[2],
            expires_at: params?.[3],
          },
        ],
      };
    }
    if (sql.includes('FROM security.sessions')) return { rows };
    return { rows: [], rowCount: 1 };
  });
  return { query, db: { query } as never };
}

const future = new Date(Date.now() + 3600_000);
const past = new Date(Date.now() - 3600_000);

describe('SessionService', () => {
  it('stores only the SHA-256 hash of the opaque token', async () => {
    const { db, query } = makeDb();
    const service = new SessionService(db);
    const created = await service.create('user-1', 'FULL', 60, {});
    expect(created.token.length).toBeGreaterThanOrEqual(43);
    const insertCall = query.mock.calls.find((c) =>
      String(c[0]).includes('INSERT INTO security.sessions'),
    );
    const storedHash = insertCall?.[1]?.[1] as string;
    expect(storedHash).toMatch(/^[0-9a-f]{64}$/);
    expect(storedHash).not.toBe(created.token);
    expect(hashToken(created.token)).toBe(storedHash);
  });

  it('validates a FULL session and rejects MFA_PENDING misuse', async () => {
    const pending = makeDb([
      { id: 's1', user_id: 'user-1', kind: 'MFA_PENDING', expires_at: future },
    ]);
    await expect(
      new SessionService(pending.db).validateFull('tok'),
    ).rejects.toMatchObject({ code: 'INVALID_TOKEN' });

    const full = makeDb([
      { id: 's2', user_id: 'user-1', kind: 'FULL', expires_at: future },
    ]);
    await expect(
      new SessionService(full.db).validateFull('tok'),
    ).resolves.toEqual({ sessionId: 's2', userId: 'user-1' });
  });

  it('reports expired sessions distinctly', async () => {
    const { db } = makeDb([
      { id: 's1', user_id: 'user-1', kind: 'FULL', expires_at: past },
    ]);
    await expect(new SessionService(db).validateFull('tok')).rejects.toBeInstanceOf(
      IdentityError,
    );
    await expect(new SessionService(db).validateFull('tok')).rejects.toMatchObject({
      code: 'TOKEN_EXPIRED',
    });
  });

  it('rejects unknown or revoked tokens', async () => {
    const { db } = makeDb([]);
    await expect(new SessionService(db).validateFull('tok')).rejects.toMatchObject({
      code: 'INVALID_TOKEN',
    });
  });
});
