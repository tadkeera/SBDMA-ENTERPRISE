import { PasswordHasher } from './password-hasher';
import { UserAdminService } from './user-admin.service';

const actor = {
  userId: 'admin-1',
  staffId: 'admin-staff',
  requestId: 'req-1',
  permissions: ['security.users.manage'],
};

function makeService(options: {
  staffActive?: boolean;
  proposedPerms?: string[];
  existingPerms?: string[];
  sodRules?: Array<{ rule_code: string; first_permission_code: string; second_permission_code: string }>;
} = {}) {
  const client = {
    query: jest.fn(async (sql: string) => {
      if (sql.includes('INSERT INTO core.app_users')) {
        return { rows: [{ id: 'new-user' }], rowCount: 1 };
      }
      return { rows: [], rowCount: 1 };
    }),
  };
  const db = {
    query: jest.fn(async (sql: string) => {
      if (sql.includes('security.sod_rules')) {
        return { rows: options.sodRules ?? [] };
      }
      if (sql.includes('ANY($1::uuid[])')) {
        return {
          rows: (options.proposedPerms ?? []).map((permission_code) => ({
            permission_code,
          })),
        };
      }
      if (sql.includes('FROM core.user_roles ur') && sql.includes('permission_code')) {
        return {
          rows: (options.existingPerms ?? []).map((permission_code) => ({
            permission_code,
          })),
        };
      }
      if (sql.includes('FROM core.staff')) {
        return {
          rows: [{ id: 'staff-1', is_active: options.staffActive ?? true }],
        };
      }
      if (sql.includes('WHERE username')) {
        return { rows: [] };
      }
      if (sql.includes('SELECT id FROM core.app_users')) {
        return { rows: [{ id: 'user-1' }] };
      }
      return { rows: [] };
    }),
    withActorTransaction: jest.fn(
      async (_a: unknown, work: (client: unknown) => Promise<unknown>) =>
        work(client),
    ),
  };
  const service = new UserAdminService(db as never, new PasswordHasher());
  return { service, db, client };
}

describe('UserAdminService', () => {
  it('rejects account creation for an inactive or missing staff record', async () => {
    const { service } = makeService({ staffActive: false });
    await expect(
      service.createUser(actor, {
        username: 'new_user',
        displayName: 'New User',
        staffId: 'staff-1',
        initialPassword: 'Correct-Horse-1!',
      }),
    ).rejects.toMatchObject({
      status: 422,
      response: { code: 'STAFF_NOT_FOUND_OR_INACTIVE' },
    });
  });

  it('creates a user linked to staff inside a transaction', async () => {
    const { service, db } = makeService();
    await expect(
      service.createUser(actor, {
        username: 'new_user',
        displayName: 'New User',
        staffId: 'staff-1',
        initialPassword: 'Correct-Horse-1!',
      }),
    ).resolves.toEqual({ userId: 'new-user' });
    expect(db.withActorTransaction).toHaveBeenCalledTimes(1);
  });

  it('blocks self-escalation when assigning privileged roles to oneself', async () => {
    const { service, db } = makeService({
      proposedPerms: ['security.users.manage'],
    });
    await expect(
      service.assignRoles({ ...actor, userId: 'user-1' }, 'user-1', [
        { roleId: 'role-admin' },
      ]),
    ).rejects.toMatchObject({
      status: 409,
      response: { code: 'ROLE_ASSIGNMENT_CONFLICT' },
    });
    expect(db.withActorTransaction).not.toHaveBeenCalled();
  });

  it('detects an active SoD pair before saving assignments', async () => {
    const { service, db } = makeService({
      proposedPerms: ['registration.approve'],
      existingPerms: ['registration.create'],
      sodRules: [
        {
          rule_code: 'SOD-REG',
          first_permission_code: 'registration.create',
          second_permission_code: 'registration.approve',
        },
      ],
    });
    await expect(
      service.assignRoles(actor, 'user-1', [{ roleId: 'role-reg' }]),
    ).rejects.toMatchObject({
      status: 409,
      response: { code: 'ROLE_ASSIGNMENT_CONFLICT' },
    });
    expect(db.withActorTransaction).not.toHaveBeenCalled();
  });

  it('assigns roles transactionally when no conflict exists', async () => {
    const { service, db, client } = makeService({
      proposedPerms: ['inventory.receive'],
    });
    await expect(
      service.assignRoles(actor, 'user-1', [{ roleId: 'role-inv' }]),
    ).resolves.toEqual({ assigned: 1 });
    expect(db.withActorTransaction).toHaveBeenCalledTimes(1);
    expect(client.query).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO core.user_roles'),
      expect.anything(),
    );
  });
});
