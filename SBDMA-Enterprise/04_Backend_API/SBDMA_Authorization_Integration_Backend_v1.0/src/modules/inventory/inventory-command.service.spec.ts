import { InventoryCommandService } from './inventory-command.service';

const actor = {
  userId: 'user-1',
  staffId: 'staff-1',
  requestId: 'req-1',
  permissions: ['import.create'],
};

describe('InventoryCommandService.createShipment', () => {
  it('registers a shipment with its lines inside the actor transaction', async () => {
    const calls: Array<{ sql: string; params: unknown[] }> = [];
    const client = {
      query: jest.fn(async (sql: string, params: unknown[] = []) => {
        calls.push({ sql, params });
        if (sql.includes('INSERT INTO logistics.shipments')) {
          return { rows: [{ id: 'ship-1' }], rowCount: 1 };
        }
        return { rows: [], rowCount: 1 };
      }),
    };
    const runner = {
      run: jest.fn(
        async (
          _actor: unknown,
          permission: unknown,
          _target: unknown,
          work: (client: unknown) => Promise<unknown>,
        ) => {
          expect(permission).toBe('import.create');
          return work(client);
        },
      ),
    };
    const outbox = { record: jest.fn().mockResolvedValue(undefined) };
    const service = new InventoryCommandService(
      runner as never,
      {} as never,
      outbox as never,
    );

    const result = await service.createShipment(actor, {
      shipmentNo: 'SHIP-1',
      importerId: 'imp-1',
      lines: [
        { lotId: 'lot-1', declaredQuantity: 60 },
        { lotId: 'lot-2', declaredQuantity: 40, unitCode: 'EA' },
      ],
    });

    expect(result).toEqual({ shipmentId: 'ship-1' });
    const lineInserts = calls.filter((c) =>
      c.sql.includes('INSERT INTO logistics.shipment_lines'),
    );
    expect(lineInserts).toHaveLength(2);
    expect(outbox.record).toHaveBeenCalledWith(
      client,
      expect.objectContaining({ eventType: 'inventory.shipment.registered' }),
    );
  });
});

describe('InventoryCommandService Phase 14 movements', () => {
  function makeService(calls: Array<{ sql: string; params: unknown[] }>) {
    const client = {
      query: jest.fn(async (sql: string, params: unknown[] = []) => {
        calls.push({ sql, params });
        if (sql.includes('SELECT engine.')) {
          return { rows: [{ result_id: 'tx-1' }], rowCount: 1 };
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
    return new InventoryCommandService(
      runner as never,
      {} as never,
      { record: jest.fn().mockResolvedValue(undefined) } as never,
    );
  }

  it('issues stock through engine.issue_stock under inventory.issue', async () => {
    const calls: Array<{ sql: string; params: unknown[] }> = [];
    const service = makeService(calls);
    const result = await service.issueStock(actor, {
      lotId: 'lot-1',
      locationId: 'loc-1',
      quantity: 25,
      reason: 'dispense to facility',
      idempotencyKey: 'issue-key-1',
    });
    expect(result).toBe('tx-1');
    const call = calls.find((c) => c.sql.includes('engine.issue_stock'));
    expect(call?.params).toEqual([
      'lot-1', 'loc-1', 25, null, null, null, 'dispense to facility', 'issue-key-1',
    ]);
  });

  it('transfers stock through engine.transfer_stock with from/to locations', async () => {
    const calls: Array<{ sql: string; params: unknown[] }> = [];
    const service = makeService(calls);
    const result = await service.transferStock(actor, {
      lotId: 'lot-1',
      fromLocationId: 'loc-1',
      toLocationId: 'loc-2',
      quantity: 10,
      reason: 'rebalance',
      idempotencyKey: 'transfer-key-1',
    });
    expect(result).toBe('tx-1');
    const call = calls.find((c) => c.sql.includes('engine.transfer_stock'));
    expect(call?.params).toEqual([
      'lot-1', 'loc-1', 'loc-2', 10, 'rebalance', 'transfer-key-1',
    ]);
  });

  it('requests a pending hold through engine.request_hold (no immediate movement)', async () => {
    const calls: Array<{ sql: string; params: unknown[] }> = [];
    const service = makeService(calls);
    const result = await service.requestHold(actor, {
      lotId: 'lot-1',
      locationId: 'loc-1',
      quantity: 40,
      holdNo: 'HLD-14-1',
      reason: 'quality suspect',
      reasonCode: 'QUALITY_SUSPECT',
      scopeType: 'QUANTITY',
      idempotencyKey: 'request-hold-key-1',
    });
    expect(result).toBe('tx-1');
    const call = calls.find((c) => c.sql.includes('engine.request_hold'));
    expect(call?.params).toHaveLength(14);
    expect(call?.params).toContain('QUALITY_SUSPECT');
    expect(call?.params).toContain('QUANTITY');
    expect(calls.some((c) => c.sql.includes('engine.place_hold'))).toBe(false);
  });

  it('applies a reviewed stock count through engine.apply_stock_count', async () => {
    const calls: Array<{ sql: string; params: unknown[] }> = [];
    const service = makeService(calls);
    const result = await service.applyStockCount(actor, {
      stockCountId: 'count-1',
      reason: 'apply verified variance',
      idempotencyKey: 'apply-count-key-1',
    });
    expect(result).toBe('tx-1');
    expect(
      calls.some((c) => c.sql.includes('engine.apply_stock_count')),
    ).toBe(true);
  });
});
