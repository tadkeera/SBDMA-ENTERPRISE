import { Injectable, NotFoundException } from '@nestjs/common';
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
       LEFT JOIN logistics.lots lt ON lt.id = ia.lot_id
       LEFT JOIN mdm.product_presentations pp ON pp.id = lt.presentation_id
       LEFT JOIN mdm.products pr ON pr.id = pp.product_id
      WHERE ${whereSql}`;

    const countResult = await this.db.query<{ c: number }>(
      `SELECT count(*)::int AS c ${fromSql}`,
      params,
    );
    const offset = (query.page - 1) * query.pageSize;
    const rowsResult = await this.db.query(
      `SELECT ia.id, ia.lot_id, ia.location_id, ia.quantity_on_hand,
              ia.quantity_held, ia.quantity_reserved, ia.quantity_quarantined,
              (ia.quantity_on_hand - ia.quantity_held - ia.quantity_reserved
                - ia.quantity_quarantined) AS quantity_available,
              l.location_code, l.name_ar AS location_name, l.location_type,
              lt.lot_number, lt.expiry_date, pr.trade_name AS product_name,
              ia.updated_at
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

  /** Shared location-scope assignments for scoped list queries. */
  private async locationScope(actor: AuthenticatedActor): Promise<{
    hasGlobal: boolean;
    facilityIds: string[];
    orgIds: string[];
    unitIds: string[];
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
    return {
      hasGlobal: assignments.rows.some(
        (a) => !a.organization_id && !a.organizational_unit_id && !a.facility_id,
      ),
      facilityIds: [
        ...new Set(assignments.rows.map((a) => a.facility_id).filter(Boolean)),
      ] as string[],
      orgIds: [
        ...new Set(assignments.rows.map((a) => a.organization_id).filter(Boolean)),
      ] as string[],
      unitIds: [
        ...new Set(
          assignments.rows.map((a) => a.organizational_unit_id).filter(Boolean),
        ),
      ] as string[],
    };
  }

  private scopeCondition(
    scope: Awaited<ReturnType<InventoryCommandService['locationScope']>>,
    locAlias: string,
    facAlias: string,
    params: unknown[],
  ): string {
    if (scope.hasGlobal) return 'TRUE';
    if (scope.facilityIds.length > 0) {
      return `${locAlias}.facility_id = ANY($${(params.push(scope.facilityIds), params.length)}::uuid[])`;
    }
    if (scope.orgIds.length > 0) {
      return `${facAlias}.organization_id = ANY($${(params.push(scope.orgIds), params.length)}::uuid[])`;
    }
    if (scope.unitIds.length > 0) {
      return `${facAlias}.organizational_unit_id = ANY($${(params.push(scope.unitIds), params.length)}::uuid[])`;
    }
    return 'FALSE';
  }

  issueStock(actor: AuthenticatedActor, input: {
    lotId: string; locationId: string; quantity: number;
    referenceSchema?: string; referenceTable?: string; referenceId?: string;
    reason: string; idempotencyKey: string; evidenceDocumentIds?: string[];
  }): Promise<string> {
    const refSchema = input.referenceSchema ?? (input.referenceId ? 'logistics' : null);
    const refTable = input.referenceTable ?? (input.referenceId ? 'shipments' : null);
    const refId = input.referenceId ?? null;
    return this.runner.run(actor, 'inventory.issue', { schema: 'logistics', table: 'locations', id: input.locationId }, async (client) => {
      const r = await client.query<{ result_id: string }>(
        'SELECT engine.issue_stock($1,$2,$3,$4,$5,$6,$7,$8) AS result_id',
        [input.lotId, input.locationId, input.quantity, refSchema, refTable, refId, input.reason, input.idempotencyKey],
      );
      if (refSchema && refTable && refId) {
        await this.linkEvidence(client, input.evidenceDocumentIds, refSchema, refTable, refId);
      }
      return r.rows[0].result_id;
    });
  }

  transferStock(actor: AuthenticatedActor, input: {
    lotId: string; fromLocationId: string; toLocationId: string;
    quantity: number; reason: string; idempotencyKey: string;
  }): Promise<string> {
    return this.runner.run(actor, 'inventory.transfer', { schema: 'logistics', table: 'locations', id: input.fromLocationId }, async (client) => {
      const r = await client.query<{ result_id: string }>(
        'SELECT engine.transfer_stock($1,$2,$3,$4,$5,$6) AS result_id',
        [input.lotId, input.fromLocationId, input.toLocationId, input.quantity, input.reason, input.idempotencyKey],
      );
      return r.rows[0].result_id;
    });
  }

  adjustStock(actor: AuthenticatedActor, input: {
    lotId: string; locationId: string; quantityDelta: number;
    reason: string; idempotencyKey: string;
  }): Promise<string> {
    return this.runner.run(actor, 'inventory.adjust', { schema: 'logistics', table: 'locations', id: input.locationId }, async (client) => {
      const r = await client.query<{ result_id: string }>(
        'SELECT engine.adjust_stock($1,$2,$3,$4,$5) AS result_id',
        [input.lotId, input.locationId, input.quantityDelta, input.reason, input.idempotencyKey],
      );
      return r.rows[0].result_id;
    });
  }

  requestHold(actor: AuthenticatedActor, input: {
    lotId: string; locationId: string; quantity: number; holdNo: string;
    reason: string; reasonCode?: string; legalReference?: string;
    inspectionId?: string; laboratoryResultId?: string;
    sourceSchema?: string; sourceTable?: string; sourceId?: string;
    scopeType?: string; idempotencyKey: string; evidenceDocumentIds?: string[];
  }): Promise<string> {
    return this.runner.run(actor, 'inventory.hold', { schema: 'logistics', table: 'locations', id: input.locationId }, async (client) => {
      const r = await client.query<{ result_id: string }>(
        'SELECT engine.request_hold($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) AS result_id',
        [input.lotId, input.locationId, input.quantity, input.holdNo, input.reason,
          input.reasonCode ?? null, input.legalReference ?? null,
          input.inspectionId ?? null, input.laboratoryResultId ?? null,
          input.sourceSchema ?? null, input.sourceTable ?? null,
          input.sourceId ?? null, input.scopeType ?? 'QUANTITY', input.idempotencyKey],
      );
      await this.linkEvidence(client, input.evidenceDocumentIds, 'engine', 'hold_cases', r.rows[0].result_id);
      return r.rows[0].result_id;
    });
  }

  quarantineStock(actor: AuthenticatedActor, input: {
    lotId: string; locationId: string; quantity: number; reason: string;
    legalReference?: string; inspectionId?: string; laboratoryResultId?: string;
    idempotencyKey: string; evidenceDocumentIds?: string[];
  }): Promise<string> {
    return this.runner.run(actor, 'inventory.quarantine', { schema: 'logistics', table: 'locations', id: input.locationId }, async (client) => {
      const r = await client.query<{ result_id: string }>(
        'SELECT engine.quarantine_stock($1,$2,$3,$4,$5,$6,$7,$8) AS result_id',
        [input.lotId, input.locationId, input.quantity, input.reason,
          input.legalReference ?? null, input.inspectionId ?? null,
          input.laboratoryResultId ?? null, input.idempotencyKey],
      );
      await this.linkEvidence(client, input.evidenceDocumentIds, 'logistics', 'quarantine_records', r.rows[0].result_id);
      return r.rows[0].result_id;
    });
  }

  releaseQuarantine(actor: AuthenticatedActor, input: {
    quarantineId: string; quantity: number; reason: string; idempotencyKey: string;
  }): Promise<string> {
    return this.runner.run(actor, 'inventory.release_quarantine', { schema: 'logistics', table: 'quarantine_records', id: input.quarantineId }, async (client) => {
      const r = await client.query<{ result_id: string }>(
        'SELECT engine.release_quarantine_stock($1,$2,$3,$4) AS result_id',
        [input.quarantineId, input.quantity, input.reason, input.idempotencyKey],
      );
      return r.rows[0].result_id;
    });
  }

  createLocation(actor: AuthenticatedActor, input: {
    locationCode: string; nameAr: string; locationType: string;
    facilityId?: string; parentLocationId?: string; governorateCode?: string;
  }): Promise<{ locationId: string }> {
    return this.runner.run(actor, 'inventory.create', {}, async (client) => {
      if (input.parentLocationId) {
        const parent = await client.query(
          'SELECT 1 FROM logistics.locations WHERE id = $1',
          [input.parentLocationId],
        );
        if (parent.rows.length === 0) {
          throw new NotFoundException({ code: 'LOCATION_NOT_FOUND' });
        }
      }
      if (input.facilityId) {
        const facility = await client.query(
          'SELECT 1 FROM core.facilities WHERE id = $1',
          [input.facilityId],
        );
        if (facility.rows.length === 0) {
          throw new NotFoundException({ code: 'FACILITY_NOT_FOUND' });
        }
      }
      const inserted = await client.query<{ id: string }>(
        `INSERT INTO logistics.locations(
           facility_id, location_code, name_ar, location_type,
           governorate_code, parent_location_id)
         VALUES ($1,$2,$3,$4,$5,$6)
         RETURNING id`,
        [
          input.facilityId ?? null,
          input.locationCode,
          input.nameAr,
          input.locationType,
          input.governorateCode ?? null,
          input.parentLocationId ?? null,
        ],
      );
      const locationId = inserted.rows[0].id;
      await this.outbox.record(client, {
        aggregateSchema: 'logistics',
        aggregateTable: 'locations',
        aggregateId: locationId,
        eventType: 'inventory.location.created',
        payload: { locationId, locationCode: input.locationCode, locationType: input.locationType },
      });
      return { locationId };
    });
  }

  createLot(actor: AuthenticatedActor, input: {
    presentationId: string; lotNumber: string;
    manufactureDate?: string; expiryDate?: string;
    manufacturerId?: string; registrationId?: string;
  }): Promise<{ lotId: string }> {
    return this.runner.run(actor, 'inventory.create', {}, async (client) => {
      const presentation = await client.query(
        'SELECT 1 FROM mdm.product_presentations WHERE id = $1',
        [input.presentationId],
      );
      if (presentation.rows.length === 0) {
        throw new NotFoundException({ code: 'PRESENTATION_NOT_FOUND' });
      }
      const inserted = await client.query<{ id: string }>(
        `INSERT INTO logistics.lots(
           presentation_id, registration_id, lot_number,
           manufacture_date, expiry_date, manufacturer_id)
         VALUES ($1,$2,$3,$4::date,$5::date,$6)
         RETURNING id`,
        [
          input.presentationId,
          input.registrationId ?? null,
          input.lotNumber,
          input.manufactureDate ?? null,
          input.expiryDate ?? null,
          input.manufacturerId ?? null,
        ],
      );
      const lotId = inserted.rows[0].id;
      await this.outbox.record(client, {
        aggregateSchema: 'logistics',
        aggregateTable: 'lots',
        aggregateId: lotId,
        eventType: 'inventory.lot.created',
        payload: { lotId, lotNumber: input.lotNumber },
      });
      return { lotId };
    });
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

  async listLocations(query: {
    locationType?: string;
    parentLocationId?: string;
    search?: string;
    limit?: number;
  }): Promise<Array<Record<string, unknown>>> {
    const limit = Math.min(200, Math.max(1, query.limit ?? 100));
    const result = await this.db.query(
      `SELECT l.id, l.facility_id, l.location_code, l.name_ar, l.location_type,
              l.governorate_code, l.parent_location_id, l.is_active
         FROM logistics.locations l
        WHERE l.is_active
          AND ($1::text IS NULL OR l.location_type = $1)
          AND ($2::uuid IS NULL OR l.parent_location_id = $2)
          AND ($3::text IS NULL OR l.location_code ILIKE '%' || $3 || '%'
               OR l.name_ar ILIKE '%' || $3 || '%')
        ORDER BY l.location_type, l.location_code
        LIMIT $4`,
      [query.locationType ?? null, query.parentLocationId ?? null, query.search ?? null, limit],
    );
    return result.rows as Array<Record<string, unknown>>;
  }

  async listLots(query: {
    search?: string;
    presentationId?: string;
    limit?: number;
  }): Promise<Array<Record<string, unknown>>> {
    const limit = Math.min(200, Math.max(1, query.limit ?? 100));
    const result = await this.db.query(
      `SELECT lt.id, lt.lot_number, lt.manufacture_date, lt.expiry_date,
              lt.presentation_id, lt.registration_id, lt.manufacturer_id,
              pr.trade_name AS product_name, m.name_ar AS manufacturer_name
         FROM logistics.lots lt
         JOIN mdm.product_presentations pp ON pp.id = lt.presentation_id
         JOIN mdm.products pr ON pr.id = pp.product_id
         LEFT JOIN mdm.manufacturers m ON m.id = lt.manufacturer_id
        WHERE ($1::text IS NULL OR lt.lot_number ILIKE '%' || $1 || '%'
               OR pr.trade_name ILIKE '%' || $1 || '%')
          AND ($2::uuid IS NULL OR lt.presentation_id = $2)
        ORDER BY lt.expiry_date NULLS LAST, lt.lot_number
        LIMIT $3`,
      [query.search ?? null, query.presentationId ?? null, limit],
    );
    return result.rows as Array<Record<string, unknown>>;
  }

  async listLedger(actor: AuthenticatedActor, query: {
    lotId?: string;
    locationId?: string;
    movementType?: string;
    limit?: number;
  }): Promise<Array<Record<string, unknown>>> {
    const limit = Math.min(200, Math.max(1, query.limit ?? 100));
    const params: unknown[] = [
      query.lotId ?? null,
      query.locationId ?? null,
      query.movementType ?? null,
    ];
    const scope = await this.locationScope(actor);
    const scopeSql = this.scopeCondition(scope, 'l', 'f', params);
    const result = await this.db.query(
      `SELECT le.id, le.transaction_id, le.lot_id, le.location_id,
              l.location_code, lt.lot_number, le.movement_type,
              le.quantity_delta, le.on_hand_delta, le.held_delta,
              le.reserved_delta, le.quarantined_delta,
              le.reference_schema, le.reference_table, le.reference_id,
              le.reason, le.recorded_by, le.occurred_at
         FROM logistics.inventory_ledger le
         JOIN logistics.locations l ON l.id = le.location_id
         LEFT JOIN core.facilities f ON f.id = l.facility_id
         LEFT JOIN logistics.lots lt ON lt.id = le.lot_id
        WHERE ($1::uuid IS NULL OR le.lot_id = $1)
          AND ($2::uuid IS NULL OR le.location_id = $2)
          AND ($3::text IS NULL OR le.movement_type = $3)
          AND ${scopeSql}
        ORDER BY le.occurred_at DESC, le.id DESC
        LIMIT $${params.push(limit)}`,
      params,
    );
    return result.rows as Array<Record<string, unknown>>;
  }

  async getLotTrace(actor: AuthenticatedActor, lotId: string): Promise<Record<string, unknown>> {
    const lotResult = await this.db.query(
      `SELECT lt.*, pr.trade_name AS product_name, pr.generic_display_name,
              m.name_ar AS manufacturer_name, r.siamed_reg_no
         FROM logistics.lots lt
         JOIN mdm.product_presentations pp ON pp.id = lt.presentation_id
         JOIN mdm.products pr ON pr.id = pp.product_id
         LEFT JOIN mdm.manufacturers m ON m.id = lt.manufacturer_id
         LEFT JOIN mdm.product_registrations r ON r.id = lt.registration_id
        WHERE lt.id = $1`,
      [lotId],
    );
    if (!lotResult.rows[0]) {
      throw new NotFoundException({ code: 'LOT_NOT_FOUND' });
    }
    const [accounts, ledger, holds, quarantines] = await Promise.all([
      this.listAccounts(actor, { lotId, page: 1, pageSize: 100 }).then((r) => r.rows),
      this.listLedger(actor, { lotId, limit: 100 }),
      this.listHolds(actor, { lotId, limit: 100 }),
      this.listQuarantines(actor, { lotId, limit: 100 }),
    ]);
    return {
      ...(lotResult.rows[0] as Record<string, unknown>),
      accounts,
      ledger,
      holds,
      quarantines,
    };
  }

  async listHolds(actor: AuthenticatedActor, query: {
    lotId?: string;
    locationId?: string;
    status?: string;
    limit?: number;
  }): Promise<Array<Record<string, unknown>>> {
    const limit = Math.min(200, Math.max(1, query.limit ?? 100));
    const params: unknown[] = [
      query.lotId ?? null,
      query.locationId ?? null,
      query.status ?? null,
    ];
    const scope = await this.locationScope(actor);
    const scopeSql = this.scopeCondition(scope, 'l', 'f', params);
    const result = await this.db.query(
      `SELECT h.id, h.hold_no, h.lot_id, lt.lot_number, h.location_id,
              l.location_code, h.quantity, h.released_quantity,
              (h.quantity - h.released_quantity) AS remaining_quantity,
              h.hold_reason, h.reason_code, h.legal_reference,
              h.scope_type, h.status, h.source_schema, h.source_table,
              h.source_id, h.inspection_id, h.laboratory_result_id,
              h.created_by, h.created_at, h.approved_by, h.approved_at
         FROM engine.hold_cases h
         JOIN logistics.locations l ON l.id = h.location_id
         LEFT JOIN core.facilities f ON f.id = l.facility_id
         LEFT JOIN logistics.lots lt ON lt.id = h.lot_id
        WHERE ($1::uuid IS NULL OR h.lot_id = $1)
          AND ($2::uuid IS NULL OR h.location_id = $2)
          AND ($3::text IS NULL OR h.status = $3)
          AND ${scopeSql}
        ORDER BY h.created_at DESC
        LIMIT $${params.push(limit)}`,
      params,
    );
    return result.rows as Array<Record<string, unknown>>;
  }

  async getHold(actor: AuthenticatedActor, holdId: string): Promise<Record<string, unknown>> {
    const params: unknown[] = [holdId];
    const scope = await this.locationScope(actor);
    const scopeSql = this.scopeCondition(scope, 'l', 'f', params);
    const direct = await this.db.query(
      `SELECT h.*, lt.lot_number, l.location_code
         FROM engine.hold_cases h
         JOIN logistics.locations l ON l.id = h.location_id
         LEFT JOIN core.facilities f ON f.id = l.facility_id
         LEFT JOIN logistics.lots lt ON lt.id = h.lot_id
        WHERE h.id = $1 AND ${scopeSql}`,
      params,
    );
    if (!direct.rows[0]) {
      throw new NotFoundException({ code: 'HOLD_NOT_FOUND' });
    }
    const events = await this.db.query(
      `SELECT * FROM engine.hold_events
        WHERE hold_id = $1 ORDER BY occurred_at ASC, id ASC`,
      [holdId],
    );
    return {
      ...(direct.rows[0] as Record<string, unknown>),
      events: events.rows,
    };
  }

  async listQuarantines(actor: AuthenticatedActor, query: {
    lotId?: string;
    locationId?: string;
    status?: string;
    limit?: number;
  }): Promise<Array<Record<string, unknown>>> {
    const limit = Math.min(200, Math.max(1, query.limit ?? 100));
    const params: unknown[] = [
      query.lotId ?? null,
      query.locationId ?? null,
      query.status ?? null,
    ];
    const scope = await this.locationScope(actor);
    const scopeSql = this.scopeCondition(scope, 'l', 'f', params);
    const result = await this.db.query(
      `SELECT q.id, q.quarantine_no, q.lot_id, lt.lot_number, q.location_id,
              l.location_code, q.quantity, q.released_quantity,
              (q.quantity - q.released_quantity) AS remaining_quantity,
              q.status, q.reason, q.legal_reference, q.inspection_id,
              q.laboratory_result_id, q.created_by, q.created_at, q.updated_at
         FROM logistics.quarantine_records q
         JOIN logistics.locations l ON l.id = q.location_id
         LEFT JOIN core.facilities f ON f.id = l.facility_id
         LEFT JOIN logistics.lots lt ON lt.id = q.lot_id
        WHERE ($1::uuid IS NULL OR q.lot_id = $1)
          AND ($2::uuid IS NULL OR q.location_id = $2)
          AND ($3::text IS NULL OR q.status = $3)
          AND ${scopeSql}
        ORDER BY q.created_at DESC
        LIMIT $${params.push(limit)}`,
      params,
    );
    return result.rows as Array<Record<string, unknown>>;
  }

  createStockCount(actor: AuthenticatedActor, input: {
    locationId: string; countNo: string; idempotencyKey: string;
  }): Promise<string> {
    return this.runner.run(actor, 'inventory.reconcile', { schema: 'logistics', table: 'locations', id: input.locationId }, async (client) => {
      const r = await client.query<{ result_id: string }>(
        'SELECT engine.create_stock_count($1,$2,$3) AS result_id',
        [input.locationId, input.countNo, input.idempotencyKey],
      );
      return r.rows[0].result_id;
    });
  }

  recordStockCountLine(actor: AuthenticatedActor, input: {
    stockCountId: string; lotId: string; countedQuantity: number;
    notes?: string; idempotencyKey: string;
  }): Promise<string> {
    return this.runner.run(actor, 'inventory.reconcile', { schema: 'logistics', table: 'stock_counts', id: input.stockCountId }, async (client) => {
      const r = await client.query<{ result_id: string }>(
        'SELECT engine.record_stock_count_line($1,$2,$3,$4,$5) AS result_id',
        [input.stockCountId, input.lotId, input.countedQuantity, input.notes ?? null, input.idempotencyKey],
      );
      return r.rows[0].result_id;
    });
  }

  reviewStockCount(actor: AuthenticatedActor, input: {
    stockCountId: string; idempotencyKey: string;
  }): Promise<string> {
    return this.runner.run(actor, 'inventory.review', { schema: 'logistics', table: 'stock_counts', id: input.stockCountId }, async (client) => {
      const r = await client.query<{ result_id: string }>(
        'SELECT engine.review_stock_count($1,$2) AS result_id',
        [input.stockCountId, input.idempotencyKey],
      );
      return r.rows[0].result_id;
    });
  }

  applyStockCount(actor: AuthenticatedActor, input: {
    stockCountId: string; reason: string; idempotencyKey: string;
  }): Promise<string> {
    return this.runner.run(actor, 'inventory.approve', { schema: 'logistics', table: 'stock_counts', id: input.stockCountId }, async (client) => {
      const r = await client.query<{ result_id: string }>(
        'SELECT engine.apply_stock_count($1,$2,$3) AS result_id',
        [input.stockCountId, input.reason, input.idempotencyKey],
      );
      return r.rows[0].result_id;
    });
  }

  async listStockCounts(actor: AuthenticatedActor, query: {
    locationId?: string;
    status?: string;
    limit?: number;
  }): Promise<Array<Record<string, unknown>>> {
    const limit = Math.min(200, Math.max(1, query.limit ?? 100));
    const params: unknown[] = [query.locationId ?? null, query.status ?? null];
    const scope = await this.locationScope(actor);
    const scopeSql = this.scopeCondition(scope, 'l', 'f', params);
    const result = await this.db.query(
      `SELECT c.id, c.count_no, c.location_id, l.location_code, c.status,
              c.created_by, c.reviewed_by, c.reviewed_at,
              c.applied_by, c.applied_at, c.created_at, c.updated_at
         FROM logistics.stock_counts c
         JOIN logistics.locations l ON l.id = c.location_id
         LEFT JOIN core.facilities f ON f.id = l.facility_id
        WHERE ($1::uuid IS NULL OR c.location_id = $1)
          AND ($2::text IS NULL OR c.status = $2)
          AND ${scopeSql}
        ORDER BY c.created_at DESC
        LIMIT $${params.push(limit)}`,
      params,
    );
    return result.rows as Array<Record<string, unknown>>;
  }

  async getStockCount(actor: AuthenticatedActor, stockCountId: string): Promise<Record<string, unknown>> {
    const header = await this.db.query(
      `SELECT c.*, l.location_code, l.name_ar AS location_name
         FROM logistics.stock_counts c
         JOIN logistics.locations l ON l.id = c.location_id
        WHERE c.id = $1`,
      [stockCountId],
    );
    if (!header.rows[0]) {
      throw new NotFoundException({ code: 'STOCK_COUNT_NOT_FOUND' });
    }
    const lines = await this.db.query(
      `SELECT ln.*, lt.lot_number, pr.trade_name AS product_name
         FROM logistics.stock_count_lines ln
         JOIN logistics.lots lt ON lt.id = ln.lot_id
         LEFT JOIN mdm.product_presentations pp ON pp.id = lt.presentation_id
         LEFT JOIN mdm.products pr ON pr.id = pp.product_id
        WHERE ln.stock_count_id = $1
        ORDER BY lt.lot_number`,
      [stockCountId],
    );
    void actor;
    return {
      ...(header.rows[0] as Record<string, unknown>),
      lines: lines.rows,
    };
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
