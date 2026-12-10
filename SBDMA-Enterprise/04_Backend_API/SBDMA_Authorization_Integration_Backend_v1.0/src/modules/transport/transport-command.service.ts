import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomBytes } from 'crypto';
import { PoolClient } from 'pg';
import { AuthenticatedActor } from '../../common/auth/actor.decorator';
import { AuthorizationCommandRunner } from '../../common/authz/authorization-command.runner';
import { OutboxService } from '../../common/outbox/outbox.service';

interface PermitRow {
  id: string;
  status: string;
  source_location_id: string;
  destination_location_id: string;
}

interface PermitLineRow {
  id: string;
  lot_id: string;
  requested_quantity: string;
  reserved_quantity: string;
}

@Injectable()
export class TransportCommandService {
  constructor(
    private readonly runner: AuthorizationCommandRunner,
    private readonly outbox: OutboxService,
  ) {}

  private async call(actor: AuthenticatedActor, permission: string, target: { schema?: string; table?: string; id?: string }, sql: string, values: unknown[]): Promise<string> {
    return this.runner.run(actor, permission, target, async (client) => {
      const r = await client.query<{ result_id: string }>(sql, values);
      return r.rows[0].result_id;
    });
  }

  reserveStock(actor: AuthenticatedActor, x: { lotId:string; locationId:string; quantity:number; permitLineId:string; idempotencyKey:string }): Promise<string> {
    return this.call(actor,'transport.approve',{schema:'transport',table:'permit_lines',id:x.permitLineId},'SELECT engine.reserve_stock($1,$2,$3,$4,$5) AS result_id',[x.lotId,x.locationId,x.quantity,x.permitLineId,x.idempotencyKey]);
  }

  unreserveStock(actor: AuthenticatedActor, x: { permitLineId:string; quantity:number; reason:string; idempotencyKey:string }): Promise<string> {
    return this.call(actor,'transport.cancel_reservation',{schema:'transport',table:'permit_lines',id:x.permitLineId},'SELECT engine.unreserve_stock($1,$2,$3,$4) AS result_id',[x.permitLineId,x.quantity,x.reason,x.idempotencyKey]);
  }

  dispatchPermitLine(actor: AuthenticatedActor, x: { permitLineId:string; quantity:number; idempotencyKey:string }): Promise<string> {
    return this.call(actor,'transport.dispatch',{schema:'transport',table:'permit_lines',id:x.permitLineId},'SELECT engine.dispatch_permit_line($1,$2,$3) AS result_id',[x.permitLineId,x.quantity,x.idempotencyKey]);
  }

  receivePermitLine(actor: AuthenticatedActor, x: { permitLineId:string; destinationLocationId:string; quantity:number; receiptId:string; idempotencyKey:string }): Promise<string> {
    return this.call(actor,'transport.receive',{schema:'transport',table:'permit_lines',id:x.permitLineId},'SELECT engine.receive_permit_line($1,$2,$3,$4,$5) AS result_id',[x.permitLineId,x.destinationLocationId,x.quantity,x.receiptId,x.idempotencyKey]);
  }

  /**
   * One atomic transaction: lock the permit, approve it, then reserve every
   * line through the engine. Per-line idempotency keys are derived from the
   * request key so a whole-request replay replays each line safely.
   */
  approvePermitAndReserveAll(
    actor: AuthenticatedActor,
    x: {
      permitId: string;
      decisionReason: string;
      evidenceDocumentIds?: string[];
      idempotencyKey: string;
    },
  ): Promise<{ permitId: string; status: string; linesReserved: number }> {
    return this.runner.run(
      actor,
      'transport.approve',
      { schema: 'transport', table: 'permits', id: x.permitId },
      async (client) => {
        const permitResult = await client.query<PermitRow>(
          'SELECT id, status, source_location_id, destination_location_id FROM transport.permits WHERE id = $1 FOR UPDATE',
          [x.permitId],
        );
        const permit = permitResult.rows[0];
        if (!permit) {
          throw new NotFoundException({ code: 'PERMIT_NOT_FOUND' });
        }
        if (!['DRAFT', 'SUBMITTED', 'APPROVED', 'RESERVED'].includes(permit.status)) {
          throw new ConflictException({ code: 'PERMIT_NOT_APPROVABLE' });
        }
        if (permit.status === 'DRAFT' || permit.status === 'SUBMITTED') {
          await client.query(
            `UPDATE transport.permits
                SET status = 'APPROVED', approved_by = $2, approved_at = now()
              WHERE id = $1`,
            [x.permitId, actor.userId],
          );
        }
        const linesResult = await client.query<PermitLineRow>(
          `SELECT id, lot_id, requested_quantity::text AS requested_quantity,
                  reserved_quantity::text AS reserved_quantity
             FROM transport.permit_lines
            WHERE permit_id = $1
            ORDER BY id
            FOR UPDATE`,
          [x.permitId],
        );
        for (const line of linesResult.rows) {
          await client.query(
            'SELECT engine.reserve_stock($1,$2,$3,$4,$5) AS result_id',
            [
              line.lot_id,
              permit.source_location_id,
              line.requested_quantity,
              line.id,
              `${x.idempotencyKey}:line:${line.id}`,
            ],
          );
        }
        const incomplete = await client.query<{ c: number }>(
          `SELECT count(*)::int AS c FROM transport.permit_lines
            WHERE permit_id = $1 AND reserved_quantity < requested_quantity`,
          [x.permitId],
        );
        const status = (incomplete.rows[0]?.c ?? 0) === 0 ? 'RESERVED' : 'APPROVED';
        if (status === 'RESERVED') {
          await client.query(
            "UPDATE transport.permits SET status = 'RESERVED' WHERE id = $1",
            [x.permitId],
          );
        }
        await this.linkEvidence(client, x.evidenceDocumentIds, 'transport', 'permits', x.permitId);
        await this.outbox.record(client, {
          aggregateSchema: 'transport',
          aggregateTable: 'permits',
          aggregateId: x.permitId,
          eventType: 'transport.permit.reserved',
          payload: { permitId: x.permitId, status, linesReserved: linesResult.rows.length },
        });
        return { permitId: x.permitId, status, linesReserved: linesResult.rows.length };
      },
    );
  }

