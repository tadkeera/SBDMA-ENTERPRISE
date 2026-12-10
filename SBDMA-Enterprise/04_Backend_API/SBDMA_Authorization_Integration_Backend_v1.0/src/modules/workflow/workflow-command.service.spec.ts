import { WorkflowCommandService } from './workflow-command.service';

const actor = {
  userId: 'approver-1',
  staffId: 'staff-1',
  requestId: 'req-1',
  permissions: ['workflow.approve'],
};

describe('WorkflowCommandService.decideApproval', () => {
  it('delegates to engine.decide_approval with the workflow permission code', async () => {
    const calls: Array<{ sql: string; params: unknown[] }> = [];
    const client = {
      query: jest.fn(async (sql: string, params: unknown[] = []) => {
        calls.push({ sql, params });
        if (sql.includes('engine.decide_approval')) {
          return { rows: [{ result_id: 'decision-1' }] };
        }
        return { rows: [], rowCount: 1 };
      }),
    };
    const runner = {
      run: jest.fn(
        async (
          _actor: unknown,
          permission: unknown,
          target: unknown,
          work: (client: unknown) => Promise<unknown>,
        ) => {
          expect(permission).toBe('workflow.approve');
          expect(target).toEqual({
            schema: 'workflow',
            table: 'approvals',
            id: 'approval-1',
          });
          return work(client);
        },
      ),
    };
    const outbox = { record: jest.fn().mockResolvedValue(undefined) };
    const service = new WorkflowCommandService(
      runner as never,
      outbox as never,
    );

    const result = await service.decideApproval(actor, {
      approvalId: 'approval-1',
      decision: 'APPROVED',
      reason: 'verified',
      idempotencyKey: 'wf-key-1',
    });

    expect(result).toBe('decision-1');
    const engineCall = calls.find((c) =>
      c.sql.includes('engine.decide_approval'),
    );
    expect(engineCall?.params).toEqual([
      'approval-1',
      'APPROVED',
      'verified',
      'workflow.approve',
      'wf-key-1',
    ]);
    expect(outbox.record).toHaveBeenCalledWith(
      client,
      expect.objectContaining({ eventType: 'workflow.approval.decided' }),
    );
  });
});
