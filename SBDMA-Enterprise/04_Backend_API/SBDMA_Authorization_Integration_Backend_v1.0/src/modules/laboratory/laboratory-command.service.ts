import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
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

  createResult(
    actor: AuthenticatedActor,
    x: {
      testOrderId: string;
      testId: string;
      resultValue?: string;
      resultUnit?: string;
      specification?: string;
    },
  ): Promise<{ resultId: string }> {
    return this.runner.run(actor, 'laboratory.create', {}, async (client) => {
      const order = await client.query<{ laboratory_facility_id: string | null }>(
        'SELECT laboratory_facility_id FROM laboratory.test_orders WHERE id = $1',
        [x.testOrderId],
      );
      const facilityId = order.rows[0]?.laboratory_facility_id;
      if (!facilityId) {
        throw new NotFoundException({ code: 'TEST_ORDER_NOT_FOUND' });
      }
      await client.query(
        'SELECT security.require_facility_permission($1,$2)',
        ['laboratory.create', facilityId],
      );
      const created = await client.query<{ id: string }>(
        `INSERT INTO laboratory.test_results(
           test_order_id, test_id, result_value, result_unit, specification, analyst_id)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING id`,
        [
          x.testOrderId,
          x.testId,
          x.resultValue ?? null,
          x.resultUnit ?? null,
          x.specification ?? null,
          actor.userId,
        ],
      );
      const resultId = created.rows[0].id;
      await this.outbox.record(client, {
        aggregateSchema: 'laboratory',
        aggregateTable: 'test_results',
        aggregateId: resultId,
        eventType: 'laboratory.result.created',
        payload: { resultId, testOrderId: x.testOrderId },
      });
      return { resultId };
    });
  }

  reviewResult(
    actor: AuthenticatedActor,
    x: { resultId: string },
  ): Promise<{ resultId: string; reviewedBy: string }> {
    return this.runner.run(
      actor,
      'laboratory.review',
      { schema: 'laboratory', table: 'test_results', id: x.resultId },
      async (client) => {
        const found = await client.query<{
          analyst_id: string | null;
          reviewed_by: string | null;
          laboratory_facility_id: string | null;
        }>(
          `SELECT r.analyst_id, r.reviewed_by, o.laboratory_facility_id
             FROM laboratory.test_results r
             JOIN laboratory.test_orders o ON o.id = r.test_order_id
            WHERE r.id = $1
            FOR UPDATE OF r`,
          [x.resultId],
        );
        const row = found.rows[0];
        if (!row) {
          throw new NotFoundException({ code: 'RESULT_NOT_FOUND' });
        }
        if (!row.laboratory_facility_id) {
          throw new ConflictException({ code: 'RESULT_LABORATORY_FACILITY_REQUIRED' });
        }
        await client.query(
          'SELECT security.require_facility_permission($1,$2)',
          ['laboratory.review', row.laboratory_facility_id],
        );
        if (row.analyst_id === actor.userId) {
          throw new ConflictException({ code: 'SEGREGATION_OF_DUTIES_VIOLATION' });
        }
        if (row.reviewed_by) {
          throw new ConflictException({ code: 'RESULT_ALREADY_REVIEWED' });
        }
        await client.query(
          'UPDATE laboratory.test_results SET reviewed_by = $2 WHERE id = $1',
          [x.resultId, actor.userId],
        );
        await this.outbox.record(client, {
          aggregateSchema: 'laboratory',
          aggregateTable: 'test_results',
          aggregateId: x.resultId,
          eventType: 'laboratory.result.reviewed',
          payload: { resultId: x.resultId, reviewedBy: actor.userId },
        });
        return { resultId: x.resultId, reviewedBy: actor.userId };
      },
    );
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