  openManifest(
    actor: AuthenticatedActor,
    x: {
      permitId: string;
      manifestNo: string;
      lines: Array<{ permitLineId: string; quantity: number }>;
      idempotencyKey: string;
    },
  ): Promise<string> {
    return this.runner.run(
      actor,
      'transport.dispatch',
      { schema: 'transport', table: 'permits', id: x.permitId },
      async (client) => {
        const r = await client.query<{ result_id: string }>(
          'SELECT engine.open_transfer_manifest($1,$2,$3) AS result_id',
          [x.permitId, x.manifestNo, x.idempotencyKey],
        );
        const manifestId = r.rows[0].result_id;
        for (const line of x.lines) {
          const inserted = await client.query(
            `INSERT INTO engine.transfer_manifest_lines(
               manifest_id, permit_line_id, lot_id, dispatched_quantity)
             SELECT $1, $2, pl.lot_id, $3
               FROM transport.permit_lines pl
              WHERE pl.id = $2
                AND NOT EXISTS (
                  SELECT 1 FROM engine.transfer_manifest_lines
                   WHERE manifest_id = $1 AND permit_line_id = $2)`,
            [manifestId, line.permitLineId, line.quantity],
          );
          if ((inserted.rowCount ?? 0) === 0) {
            const exists = await client.query(
              'SELECT 1 FROM engine.transfer_manifest_lines WHERE manifest_id = $1 AND permit_line_id = $2',
              [manifestId, line.permitLineId],
            );
            if (exists.rows.length === 0) {
              throw new NotFoundException({ code: 'PERMIT_LINE_NOT_FOUND' });
            }
          }
        }
        await this.outbox.record(client, {
          aggregateSchema: 'engine',
          aggregateTable: 'transfer_manifests',
          aggregateId: manifestId,
          eventType: 'transport.manifest.opened',
          payload: { manifestId, permitId: x.permitId, manifestNo: x.manifestNo },
        });
        return manifestId;
      },
    );
  }

