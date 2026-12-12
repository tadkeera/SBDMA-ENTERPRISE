import { HoldsCommandService } from './holds-command.service';

const actor = {
  userId: 'user-1',
  staffId: 'staff-1',
  requestId: 'req-1',
  permissions: ['inventory.approve', 'inventory.release_hold'],
};

interface QueryCall {
  sql: string;
  params: unknown[];
}

function makeService(calls: QueryCall[]) {
  const client = {
    query: jest.fn(async (sql: string, params: unknown[] = []) => {
      calls.push({ sql, params });
      if (sql.includes('quantity - released_quantity')) {
        return { rows: [{ remaining: '15.000' }], rowCount: 1 };
      }
      if (sql.includes('SELECT engine.')) {
        return { rows: [{ result_id: 'tx-9' }], rowCount: 1 };
      }
      return { rows: [], rowCount: 1 };
    }),
  };
  const runner = {
    run: jest.fn(
      async (
        _actor: unknown,
        _permission: unknown,
        _target: unknown,
        work: (client: unknown) => Promise<unknown>,
      ) => work(client),
    ),
  };
  const outbox = { record: jest.fn().mockResolvedValue(undefined) };
  return {
    service: new HoldsCommandService(runner as never, outbox as never),
    outbox,
  };
}

describe('HoldsCommandService', () => {
  it('approves a pending hold through engine.approve_hold', async () => {
    const calls: QueryCall[] = [];
    const { service, outbox } = makeService(calls);
    const result = await service.approveHold(actor, {
      holdId: 'hold-1',
      reason: 'approved after inspection',
      idempotencyKey: 'approve-hold-key-1',
    });
    expect(result).toBe('tx-9');
    expect(calls.some((c) => c.sql.includes('engine.approve_hold'))).toBe(true);
    expect(outbox.record).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ eventType: 'inventory.hold.approved' }),
    );
  });

  it('rejects a pending hold through engine.reject_hold', async () => {
    const calls: QueryCall[] = [];
    const { service } = makeService(calls);
    const result = await service.rejectHold(actor, {
      holdId: 'hold-1',
      reason: 'insufficient justification',
      idempotencyKey: 'reject-hold-key-1',
    });
    expect(result).toBe('tx-9');
    expect(calls.some((c) => c.sql.includes('engine.reject_hold'))).toBe(true);
  });

  it('releases the full remaining quantity in one movement', async () => {
    const calls: QueryCall[] = [];
    const { service, outbox } = makeService(calls);
    const result = await service.releaseHoldFull(actor, {
      holdId: 'hold-1',
      reason: 'all clear',
      idempotencyKey: 'release-full-key-1',
    });
    expect(result).toBe('tx-9');
    const release = calls.find((c) => c.sql.includes('engine.release_hold'));
    expect(release?.params).toEqual(['hold-1', 15, 'all clear', 'release-full-key-1']);
    expect(outbox.record).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ eventType: 'inventory.hold.released_full' }),
    );
  });

  it('refuses full release when nothing remains', async () => {
    const calls: QueryCall[] = [];
    const { service } = makeService(calls);
    // Override: remaining 0
    const clientQuery = (service as never as { runner: never });
    void clientQuery;
    const zeroClient = {
      query: jest.fn(async (sql: string) => {
        if (sql.includes('quantity - released_quantity')) {
          return { rows: [{ remaining: '0.000' }], rowCount: 1 };
        }
        return { rows: [], rowCount: 1 };
      }),
    };
    const runner = {
      run: jest.fn(
        async (
          _a: unknown,
          _p: unknown,
          _t: unknown,
          work: (c: unknown) => Promise<unknown>,
        ) => work(zeroClient),
      ),
    };
    const zeroService = new HoldsCommandService(
      runner as never,
      { record: jest.fn() } as never,
    );
    await expect(
      zeroService.releaseHoldFull(actor, {
        holdId: 'hold-1',
        reason: 'nothing held',
        idempotencyKey: 'release-zero-key-1',
      }),
    ).rejects.toMatchObject({ response: { code: 'HOLD_NOT_ACTIVE' } });
    void calls;
  });
});
