import { Injectable } from '@nestjs/common';
import { AuthenticatedActor } from '../../common/auth/actor.decorator';
import { AuthorizationCommandRunner } from '../../common/authz/authorization-command.runner';
import { OutboxService } from '../../common/outbox/outbox.service';

@Injectable()
export class WorkflowCommandService {
  constructor(
    private readonly runner: AuthorizationCommandRunner,
    private readonly outbox: OutboxService,
  ) {}

  decideApproval(
    actor: AuthenticatedActor,
    x: {
      approvalId: string;
      decision: 'APPROVED' | 'REJECTED' | 'RETURNED';
      reason: string;
      idempotencyKey: string;
    },
  ): Promise<string> {
    return this.runner.run(
      actor,
      'workflow.approve',
      { schema: 'workflow', table: 'approvals', id: x.approvalId },
      async (client) => {
        const r = await client.query<{ result_id: string }>(
          'SELECT engine.decide_approval($1,$2,$3,$4,$5) AS result_id',
          [x.approvalId, x.decision, x.reason, 'workflow.approve', x.idempotencyKey],
        );
        await this.outbox.record(client, {
          aggregateSchema: 'workflow',
          aggregateTable: 'approvals',
          aggregateId: x.approvalId,
          eventType: 'workflow.approval.decided',
          payload: { approvalId: x.approvalId, decision: x.decision },
        });
        return r.rows[0].result_id;
      },
    );
  }
}
