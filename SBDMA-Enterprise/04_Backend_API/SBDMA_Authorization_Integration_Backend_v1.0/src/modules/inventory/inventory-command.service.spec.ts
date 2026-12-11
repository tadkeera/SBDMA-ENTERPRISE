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
