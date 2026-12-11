import { Injectable } from '@nestjs/common';
import { PoolClient } from 'pg';
import { AuthenticatedActor } from '../../common/auth/actor.decorator';
import { AuthorizationCommandRunner } from '../../common/authz/authorization-command.runner';
import { DatabaseService } from '../../common/database/database.service';
import { OutboxService } from '../../common/outbox/outbox.service';

export interface ListAccountsQuery {
  lotId?: string;
  locationId?: string;
  page: number;
  pageSize: number;
}

@Injectable()
export class InventoryCommandService {
  constructor(
    private readonly runner: AuthorizationCommandRunner,
    private readonly db: DatabaseService,
    private readonly outbox: OutboxService,
  ) {}

  receiveStock(actor: AuthenticatedActor, input: {
    lotId: string; locationId: string; quantity: number; referenceId: string;
    reason: string; idempotencyKey: string; evidenceDocumentIds?: string[];
  }): Promise<string> {
    return this.runner.run(actor, 'inventory.receive', { schema: 'logistics', table: 'shipments', id: input.referenceId }, async (client) => {
      const r = await client.query<{ result_id: string }>(
        'SELECT engine.receive_stock($1,$2,$3,$4,$5,$6) AS result_id',
        [input.lotId,input.locationId,input.quantity,input.referenceId,input.reason,input.idempotencyKey],
      );
      await this.linkEvidence(client, input.evidenceDocumentIds, 'logistics', 'shipments', input.referenceId);
      return r.rows[0].result_id;
    });
  }

  placeHold(actor: AuthenticatedActor, input: {
    lotId: string; locationId: string; quantity: number; holdNo: string; reason: string;
    sourceSchema?: string; sourceTable?: string; sourceId?: string; idempotencyKey: string;
    evidenceDocumentIds?: string[];
  }): Promise<string> {
    return this.runner.run(actor, 'inventory.hold', { schema: 'logistics', table: 'locations', id: input.locationId }, async (client) => {
      const r = await client.query<{ result_id: string }>(
        'SELECT engine.place_hold($1,$2,$3,$4,$5,$6,$7,$8,$9) AS result_id',
        [input.lotId,input.locationId,input.quantity,input.holdNo,input.reason,
          input.sourceSchema ?? null,input.sourceTable ?? null,input.sourceId ?? null,input.idempotencyKey],
      );
      await this.linkEvidence(client, input.evidenceDocumentIds, 'engine', 'hold_cases', r.rows[0].result_id);
      return r.rows[0].result_id;
    });
  }

  /** Scoped read: facility/org/unit-assigned actors only see their locations. */
  async listAccounts(actor: AuthenticatedActor, query: ListAccountsQuery): Promise<{
    rows: Array<Record<string, unknown>>;
    total: number;
    page: number;
    pageSize: number;
  }> {
    const assignments = await this.db.query<{
      organization_id: string | null;
      organizational_unit_id: string | null;
      facility_id: string | null;
    }>(
      `SELECT organization_id, organizational_unit_id, facility_id
         FROM core.user_roles
        WHERE user_id = $1 AND revoked_at IS NULL
          AND (effective_from IS NULL OR effective_from <= CURRENT_DATE)
          AND (effective_to IS NULL OR effective_to >= CURRENT_DATE)`,
      [actor.userId],
    );
    const hasGlobal = assignments.rows.some(
      (a) => !a.organization_id && !a.organizational_unit_id && !a.facility_id,
    );
    const facilityIds = [
      ...new Set(assignments.rows.map((a) => a.facility_id).filter(Boolean)),
    ] as string[];
    const orgIds = [
      ...new Set(assignments.rows.map((a) => a.organization_id).filter(Boolean)),
    ] as string[];
    const unitIds = [
      ...new Set(assignments.rows.map((a) => a.organizational_unit_id).filter(Boolean)),
    ] as string[];

    const params: unknown[] = [];
    const conditions: string[] = [];
    conditions.push(`($${params.push(query.lotId ?? null)}::uuid IS NULL OR ia.lot_id = $${params.length})`);
    conditions.push(`($${params.push(query.locationId ?? null)}::uuid IS NULL OR ia.location_id = $${params.length})`);
    if (!hasGlobal) {
      if (facilityIds.length > 0) {
        conditions.push(`l.facility_id = ANY($${params.push(facilityIds)}::uuid[])`);
      } else if (orgIds.length > 0) {
        conditions.push(`f.organization_id = ANY($${params.push(orgIds)}::uuid[])`);
      } else if (unitIds.length > 0) {
        conditions.push(`f.organizational_unit_id = ANY($${params.push(unitIds)}::uuid[])`);
      } else {
        conditions.push('FALSE');
      }
    }
    const whereSql = conditions.join(' AND ');
    const fromSql = `FROM logistics.inventory_accounts ia
       JOIN logistics.locations l ON l.id = ia.location_id
       LEFT JOIN core.facilities f ON f.id = l.facility_id
      WHERE ${whereSql}`;

    const countResult = await this.db.query<{ c: number }>(
      `SELECT count(*)::int AS c ${fromSql}`,
      params,
    );
    const offset = (query.page - 1) * query.pageSize;
    const rowsResult = await this.db.query(
      `SELECT ia.id, ia.lot_id, ia.location_id, ia.quantity_on_hand,
              ia.quantity_held, ia.quantity_reserved, ia.updated_at
         ${fromSql}
        ORDER BY ia.updated_at DESC
        LIMIT $${params.push(query.pageSize)} OFFSET $${params.push(offset)}`,
      params,
    );
    return {
      rows: rowsResult.rows as Array<Record<string, unknown>>,
      total: countResult.rows[0]?.c ?? 0,
      page: query.page,
      pageSize: query.pageSize,
    };
  }

