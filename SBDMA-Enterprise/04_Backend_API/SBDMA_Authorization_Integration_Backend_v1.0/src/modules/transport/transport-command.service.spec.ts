import { TransportCommandService } from './transport-command.service';

const actor = {
  userId: 'user-1',
  staffId: 'staff-1',
  requestId: 'req-1',
  permissions: ['transport.approve'],
};

describe('TransportCommandService.approvePermitAndReserveAll', () => {
  it('approves and reserves every line atomically with derived idempotency keys', async () => {
    const calls: Array<{ sql: string; params: unknown[] }> = [];
    const client = {
      query: jest.fn(async (sql: string, params: unknown[] = []) => {
        calls.push({ sql, params });
        if (sql.includes('FROM transport.permits WHERE id')) {
          return {
            rows: [
              {
                id: 'permit-1',
                status: 'SUBMITTED',
                source_location_id: 'loc-src',
                destination_location_id: 'loc-dst',
              },
            ],
          };
        }
        if (sql.includes('FROM transport.permit_lines')) {
          return {
            rows: [
              { id: 'line-1', lot_id: 'lot-1', requested_quantity: '60', reserved_quantity: '0' },
              { id: 'line-2', lot_id: 'lot-2', requested_quantity: '40', reserved_quantity: '0' },
            ],
          };
        }
        if (sql.includes('count(*)')) return { rows: [{ c: 0 }] };
        if (sql.includes('engine.reserve_stock')) return { rows: [{ result_id: 'tx-1' }] };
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
    const service = new TransportCommandService(
      runner as never,
      outbox as never,
    );

    const result = await service.approvePermitAndReserveAll(actor, {
      permitId: 'permit-1',
      decisionReason: 'approved for smoke',
      idempotencyKey: 'approve-key-1',
    });

    expect(result).toEqual({
      permitId: 'permit-1',
      status: 'RESERVED',
      linesReserved: 2,
    });
    const reserveCalls = calls.filter((c) =>
      c.sql.includes('engine.reserve_stock'),
    );
    expect(reserveCalls).toHaveLength(2);
    expect(reserveCalls[0].params).toEqual([
      'lot-1',
      'loc-src',
      '60',
      'line-1',
      'approve-key-1:line:line-1',
    ]);
    expect(reserveCalls[1].params[4]).toBe('approve-key-1:line:line-2');
    expect(outbox.record).toHaveBeenCalledWith(
      client,
      expect.objectContaining({ eventType: 'transport.permit.reserved' }),
    );
  });
});
