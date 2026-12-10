import { Injectable } from '@nestjs/common';
import { AuthenticatedActor } from '../../common/auth/actor.decorator';
import { AuthorizationCommandRunner } from '../../common/authz/authorization-command.runner';
import { OutboxService } from '../../common/outbox/outbox.service';

@Injectable()
export class RecallCommandService {
  constructor(
    private readonly runner: AuthorizationCommandRunner,
    private readonly outbox: OutboxService,
  ) {}

  destroyStock(
    actor: AuthenticatedActor,
    x: {
      recallId: string;
      lotId: string;
      locationId: string;
      quantity: number;
      approvalId: string;
      evidenceDocumentId: string;
      reason: string;
      idempotencyKey: string;
    },
  ): Promise<string> {
    return this.runner.run(
      actor,
      'recall.destroy.execute',
      { schema: 'recall', table: 'cases', id: x.recallId },
      async (client) => {
        const r = await client.query<{ result_id: string }>(
          'SELECT engine.destroy_stock($1,$2,$3,$4,$5,$6,$7,$8) AS result_id',
          [
            x.recallId,
            x.lotId,
            x.locationId,
            x.quantity,
            x.approvalId,
            x.evidenceDocumentId,
            x.reason,
            x.idempotencyKey,
          ],
        );
        await this.outbox.record(client, {
          aggregateSchema: 'recall',
          aggregateTable: 'cases',
          aggregateId: x.recallId,
          eventType: 'recall.destruction.executed',
          payload: {
            recallCaseId: x.recallId,
            lotId: x.lotId,
            transactionId: r.rows[0].result_id,
          },
        });
        return r.rows[0].result_id;
      },
    );
  }
}