  dispatchManifest(
    actor: AuthenticatedActor,
    x: {
      manifestId: string;
      dispatchReference: string;
      dispatchedAt?: string;
      sealNumber?: string;
      vehicleReference?: string;
      carrierReference?: string;
      evidenceDocumentIds?: string[];
      idempotencyKey: string;
    },
  ): Promise<{ manifestId: string; status: string }> {
    return this.runner.run(
      actor,
      'transport.dispatch',
      { schema: 'engine', table: 'transfer_manifests', id: x.manifestId },
      async (client) => {
        const manifestResult = await client.query<{ id: string; permit_id: string; status: string }>(
          'SELECT id, permit_id, status FROM engine.transfer_manifests WHERE id = $1 FOR UPDATE',
          [x.manifestId],
        );
        const manifest = manifestResult.rows[0];
        if (!manifest) {
          throw new NotFoundException({ code: 'MANIFEST_NOT_FOUND' });
        }
        const linesResult = await client.query<{
          id: string;
          permit_line_id: string;
          dispatched_quantity: string;
        }>(
          `SELECT id, permit_line_id, dispatched_quantity::text AS dispatched_quantity
             FROM engine.transfer_manifest_lines
            WHERE manifest_id = $1
            ORDER BY id`,
          [x.manifestId],
        );
        for (const line of linesResult.rows) {
          await client.query(
            'SELECT engine.dispatch_permit_line($1,$2,$3) AS result_id',
            [
              line.permit_line_id,
              line.dispatched_quantity,
              `${x.idempotencyKey}:line:${line.id}`,
            ],
          );
        }
        await client.query(
          `UPDATE engine.transfer_manifests
              SET status = 'DISPATCHED',
                  dispatched_at = COALESCE($2::timestamptz, now()),
                  dispatched_by = $3,
                  dispatch_reference = $4,
                  seal_number = $5,
                  vehicle_reference = $6,
                  carrier_reference = $7
            WHERE id = $1`,
          [
            x.manifestId,
            x.dispatchedAt ?? null,
            actor.userId,
            x.dispatchReference,
            x.sealNumber ?? null,
            x.vehicleReference ?? null,
            x.carrierReference ?? null,
          ],
        );
        await client.query(
          `UPDATE transport.permits SET status = 'DISPATCHED'
            WHERE id = $1 AND status IN ('APPROVED', 'RESERVED')`,
          [manifest.permit_id],
        );
        await this.linkEvidence(client, x.evidenceDocumentIds, 'engine', 'transfer_manifests', x.manifestId);
        await this.outbox.record(client, {
          aggregateSchema: 'engine',
          aggregateTable: 'transfer_manifests',
          aggregateId: x.manifestId,
          eventType: 'transport.manifest.dispatched',
          payload: {
            manifestId: x.manifestId,
            permitId: manifest.permit_id,
            dispatchReference: x.dispatchReference,
          },
        });
        return { manifestId: x.manifestId, status: 'DISPATCHED' };
      },
    );
  }

  createReceipt(
    actor: AuthenticatedActor,
    x: {
      permitId: string;
      destinationLocationId: string;
      receivedAt?: string;
      lines: Array<{
        permitLineId: string;
        receivedQuantity: number;
        conditionStatus: string;
        discrepancyReason?: string;
      }>;
      evidenceDocumentIds?: string[];
      idempotencyKey: string;
    },
  ): Promise<{ receiptId: string }> {
    return this.runner.run(
      actor,
      'transport.receive',
      { schema: 'transport', table: 'permits', id: x.permitId },
      async (client) => {
        const receiptNo = `RCPT-${randomBytes(4).toString('hex').toUpperCase()}`;
        const discrepancies = x.lines
          .filter((l) => l.discrepancyReason || l.conditionStatus !== 'ACCEPTED')
          .map((l) => `${l.permitLineId}:${l.conditionStatus}${l.discrepancyReason ? `:${l.discrepancyReason}` : ''}`);
        const created = await client.query<{ id: string }>(
          `INSERT INTO transport.receipts(
             permit_id, receipt_no, received_at, received_by, discrepancy_notes)
           VALUES ($1, $2, COALESCE($3::timestamptz, now()), $4, $5)
           RETURNING id`,
          [
            x.permitId,
            receiptNo,
            x.receivedAt ?? null,
            actor.userId,
            discrepancies.length > 0 ? discrepancies.join('; ') : null,
          ],
        );
        const receiptId = created.rows[0].id;
        for (const line of x.lines) {
          await client.query(
            `INSERT INTO transport.receipt_lines(
               receipt_id, permit_line_id, received_quantity, condition_status, discrepancy_reason)
             VALUES ($1, $2, $3, $4, $5)`,
            [
              receiptId,
              line.permitLineId,
              line.receivedQuantity,
              line.conditionStatus,
              line.discrepancyReason ?? null,
            ],
          );
          await client.query(
            'SELECT engine.receive_permit_line($1,$2,$3,$4,$5) AS result_id',
            [
              line.permitLineId,
              x.destinationLocationId,
              line.receivedQuantity,
              receiptId,
              `${x.idempotencyKey}:line:${line.permitLineId}`,
            ],
          );
        }
        const incomplete = await client.query<{ c: number }>(
          `SELECT count(*)::int AS c FROM transport.permit_lines
            WHERE permit_id = $1 AND received_quantity < dispatched_quantity`,
          [x.permitId],
        );
        const permitStatus =
          (incomplete.rows[0]?.c ?? 0) === 0 ? 'RECEIVED' : 'PARTIALLY_RECEIVED';
        await client.query(
          'UPDATE transport.permits SET status = $2 WHERE id = $1',
          [x.permitId, permitStatus],
        );
        await this.linkEvidence(client, x.evidenceDocumentIds, 'transport', 'receipts', receiptId);
        await this.outbox.record(client, {
          aggregateSchema: 'transport',
          aggregateTable: 'receipts',
          aggregateId: receiptId,
          eventType: 'transport.receipt.recorded',
          payload: { receiptId, permitId: x.permitId, permitStatus, lines: x.lines.length },
        });
        return { receiptId };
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
