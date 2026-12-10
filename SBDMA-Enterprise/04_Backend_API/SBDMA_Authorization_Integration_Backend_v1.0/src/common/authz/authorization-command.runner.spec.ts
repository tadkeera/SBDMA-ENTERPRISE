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
    expect(client.query).toHaveBeenCalledTimes(1);
    expect(client.query).toHaveBeenCalledWith(
      expect.stringContaining('authorization_action_history'),
      ['user-1', 'inventory.receive', 'logistics', 'shipments', 'entity-1', 'req-1'],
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
