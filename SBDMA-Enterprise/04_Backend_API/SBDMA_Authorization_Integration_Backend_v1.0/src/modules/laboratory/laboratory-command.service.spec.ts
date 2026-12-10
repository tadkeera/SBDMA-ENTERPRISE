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
});