  createShipment(
    actor: AuthenticatedActor,
    input: {
      shipmentNo: string;
      importerId: string;
      arrivalReference?: string;
      arrivalDate?: string;
      originCountryCode?: string;
      portOfEntry?: string;
      lines: Array<{ lotId: string; declaredQuantity: number; unitCode?: string }>;
    },
  ): Promise<{ shipmentId: string }> {
    return this.runner.run(actor, 'import.create', {}, async (client) => {
      await client.query('SELECT engine.require_permission($1)', ['import.create']);
      const created = await client.query<{ id: string }>(
        `INSERT INTO logistics.shipments(
           shipment_no, importer_id, arrival_reference, arrival_date,
           origin_country_code, port_of_entry, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING id`,
        [
          input.shipmentNo,
          input.importerId,
          input.arrivalReference ?? null,
          input.arrivalDate ?? null,
          input.originCountryCode ?? null,
          input.portOfEntry ?? null,
          actor.userId,
        ],
      );
      const shipmentId = created.rows[0].id;
      for (const line of input.lines) {
        await client.query(
          `INSERT INTO logistics.shipment_lines(
             shipment_id, lot_id, declared_quantity, unit_code)
           VALUES ($1, $2, $3, $4)`,
          [shipmentId, line.lotId, line.declaredQuantity, line.unitCode ?? null],
        );
      }
      await client.query(
        `INSERT INTO audit.security_events(
           event_type, outcome, actor_user_id, request_id, reason_code, details)
         VALUES ('ADMIN_SECURITY_CHANGE', 'SUCCESS', $1, $2, 'SHIPMENT_CREATED', $3::jsonb)`,
        [
          actor.userId,
          actor.requestId,
          JSON.stringify({ action: 'SHIPMENT_CREATED', shipmentId }),
        ],
      );
      await this.outbox.record(client, {
        aggregateSchema: 'logistics',
        aggregateTable: 'shipments',
        aggregateId: shipmentId,
        eventType: 'inventory.shipment.registered',
        payload: { shipmentId, shipmentNo: input.shipmentNo, lines: input.lines.length },
      });
      return { shipmentId };
    });
  }

  async listShipments(
    status?: string,
    limit = 100,
  ): Promise<Array<Record<string, unknown>>> {
    const safeLimit = Math.min(200, Math.max(1, limit));
    const result = await this.db.query(
      `SELECT id, shipment_no, importer_id, arrival_reference, arrival_date,
              origin_country_code, port_of_entry, status, created_at
         FROM logistics.shipments
        WHERE ($1::text IS NULL OR status = $1)
        ORDER BY created_at DESC
        LIMIT $2`,
      [status ?? null, safeLimit],
    );
    return result.rows as Array<Record<string, unknown>>;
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
