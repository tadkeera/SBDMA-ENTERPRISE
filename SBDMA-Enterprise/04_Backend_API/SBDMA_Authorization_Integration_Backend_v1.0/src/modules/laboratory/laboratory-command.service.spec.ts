import { LaboratoryCommandService } from './laboratory-command.service';

const actor = {
  userId: 'approver-1',
  staffId: 'staff-1',
  requestId: 'req-1',
  permissions: ['laboratory.result.approve'],
};

describe('LaboratoryCommandService.approveResult', () => {
  it('calls the v1.1 four-argument engine signature with the idempotency key', async () => {
    const calls: Array<{ sql: string; params: unknown[] }> = [];
    const client = {
      query: jest.fn(async (sql: string, params: unknown[] = []) => {
        calls.push({ sql, params });
        if (sql.includes('engine.approve_lab_result')) {
          return { rows: [{ result_id: 'result-1' }] };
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
    const service = new LaboratoryCommandService(
      runner as never,
      outbox as never,
    );

    const result = await service.approveResult(actor, {
      resultId: 'result-1',
      decision: 'PASS',
      note: 'within specification',
      idempotencyKey: 'lab-key-1',
      evidenceDocumentIds: ['doc-1'],
    });

    expect(result).toBe('result-1');
    const engineCall = calls.find((c) =>
      c.sql.includes('engine.approve_lab_result'),
    );
    expect(engineCall?.params).toEqual([
      'result-1',
      'PASS',
      'within specification',
      'lab-key-1',
    ]);
    expect(outbox.record).toHaveBeenCalledWith(
      client,
      expect.objectContaining({ eventType: 'laboratory.result.approved' }),
    );
  });

  it('createResult records the actor as analyst after facility authorization', async () => {
    const calls: Array<{ sql: string; params: unknown[] }> = [];
    const client = {
      query: jest.fn(async (sql: string, params: unknown[] = []) => {
        calls.push({ sql, params });
        if (sql.includes('FROM laboratory.test_orders')) {
          return { rows: [{ laboratory_facility_id: 'fac-1' }] };
        }
        if (sql.includes('INSERT INTO laboratory.test_results')) {
          return { rows: [{ id: 'result-9' }] };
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
    const service = new LaboratoryCommandService(
      runner as never,
      outbox as never,
    );

    await expect(
      service.createResult(actor, {
        testOrderId: 'order-1',
        testId: 'test-1',
        resultValue: '0.5',
        resultUnit: 'mg',
      }),
    ).resolves.toEqual({ resultId: 'result-9' });
    const insert = calls.find((c) =>
      c.sql.includes('INSERT INTO laboratory.test_results'),
    );
    expect(insert?.params).toEqual([
      'order-1',
      'test-1',
      '0.5',
      'mg',
      null,
      'approver-1',
    ]);
  });

  it('reviewResult blocks the analyst from reviewing their own result', async () => {
    const client = {
      query: jest.fn(async (sql: string) => {
        if (sql.includes('FROM laboratory.test_results r')) {
          return {
            rows: [
              {
                analyst_id: 'approver-1',
                reviewed_by: null,
                laboratory_facility_id: 'fac-1',
              },
            ],
          };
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
    const service = new LaboratoryCommandService(
      runner as never,
      outbox as never,
    );

    await expect(
      service.reviewResult(actor, { resultId: 'result-1' }),
    ).rejects.toMatchObject({
      response: { code: 'SEGREGATION_OF_DUTIES_VIOLATION' },
    });
  });
});
