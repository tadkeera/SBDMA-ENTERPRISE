import { Injectable } from '@nestjs/common';
import { PoolClient } from 'pg';
import { AuthenticatedActor } from '../../common/auth/actor.decorator';
import { AuthorizationCommandRunner } from '../../common/authz/authorization-command.runner';
import { OutboxService } from '../../common/outbox/outbox.service';

@Injectable()
export class LaboratoryCommandService {
  constructor(
    private readonly runner: AuthorizationCommandRunner,
    private readonly outbox: OutboxService,
  ) {}

  approveResult(actor: AuthenticatedActor, x: {
    resultId: string;
    decision: 'PASS' | 'FAIL' | 'INCONCLUSIVE' | 'NOT_APPLICABLE';
    note?: string;
    idempotencyKey: string;
    evidenceDocumentIds?: string[];
  }): Promise<string> {
    return this.runner.run(actor, 'laboratory.result.approve', { schema: 'laboratory', table: 'test_results', id: x.resultId }, async (client) => {
      const r = await client.query<{ result_id:string }>(
        'SELECT engine.approve_lab_result($1,$2,$3,$4) AS result_id',[x.resultId,x.decision,x.note ?? null,x.idempotencyKey],
      );
      await this.linkEvidence(client, x.evidenceDocumentIds, 'laboratory', 'test_results', x.resultId);
      await this.outbox.record(client, {
        aggregateSchema: 'laboratory',
        aggregateTable: 'test_results',
        aggregateId: x.resultId,
        eventType: 'laboratory.result.approved',
        payload: { resultId: x.resultId, outcome: x.decision },
      });
      return r.rows[0].result_id;
    });
  }

  applyDisposition(actor: AuthenticatedActor, x: { resultId:string; holdId:string; releaseQuantity:number; reason:string; idempotencyKey:string }): Promise<string> {
    return this.runner.run(actor, 'laboratory.disposition.apply', { schema: 'laboratory', table: 'test_results', id: x.resultId }, async (client) => {
      const r = await client.query<{ result_id:string }>(
        'SELECT engine.apply_lab_disposition($1,$2,$3,$4,$5) AS result_id',
        [x.resultId,x.holdId,x.releaseQuantity,x.reason,x.idempotencyKey],
      );
      await this.outbox.record(client, {
        aggregateSchema: 'laboratory',
        aggregateTable: 'test_results',
        aggregateId: x.resultId,
        eventType: 'laboratory.disposition.applied',
        payload: { resultId: x.resultId, holdId: x.holdId, transactionId: r.rows[0].result_id },
      });
      return r.rows[0].result_id;
    });
  }

  private async linkEvidence(
    client: PoolClient,
    documentIds: string[] | undefined,
    schema: string,
    table: string,
    entityId: string,
  ): Promise<void> {
    for (const documentId of documentIds ?? []) {
      await client.query(
        `INSERT INTO documents.document_links(document_id, entity_schema, entity_table, entity_id)
         SELECT $1, $2, $3, $4::uuid
          WHERE NOT EXISTS (
            SELECT 1 FROM documents.document_links
             WHERE document_id = $1 AND entity_schema = $2
               AND entity_table = $3 AND entity_id = $4::uuid)`,
        [documentId, schema, table, entityId],
      );
    }
  }
}
