import { AuthenticatedActor } from '../auth/actor.decorator';
import { AuthorizationCommandRunner } from './authorization-command.runner';

const actor: AuthenticatedActor = {
  userId: 'user-1',
  staffId: 'staff-1',
  requestId: 'req-1',
  permissions: ['inventory.receive'],
};

function makeRunner() {
  const client = { query: jest.fn().mockResolvedValue({ rows: [] }) };
  const db = {
    withActorTransaction: jest.fn(
      async (_actor: unknown, work: (client: unknown) => Promise<unknown>) =>
        work(client),
    ),
    query: jest.fn().mockResolvedValue({ rows: [] }),
  };
  const runner = new AuthorizationCommandRunner(db as never);
  return { runner, db, client };
}

describe('AuthorizationCommandRunner', () => {
  it('records the successful action inside the same transaction', async () => {
    const { runner, client } = makeRunner();
    const work = jest.fn().mockResolvedValue('done');
    const result = await runner.run(
      actor,
      'inventory.receive',
      { schema: 'logistics', table: 'shipments', id: 'entity-1' },
      work as never,
    );
    expect(result).toBe('done');
    expect(work).toHaveBeenCalledTimes(1);
    expect(client.query).toHaveBeenCalledTimes(2);
    expect(client.query).toHaveBeenNthCalledWith(
      1,
      expect.stringContaining('security.sod_rules'),
      ['user-1', 'inventory.receive', 'logistics', 'shipments', 'entity-1'],
    );
    expect(client.query).toHaveBeenNthCalledWith(
      2,
      expect.stringContaining('authorization_action_history'),
      ['user-1', 'inventory.receive', 'logistics', 'shipments', 'entity-1', 'req-1'],
    );
  });

  it('blocks a command when an active SoD pair matches the same entity', async () => {
    const { runner, db, client } = makeRunner();
    client.query.mockResolvedValueOnce({ rows: [{ rule_code: 'SOD-TEST' }] });
    const work = jest.fn().mockResolvedValue('never');
    await expect(
      runner.run(
        actor,
        'inventory.approve',
        { schema: 'logistics', table: 'shipments', id: 'entity-1' },
        work as never,
      ),
    ).rejects.toThrow('SOD_POLICY_BLOCKED: inventory.approve');
    expect(work).not.toHaveBeenCalled();
    expect(db.query).toHaveBeenCalledWith(
      expect.stringContaining('AUTHORIZATION_DENIED'),
      expect.anything(),
    );
  });

  it('skips the history record when the target is incomplete', async () => {
    const { runner, client } = makeRunner();
    await runner.run(actor, 'inventory.receive', {}, async () => 'ok' as never);
    expect(client.query).not.toHaveBeenCalled();
  });

  it('audits an authorization denial and rethrows the original error', async () => {
    const { runner, db } = makeRunner();
    const denial = new Error('PERMISSION_OR_SCOPE_DENIED: inventory.receive');
    await expect(
      runner.run(
        actor,
        'inventory.receive',
        { schema: 'logistics', table: 'shipments', id: 'entity-1' },
        (async () => {
          throw denial;
        }) as never,
      ),
    ).rejects.toBe(denial);
    expect(db.query).toHaveBeenCalledWith(
      expect.stringContaining('AUTHORIZATION_DENIED'),
      expect.anything(),
    );
  });
});
