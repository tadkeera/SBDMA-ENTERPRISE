import { Injectable } from '@nestjs/common';
import { AuthenticatedActor } from '../../common/auth/actor.decorator';
import { AuthorizationCommandRunner } from '../../common/authz/authorization-command.runner';
import { OutboxService } from '../../common/outbox/outbox.service';
import { DatabaseService } from '../../common/database/database.service';

@Injectable()
export class WorkflowCommandService {
  constructor(
    private readonly runner: AuthorizationCommandRunner,
    private readonly outbox: OutboxService,
    private readonly db: DatabaseService,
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

  async listTasks(
    actor: AuthenticatedActor,
  ): Promise<Array<Record<string, unknown>>> {
    const result = await this.db.query(
      `SELECT id, task_no, title, description, entity_schema, entity_table,
              entity_id, assigned_to, assigned_by, due_at, status, created_at
         FROM workflow.tasks
        WHERE assigned_to = $1 OR assigned_by = $1
        ORDER BY due_at ASC NULLS LAST, created_at DESC
        LIMIT 100`,
      [actor.userId],
    );
    return result.rows as Array<Record<string, unknown>>;
  }

  async listApprovals(
    actor: AuthenticatedActor,
  ): Promise<Array<Record<string, unknown>>> {
    const result = await this.db.query(
      `SELECT id, entity_schema, entity_table, entity_id, approval_stage,
              requested_by, assigned_to, decision, decision_note,
              decided_at, created_at
         FROM workflow.approvals
        WHERE assigned_to = $1 OR requested_by = $1
        ORDER BY created_at DESC
        LIMIT 100`,
      [actor.userId],
    );
    return result.rows as Array<Record<string, unknown>>;
  }
}
