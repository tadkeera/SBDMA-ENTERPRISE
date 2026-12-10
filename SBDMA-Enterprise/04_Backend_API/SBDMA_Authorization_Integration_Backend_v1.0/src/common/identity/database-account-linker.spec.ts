import { DatabaseAccountLinker } from './database-account-linker';

function makeDb(linkRows: unknown[], permissionRows: unknown[] = []) {
  const query = jest.fn(async (sql: string) => {
    if (sql.includes('external_identities')) return { rows: linkRows };
    if (sql.includes('permission_code')) return { rows: permissionRows };
    return { rows: [] };
  });
  return { query, db: { query } as never };
}

const activeRow = {
  identity_id: 'identity-1',
  identity_status: 'ACTIVE',
  user_id: 'user-1',
  staff_id: 'staff-1',
  user_active: true,
  staff_active: true,
};

describe('DatabaseAccountLinker', () => {
  it('returns the linked active user with server-side permissions', async () => {
    const { db } = makeDb([activeRow], [
      { permission_code: 'inventory.receive' },
      { permission_code: 'inspection.close' },
    ]);
    const linker = new DatabaseAccountLinker(db);
    await expect(
      linker.findActiveUser('https://issuer.test', 'subject-1'),
    ).resolves.toEqual({
      userId: 'user-1',
      staffId: 'staff-1',
      isActive: true,
      permissions: ['inventory.receive', 'inspection.close'],
      identityId: 'identity-1',
    });
  });

  it('returns null when no link row exists', async () => {
    const { db } = makeDb([]);
    const linker = new DatabaseAccountLinker(db);
    await expect(
      linker.findActiveUser('https://issuer.test', 'unknown'),
    ).resolves.toBeNull();
  });

  it('returns null for an UNLINKED identity', async () => {
    const { db } = makeDb([{ ...activeRow, identity_status: 'UNLINKED' }]);
    const linker = new DatabaseAccountLinker(db);
    await expect(
      linker.findActiveUser('https://issuer.test', 'subject-1'),
    ).resolves.toBeNull();
  });

  it('marks a linked account inactive when staff is disabled', async () => {
    const { db } = makeDb([{ ...activeRow, staff_active: false }]);
    const linker = new DatabaseAccountLinker(db);
    const result = await linker.findActiveUser(
      'https://issuer.test',
      'subject-1',
    );
    expect(result?.isActive).toBe(false);
    expect(result?.permissions).toEqual([]);
  });

  it('touchLastSeen updates the identity row', async () => {
    const { db, query } = makeDb([]);
    const linker = new DatabaseAccountLinker(db);
    await linker.touchLastSeen('identity-1');
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining('UPDATE security.external_identities'),
      ['identity-1'],
    );
  });
});
