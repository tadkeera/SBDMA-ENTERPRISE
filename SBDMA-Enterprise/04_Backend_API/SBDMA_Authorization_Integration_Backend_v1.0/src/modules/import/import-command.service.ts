import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomBytes } from 'crypto';
import { PoolClient } from 'pg';
import { AuthenticatedActor } from '../../common/auth/actor.decorator';
import { AuthorizationCommandRunner } from '../../common/authz/authorization-command.runner';
import { OutboxService } from '../../common/outbox/outbox.service';

interface ImportRequestRow {
  id: string;
  request_no: string;
  direction: 'IMPORT' | 'EXPORT';
  status: string;
}

interface PermitRow {
  id: string;
  permit_no: string;
  request_id: string;
  status: string;
}

export interface CreateImportRequestInput {
  direction?: 'IMPORT' | 'EXPORT';
  importerId: string;
  requestType?: string;
  originCountryCode?: string;
  supplierName?: string;
  invoiceNo?: string;
  invoiceDate?: string;
  currency?: string;
  totalValue?: number;
  portOfEntry?: string;
  expectedArrivalDate?: string;
  justification?: string;
  idempotencyKey: string;
}

export interface UpdateImportRequestInput {
  requestId: string;
  supplierName?: string;
  invoiceNo?: string;
  invoiceDate?: string;
  currency?: string;
  totalValue?: number;
  portOfEntry?: string;
  expectedArrivalDate?: string;
  justification?: string;
  idempotencyKey: string;
}

export interface ReviewImportRequestInput {
  requestId: string;
  notes: string;
  decision?: 'FORWARD' | 'RETURN';
  idempotencyKey: string;
}

export interface ImportDecisionInput {
  requestId: string;
  reason: string;
  idempotencyKey: string;
}

export interface IssuePermitInput {
  requestId: string;
  validFrom: string;
  validTo: string;
  conditions?: string;
  permitType?: string;
  idempotencyKey: string;
}

export interface RevokePermitInput {
  permitId: string;
  reason: string;
  idempotencyKey: string;
}

export interface AddShipmentDocumentInput {
  requestId: string;
  documentId?: string;
  permitId?: string;
  documentTypeCode?: string;
  documentNo?: string;
  title?: string;
  issuer?: string;
  issueDate?: string;
  expiryDate?: string;
  idempotencyKey: string;
}

export interface VerifyShipmentDocumentInput {
  shipmentDocumentId: string;
  decision: 'VERIFIED' | 'REJECTED';
  notes?: string;
  idempotencyKey: string;
}

export interface CreateCustomsDeclarationInput {
  requestId: string;
  declarationNo: string;
  declarationDate: string;
  customsOffice?: string;
  declaredValue?: number;
  currency?: string;
  notes?: string;
  idempotencyKey: string;
}

export interface CreateArrivalInput {
  requestId: string;
  arrivalNo: string;
  arrivalDate: string;
  portOfEntry?: string;
  carrierName?: string;
  vehicleReference?: string;
  sealNo?: string;
  notes?: string;
  idempotencyKey: string;
}

export interface CreateConsignmentInspectionInput {
  requestId: string;
  outcome: 'PASSED' | 'FAILED' | 'CONDITIONAL';
  findings?: string;
  inspectionId?: string;
  inspectionType?: string;
  idempotencyKey: string;
}

export interface CreateQuantityReconciliationInput {
  requestId: string;
  declaredQuantity: number;
  arrivedQuantity: number;
  releasedQuantity?: number;
  unitCode?: string;
  notes?: string;
  idempotencyKey: string;
}

export interface CreateRegulatoryReleaseInput {
  requestId: string;
  decision: 'APPROVED' | 'REJECTED' | 'CONDITIONAL';
  conditions?: string;
  validUntil?: string;
  idempotencyKey: string;
}

function reference(prefix: string): string {
  return `${prefix}-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${randomBytes(4)
    .toString('hex')
    .toUpperCase()}`;
}

@Injectable()
export class ImportCommandService {
  constructor(
    private readonly runner: AuthorizationCommandRunner,
    private readonly outbox: OutboxService,
  ) {}

  private async beginIdempotent(
    client: PoolClient,
    operation: string,
    key: string,
    request: Record<string, unknown>,
  ): Promise<string | null> {
    const result = await client.query<{ replay: string | null }>(
      'SELECT engine.begin_idempotent($1,$2,$3::jsonb) AS replay',
      [operation, key, JSON.stringify(request)],
    );
    return result.rows[0]?.replay ?? null;
  }

  private async completeIdempotent(
    client: PoolClient,
    operation: string,
    key: string,
    entityId: string,
  ): Promise<void> {
    await client.query(
      'SELECT engine.complete_idempotent($1,$2,$3)',
      [operation, key, entityId],
    );
  }

  private async appendHistory(
    client: PoolClient,
    actor: AuthenticatedActor,
    input: {
      entityType: string;
      entityId: string;
      requestId: string;
      fromStatus: string | null;
      toStatus: string;
      action: string;
      reason?: string;
      details?: Record<string, unknown>;
    },
  ): Promise<void> {
    await client.query(
      `INSERT INTO import.status_history(
         entity_type, entity_id, import_request_id, from_status, to_status,
         action, reason, actor_user_id, http_request_id, details)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb)`,
      [
        input.entityType,
        input.entityId,
        input.requestId,
        input.fromStatus,
        input.toStatus,
        input.action,
        input.reason ?? null,
        actor.userId,
        actor.requestId,
        JSON.stringify(input.details ?? {}),
      ],
    );
  }

  private async lockRequest(
    client: PoolClient,
    requestId: string,
  ): Promise<ImportRequestRow> {
    const result = await client.query<ImportRequestRow>(
      `SELECT id, request_no, direction, status
         FROM import.requests
        WHERE id = $1 AND deleted_at IS NULL
        FOR UPDATE`,
      [requestId],
    );
    const request = result.rows[0];
    if (!request) {
      throw new NotFoundException({ code: 'IMPORT_REQUEST_NOT_FOUND' });
    }
    return request;
  }

  private requireStatus(
    request: ImportRequestRow,
    allowed: string[],
    code: string,
  ): void {
    if (!allowed.includes(request.status)) {
      throw new ConflictException({ code });
    }
  }

  private async requestStatus(client: PoolClient, requestId: string): Promise<string> {
    const result = await client.query<{ status: string }>(
      'SELECT status FROM import.requests WHERE id = $1',
      [requestId],
    );
    if (!result.rows[0]) {
      throw new NotFoundException({ code: 'IMPORT_REQUEST_NOT_FOUND' });
    }
    return result.rows[0].status;
  }

  createRequest(
    actor: AuthenticatedActor,
    input: CreateImportRequestInput,
  ): Promise<{
    requestId: string;
    requestNo: string;
    status: string;
    replayed: boolean;
  }> {
    return this.runner.run(actor, 'import.create', {}, async (client) => {
      const operation = 'import.request.create';
      const payload = {
        direction: input.direction ?? 'IMPORT',
        importerId: input.importerId,
        requestType: input.requestType ?? 'STANDARD',
        originCountryCode: input.originCountryCode ?? null,
        supplierName: input.supplierName ?? null,
        invoiceNo: input.invoiceNo ?? null,
        invoiceDate: input.invoiceDate ?? null,
        currency: input.currency ?? null,
        totalValue: input.totalValue ?? null,
        portOfEntry: input.portOfEntry ?? null,
        expectedArrivalDate: input.expectedArrivalDate ?? null,
        justification: input.justification ?? null,
      };
      const replay = await this.beginIdempotent(
        client,
        operation,
        input.idempotencyKey,
        payload,
      );
      if (replay) {
        const existing = await client.query<{ request_no: string; status: string }>(
          'SELECT request_no, status FROM import.requests WHERE id = $1',
          [replay],
        );
        return {
          requestId: replay,
          requestNo: existing.rows[0]?.request_no ?? '',
          status: existing.rows[0]?.status ?? 'UNKNOWN',
          replayed: true,
        };
      }

      const importer = await client.query<{ local_operational_status: string }>(
        'SELECT local_operational_status FROM mdm.importers WHERE id = $1',
        [input.importerId],
      );
      if (!importer.rows[0]) {
        throw new NotFoundException({ code: 'IMPORTER_NOT_FOUND' });
      }
      if (importer.rows[0].local_operational_status !== 'ACTIVE') {
        throw new BadRequestException({ code: 'IMPORTER_NOT_ACTIVE' });
      }

      const direction = input.direction ?? 'IMPORT';
      const requestNo = reference(direction === 'EXPORT' ? 'EXP' : 'IMP');
      const inserted = await client.query<{ id: string }>(
        `INSERT INTO import.requests(
           request_no, direction, importer_id, request_type,
           origin_country_code, supplier_name, invoice_no, invoice_date,
           currency, total_value, port_of_entry, expected_arrival_date,
           justification, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
         RETURNING id`,
        [
          requestNo,
          direction,
          input.importerId,
          input.requestType ?? 'STANDARD',
          input.originCountryCode ?? null,
          input.supplierName ?? null,
          input.invoiceNo ?? null,
          input.invoiceDate ?? null,
          input.currency ?? null,
          input.totalValue ?? null,
          input.portOfEntry ?? null,
          input.expectedArrivalDate ?? null,
          input.justification ?? null,
          actor.userId,
        ],
      );
      const requestId = inserted.rows[0].id;

      // The runner records authorization history only when the target already
      // has an id. A newly created request must record its creator explicitly
      // so the create/review and create/approve SoD rules can block later.
      await client.query(
        `INSERT INTO security.authorization_action_history(
           actor_user_id, permission_code, entity_schema, entity_table,
           entity_id, request_id, details)
         VALUES ($1,'import.create','import','requests',$2::uuid,$3,'{}'::jsonb)`,
        [actor.userId, requestId, actor.requestId],
      );
      await this.appendHistory(client, actor, {
        entityType: 'REQUEST',
        entityId: requestId,
        requestId,
        fromStatus: null,
        toStatus: 'DRAFT',
        action: 'CREATE',
        details: { direction, requestNo },
      });
      await this.outbox.record(client, {
        aggregateSchema: 'import',
        aggregateTable: 'requests',
        aggregateId: requestId,
        eventType: 'import.request.created',
        payload: { requestId, requestNo, direction },
      });
      await this.completeIdempotent(
        client,
        operation,
        input.idempotencyKey,
        requestId,
      );
      return { requestId, requestNo, status: 'DRAFT', replayed: false };
    });
  }

  updateRequest(
    actor: AuthenticatedActor,
    input: UpdateImportRequestInput,
  ): Promise<{ requestId: string; status: string; replayed: boolean }> {
    return this.runner.run(
      actor,
      'import.update',
      { schema: 'import', table: 'requests', id: input.requestId },
      async (client) => {
        const operation = 'import.request.update';
        const replay = await this.beginIdempotent(
          client,
          operation,
          input.idempotencyKey,
          {
            requestId: input.requestId,
            supplierName: input.supplierName ?? null,
            invoiceNo: input.invoiceNo ?? null,
            invoiceDate: input.invoiceDate ?? null,
            currency: input.currency ?? null,
            totalValue: input.totalValue ?? null,
            portOfEntry: input.portOfEntry ?? null,
            expectedArrivalDate: input.expectedArrivalDate ?? null,
            justification: input.justification ?? null,
          },
        );
        if (replay) {
          return {
            requestId: replay,
            status: await this.requestStatus(client, replay),
            replayed: true,
          };
        }
        const request = await this.lockRequest(client, input.requestId);
        this.requireStatus(request, ['DRAFT'], 'IMPORT_REQUEST_NOT_EDITABLE');
        await client.query(
          `UPDATE import.requests
              SET supplier_name = COALESCE($2, supplier_name),
                  invoice_no = COALESCE($3, invoice_no),
                  invoice_date = COALESCE($4::date, invoice_date),
                  currency = COALESCE($5, currency),
                  total_value = COALESCE($6, total_value),
                  port_of_entry = COALESCE($7, port_of_entry),
                  expected_arrival_date = COALESCE($8::date, expected_arrival_date),
                  justification = COALESCE($9, justification)
            WHERE id = $1`,
          [
            input.requestId,
            input.supplierName ?? null,
            input.invoiceNo ?? null,
            input.invoiceDate ?? null,
            input.currency ?? null,
            input.totalValue ?? null,
            input.portOfEntry ?? null,
            input.expectedArrivalDate ?? null,
            input.justification ?? null,
          ],
        );
        await this.appendHistory(client, actor, {
          entityType: 'REQUEST',
          entityId: input.requestId,
          requestId: input.requestId,
          fromStatus: request.status,
          toStatus: request.status,
          action: 'UPDATE',
        });
        await this.completeIdempotent(
          client,
          operation,
          input.idempotencyKey,
          input.requestId,
        );
        return {
          requestId: input.requestId,
          status: request.status,
          replayed: false,
        };
      },
    );
  }

  submitRequest(
    actor: AuthenticatedActor,
    input: ImportDecisionInput,
  ): Promise<{ requestId: string; status: string; replayed: boolean }> {
    return this.transition(actor, input, {
      permission: 'import.submit',
      operation: 'import.request.submit',
      allowed: ['DRAFT'],
      errorCode: 'IMPORT_REQUEST_NOT_SUBMITTABLE',
      nextStatus: 'SUBMITTED',
      action: 'SUBMIT',
      updateSql: `UPDATE import.requests
                     SET status = 'SUBMITTED',
                         submitted_at = clock_timestamp(),
                         submitted_by = $2
                   WHERE id = $1`,
    });
  }

  reviewRequest(
    actor: AuthenticatedActor,
    input: ReviewImportRequestInput,
  ): Promise<{ requestId: string; status: string; replayed: boolean }> {
    return this.runner.run(
      actor,
      'import.review',
      { schema: 'import', table: 'requests', id: input.requestId },
      async (client) => {
        const operation = 'import.request.review';
        const replay = await this.beginIdempotent(
          client,
          operation,
          input.idempotencyKey,
          { requestId: input.requestId, notes: input.notes, decision: input.decision ?? 'FORWARD' },
        );
        if (replay) {
          return {
            requestId: replay,
            status: await this.requestStatus(client, replay),
            replayed: true,
          };
        }
        const request = await this.lockRequest(client, input.requestId);
        this.requireStatus(request, ['SUBMITTED'], 'IMPORT_REQUEST_NOT_REVIEWABLE');
        const returned = input.decision === 'RETURN';
        const nextStatus = returned ? 'DRAFT' : 'UNDER_REVIEW';
        await client.query(
          `UPDATE import.requests
              SET status = $2,
                  reviewed_at = clock_timestamp(),
                  reviewed_by = $3,
                  review_notes = $4
            WHERE id = $1`,
          [input.requestId, nextStatus, actor.userId, input.notes],
        );
        await this.appendHistory(client, actor, {
          entityType: 'REQUEST',
          entityId: input.requestId,
          requestId: input.requestId,
          fromStatus: request.status,
          toStatus: nextStatus,
          action: returned ? 'RETURN' : 'REVIEW',
          reason: input.notes,
        });
        await this.outbox.record(client, {
          aggregateSchema: 'import',
          aggregateTable: 'requests',
          aggregateId: input.requestId,
          eventType: returned
            ? 'import.request.returned'
            : 'import.request.reviewed',
          payload: { requestId: input.requestId, status: nextStatus },
        });
        await this.completeIdempotent(
          client,
          operation,
          input.idempotencyKey,
          input.requestId,
        );
        return { requestId: input.requestId, status: nextStatus, replayed: false };
      },
    );
  }

  approveRequest(
    actor: AuthenticatedActor,
    input: ImportDecisionInput,
  ): Promise<{ requestId: string; status: string; replayed: boolean }> {
    return this.transition(actor, input, {
      permission: 'import.approve',
      operation: 'import.request.approve',
      allowed: ['UNDER_REVIEW'],
      errorCode: 'IMPORT_REQUEST_NOT_APPROVABLE',
      nextStatus: 'APPROVED',
      action: 'APPROVE',
      reason: input.reason,
      updateSql: `UPDATE import.requests
                     SET status = 'APPROVED',
                         approved_at = clock_timestamp(),
                         approved_by = $2,
                         approval_reason = $3
                   WHERE id = $1`,
    });
  }

  rejectRequest(
    actor: AuthenticatedActor,
    input: ImportDecisionInput,
  ): Promise<{ requestId: string; status: string; replayed: boolean }> {
    return this.transition(actor, input, {
      permission: 'import.approve',
      operation: 'import.request.reject',
      allowed: ['SUBMITTED', 'UNDER_REVIEW'],
      errorCode: 'IMPORT_REQUEST_NOT_REJECTABLE',
      nextStatus: 'REJECTED',
      action: 'REJECT',
      reason: input.reason,
      updateSql: `UPDATE import.requests
                     SET status = 'REJECTED',
                         rejected_at = clock_timestamp(),
                         rejected_by = $2,
                         rejection_reason = $3
                   WHERE id = $1`,
    });
  }

  cancelRequest(
    actor: AuthenticatedActor,
    input: ImportDecisionInput,
  ): Promise<{ requestId: string; status: string; replayed: boolean }> {
    return this.transition(actor, input, {
      permission: 'import.update',
      operation: 'import.request.cancel',
      allowed: ['DRAFT', 'SUBMITTED'],
      errorCode: 'IMPORT_REQUEST_NOT_CANCELLABLE',
      nextStatus: 'CANCELLED',
      action: 'CANCEL',
      reason: input.reason,
      updateSql: `UPDATE import.requests
                     SET status = 'CANCELLED',
                         cancelled_at = clock_timestamp(),
                         cancelled_by = $2,
                         cancel_reason = $3
                   WHERE id = $1`,
    });
  }

  closeRequest(
    actor: AuthenticatedActor,
    input: ImportDecisionInput,
  ): Promise<{ requestId: string; status: string; replayed: boolean }> {
    return this.transition(actor, input, {
      permission: 'import.approve',
      operation: 'import.request.close',
      allowed: ['RELEASED'],
      errorCode: 'IMPORT_REQUEST_NOT_CLOSABLE',
      nextStatus: 'CLOSED',
      action: 'CLOSE',
      reason: input.reason,
      updateSql: `UPDATE import.requests
                     SET status = 'CLOSED',
                         closed_at = clock_timestamp(),
                         closed_by = $2
                   WHERE id = $1
                     AND $3::text IS NOT NULL`,
    });
  }

  deleteRequest(
    actor: AuthenticatedActor,
    input: ImportDecisionInput,
  ): Promise<{ requestId: string; status: string; replayed: boolean }> {
    return this.runner.run(
      actor,
      'import.delete',
      { schema: 'import', table: 'requests', id: input.requestId },
      async (client) => {
        const operation = 'import.request.delete';
        const replay = await this.beginIdempotent(
          client,
          operation,
          input.idempotencyKey,
          { requestId: input.requestId },
        );
        if (replay) {
          return {
            requestId: replay,
            status: await this.requestStatus(client, replay),
            replayed: true,
          };
        }
        const request = await this.lockRequest(client, input.requestId);
        this.requireStatus(request, ['DRAFT', 'CANCELLED'], 'IMPORT_REQUEST_NOT_DELETABLE');
        await client.query(
          `UPDATE import.requests
              SET deleted_at = clock_timestamp(), deleted_by = $2
            WHERE id = $1`,
          [input.requestId, actor.userId],
        );
        await this.appendHistory(client, actor, {
          entityType: 'REQUEST',
          entityId: input.requestId,
          requestId: input.requestId,
          fromStatus: request.status,
          toStatus: request.status,
          action: 'DELETE',
          reason: input.reason,
        });
        await this.outbox.record(client, {
          aggregateSchema: 'import',
          aggregateTable: 'requests',
          aggregateId: input.requestId,
          eventType: 'import.request.deleted',
          payload: { requestId: input.requestId, status: request.status },
        });
        await this.completeIdempotent(
          client,
          operation,
          input.idempotencyKey,
          input.requestId,
        );
        return {
          requestId: input.requestId,
          status: request.status,
          replayed: false,
        };
      },
    );
  }

  private transition(
    actor: AuthenticatedActor,
    input: ImportDecisionInput,
    config: {
      permission: string;
      operation: string;
      allowed: string[];
      errorCode: string;
      nextStatus: string;
      action: string;
      reason?: string;
      updateSql: string;
    },
  ): Promise<{ requestId: string; status: string; replayed: boolean }> {
    return this.runner.run(
      actor,
      config.permission,
      { schema: 'import', table: 'requests', id: input.requestId },
      async (client) => {
        const replay = await this.beginIdempotent(
          client,
          config.operation,
          input.idempotencyKey,
          { requestId: input.requestId, reason: input.reason ?? null },
        );
        if (replay) {
          return {
            requestId: replay,
            status: await this.requestStatus(client, replay),
            replayed: true,
          };
        }
        const request = await this.lockRequest(client, input.requestId);
        this.requireStatus(request, config.allowed, config.errorCode);
        const values: unknown[] = [input.requestId, actor.userId];
        if (config.reason !== undefined) values.push(config.reason);
        await client.query(config.updateSql, values);
        await this.appendHistory(client, actor, {
          entityType: 'REQUEST',
          entityId: input.requestId,
          requestId: input.requestId,
          fromStatus: request.status,
          toStatus: config.nextStatus,
          action: config.action,
          reason: config.reason ?? input.reason,
        });
        await this.outbox.record(client, {
          aggregateSchema: 'import',
          aggregateTable: 'requests',
          aggregateId: input.requestId,
          eventType: `import.request.${config.action.toLowerCase()}`,
          payload: {
            requestId: input.requestId,
            status: config.nextStatus,
            fromStatus: request.status,
          },
        });
        await this.completeIdempotent(
          client,
          config.operation,
          input.idempotencyKey,
          input.requestId,
        );
        return {
          requestId: input.requestId,
          status: config.nextStatus,
          replayed: false,
        };
      },
    );
  }

  issuePermit(
    actor: AuthenticatedActor,
    input: IssuePermitInput,
  ): Promise<{
    permitId: string;
    permitNo: string;
    status: string;
    replayed: boolean;
  }> {
    return this.runner.run(
      actor,
      'import.approve',
      { schema: 'import', table: 'requests', id: input.requestId },
      async (client) => {
        const operation = 'import.permit.issue';
        const replay = await this.beginIdempotent(
          client,
          operation,
          input.idempotencyKey,
          {
            requestId: input.requestId,
            validFrom: input.validFrom,
            validTo: input.validTo,
            permitType: input.permitType ?? null,
          },
        );
        if (replay) {
          const existing = await client.query<{ permit_no: string; status: string }>(
            'SELECT permit_no, status FROM import.permits WHERE id = $1',
            [replay],
          );
          return {
            permitId: replay,
            permitNo: existing.rows[0]?.permit_no ?? '',
            status: existing.rows[0]?.status ?? 'UNKNOWN',
            replayed: true,
          };
        }
        const request = await this.lockRequest(client, input.requestId);
        this.requireStatus(request, ['APPROVED'], 'IMPORT_REQUEST_NOT_PERMITTABLE');
        if (input.validTo < input.validFrom) {
          throw new BadRequestException({ code: 'INVALID_PERMIT_VALIDITY_WINDOW' });
        }
        const active = await client.query(
          `SELECT 1 FROM import.permits
            WHERE request_id = $1 AND status IN ('ISSUED','USED')`,
          [input.requestId],
        );
        if (active.rows.length > 0) {
          throw new ConflictException({ code: 'ACTIVE_PERMIT_EXISTS' });
        }
        const permitType =
          input.permitType ??
          (request.direction === 'EXPORT' ? 'EXPORT_PERMIT' : 'IMPORT_PERMIT');
        const permitNo = reference('PRM');
        const inserted = await client.query<{ id: string }>(
          `INSERT INTO import.permits(
             permit_no, request_id, direction, permit_type, status,
             valid_from, valid_to, conditions, issued_by)
           VALUES ($1,$2,$3,$4,'ISSUED',$5::date,$6::date,$7,$8)
           RETURNING id`,
          [
            permitNo,
            input.requestId,
            request.direction,
            permitType,
            input.validFrom,
            input.validTo,
            input.conditions ?? null,
            actor.userId,
          ],
        );
        const permitId = inserted.rows[0].id;
        await client.query(
          "UPDATE import.requests SET status = 'PERMIT_ISSUED' WHERE id = $1",
          [input.requestId],
        );
        await this.appendHistory(client, actor, {
          entityType: 'REQUEST',
          entityId: input.requestId,
          requestId: input.requestId,
          fromStatus: request.status,
          toStatus: 'PERMIT_ISSUED',
          action: 'ISSUE_PERMIT',
          details: { permitId, permitNo },
        });
        await this.appendHistory(client, actor, {
          entityType: 'PERMIT',
          entityId: permitId,
          requestId: input.requestId,
          fromStatus: null,
          toStatus: 'ISSUED',
          action: 'ISSUE',
          details: { permitNo, permitType, validFrom: input.validFrom, validTo: input.validTo },
        });
        await this.outbox.record(client, {
          aggregateSchema: 'import',
          aggregateTable: 'permits',
          aggregateId: permitId,
          eventType: 'import.permit.issued',
          payload: { permitId, permitNo, requestId: input.requestId },
        });
        await this.completeIdempotent(
          client,
          operation,
          input.idempotencyKey,
          permitId,
        );
        return { permitId, permitNo, status: 'ISSUED', replayed: false };
      },
    );
  }

  revokePermit(
    actor: AuthenticatedActor,
    input: RevokePermitInput,
  ): Promise<{ permitId: string; status: string; replayed: boolean }> {
    return this.runner.run(
      actor,
      'import.approve',
      { schema: 'import', table: 'permits', id: input.permitId },
      async (client) => {
        const operation = 'import.permit.revoke';
        const replay = await this.beginIdempotent(
          client,
          operation,
          input.idempotencyKey,
          { permitId: input.permitId, reason: input.reason },
        );
        if (replay) {
          const existing = await client.query<{ status: string }>(
            'SELECT status FROM import.permits WHERE id = $1',
            [replay],
          );
          return {
            permitId: replay,
            status: existing.rows[0]?.status ?? 'UNKNOWN',
            replayed: true,
          };
        }
        const result = await client.query<PermitRow>(
          `SELECT id, permit_no, request_id, status
             FROM import.permits WHERE id = $1 FOR UPDATE`,
          [input.permitId],
        );
        const permit = result.rows[0];
        if (!permit) {
          throw new NotFoundException({ code: 'IMPORT_PERMIT_NOT_FOUND' });
        }
        if (!['ISSUED', 'USED'].includes(permit.status)) {
          throw new ConflictException({ code: 'IMPORT_PERMIT_NOT_REVOCABLE' });
        }
        await client.query(
          `UPDATE import.permits
              SET status = 'REVOKED',
                  revoked_at = clock_timestamp(),
                  revoked_by = $2,
                  revoke_reason = $3
            WHERE id = $1`,
          [input.permitId, actor.userId, input.reason],
        );
        await this.appendHistory(client, actor, {
          entityType: 'PERMIT',
          entityId: input.permitId,
          requestId: permit.request_id,
          fromStatus: permit.status,
          toStatus: 'REVOKED',
          action: 'REVOKE',
          reason: input.reason,
        });
        await this.outbox.record(client, {
          aggregateSchema: 'import',
          aggregateTable: 'permits',
          aggregateId: input.permitId,
          eventType: 'import.permit.revoked',
          payload: { permitId: input.permitId, requestId: permit.request_id },
        });
        await this.completeIdempotent(
          client,
          operation,
          input.idempotencyKey,
          input.permitId,
        );
        return { permitId: input.permitId, status: 'REVOKED', replayed: false };
      },
    );
  }

  addShipmentDocument(
    actor: AuthenticatedActor,
    input: AddShipmentDocumentInput,
  ): Promise<{
    shipmentDocumentId: string;
    documentId: string;
    status: string;
    replayed: boolean;
  }> {
    return this.runner.run(actor, 'import.create', {}, async (client) => {
      const operation = 'import.document.add';
      const replay = await this.beginIdempotent(
        client,
        operation,
        input.idempotencyKey,
        {
          requestId: input.requestId,
          documentId: input.documentId ?? null,
          title: input.title ?? null,
          documentTypeCode: input.documentTypeCode ?? null,
        },
      );
      if (replay) {
        const existing = await client.query<{
          document_id: string;
          verification_status: string;
        }>(
          `SELECT document_id, verification_status
             FROM import.shipment_documents WHERE id = $1`,
          [replay],
        );
        return {
          shipmentDocumentId: replay,
          documentId: existing.rows[0]?.document_id ?? '',
          status: existing.rows[0]?.verification_status ?? 'UNKNOWN',
          replayed: true,
        };
      }
      const request = await this.lockRequest(client, input.requestId);
      if (['CANCELLED', 'REJECTED', 'CLOSED'].includes(request.status)) {
        throw new ConflictException({ code: 'IMPORT_REQUEST_NOT_DOCUMENTABLE' });
      }
      if (input.permitId) {
        const permit = await client.query(
          'SELECT 1 FROM import.permits WHERE id = $1 AND request_id = $2',
          [input.permitId, input.requestId],
        );
        if (permit.rows.length === 0) {
          throw new NotFoundException({ code: 'IMPORT_PERMIT_NOT_FOUND' });
        }
      }

      let documentId = input.documentId;
      if (documentId) {
        const existingDocument = await client.query(
          'SELECT 1 FROM documents.documents WHERE id = $1',
          [documentId],
        );
        if (existingDocument.rows.length === 0) {
          throw new NotFoundException({ code: 'DOCUMENT_NOT_FOUND' });
        }
      } else {
        if (!input.title?.trim()) {
          throw new BadRequestException({ code: 'DOCUMENT_TITLE_REQUIRED' });
        }
        const document = await client.query<{ id: string }>(
          `INSERT INTO documents.documents(
             document_type_code, document_no, title, issuer,
             issue_date, expiry_date, confidentiality, created_by)
           VALUES ($1,$2,$3,$4,$5::date,$6::date,'INTERNAL',$7)
           RETURNING id`,
          [
            input.documentTypeCode ?? null,
            input.documentNo ?? null,
            input.title,
            input.issuer ?? null,
            input.issueDate ?? null,
            input.expiryDate ?? null,
            actor.userId,
          ],
        );
        documentId = document.rows[0].id;
      }

      const inserted = await client.query<{ id: string }>(
        `INSERT INTO import.shipment_documents(
           request_id, permit_id, document_id, document_type_code,
           document_no, issuer, issue_date, expiry_date,
           verification_status, created_by)
         SELECT $1, $2, d.id, d.document_type_code, d.document_no, d.issuer,
                d.issue_date, d.expiry_date, 'PENDING', $3
           FROM documents.documents d
          WHERE d.id = $4
         RETURNING id`,
        [
          input.requestId,
          input.permitId ?? null,
          actor.userId,
          documentId,
        ],
      );
      if (!inserted.rows[0]) {
        throw new NotFoundException({ code: 'DOCUMENT_NOT_FOUND' });
      }
      const shipmentDocumentId = inserted.rows[0].id;
      await client.query(
        `INSERT INTO documents.document_links(
           document_id, entity_schema, entity_table, entity_id)
         SELECT $1, 'import', 'requests', $2::uuid
          WHERE NOT EXISTS (
            SELECT 1 FROM documents.document_links
             WHERE document_id = $1 AND entity_schema = 'import'
               AND entity_table = 'requests' AND entity_id = $2::uuid)`,
        [documentId, input.requestId],
      );
      await this.appendHistory(client, actor, {
        entityType: 'SHIPMENT_DOCUMENT',
        entityId: shipmentDocumentId,
        requestId: input.requestId,
        fromStatus: null,
        toStatus: 'PENDING',
        action: 'CREATE',
        details: { documentId },
      });
      await this.outbox.record(client, {
        aggregateSchema: 'import',
        aggregateTable: 'shipment_documents',
        aggregateId: shipmentDocumentId,
        eventType: 'import.document.added',
        payload: { shipmentDocumentId, requestId: input.requestId, documentId },
      });
      await this.completeIdempotent(
        client,
        operation,
        input.idempotencyKey,
        shipmentDocumentId,
      );
      return {
        shipmentDocumentId,
        documentId,
        status: 'PENDING',
        replayed: false,
      };
    });
  }

  verifyShipmentDocument(
    actor: AuthenticatedActor,
    input: VerifyShipmentDocumentInput,
  ): Promise<{ shipmentDocumentId: string; status: string; replayed: boolean }> {
    return this.runner.run(
      actor,
      'import.review',
      {
        schema: 'import',
        table: 'shipment_documents',
        id: input.shipmentDocumentId,
      },
      async (client) => {
        const operation = 'import.document.verify';
        const replay = await this.beginIdempotent(
          client,
          operation,
          input.idempotencyKey,
          {
            shipmentDocumentId: input.shipmentDocumentId,
            decision: input.decision,
          },
        );
        if (replay) {
          const existing = await client.query<{ verification_status: string }>(
            'SELECT verification_status FROM import.shipment_documents WHERE id = $1',
            [replay],
          );
          return {
            shipmentDocumentId: replay,
            status: existing.rows[0]?.verification_status ?? 'UNKNOWN',
            replayed: true,
          };
        }
        const result = await client.query<{
          id: string;
          request_id: string;
          verification_status: string;
        }>(
          `SELECT id, request_id, verification_status
             FROM import.shipment_documents WHERE id = $1 FOR UPDATE`,
          [input.shipmentDocumentId],
        );
        const document = result.rows[0];
        if (!document) {
          throw new NotFoundException({ code: 'IMPORT_DOCUMENT_NOT_FOUND' });
        }
        if (document.verification_status !== 'PENDING') {
          throw new ConflictException({ code: 'IMPORT_DOCUMENT_NOT_VERIFIABLE' });
        }
        await client.query(
          `UPDATE import.shipment_documents
              SET verification_status = $2,
                  verified_at = clock_timestamp(),
                  verified_by = $3,
                  verification_notes = $4
            WHERE id = $1`,
          [
            input.shipmentDocumentId,
            input.decision,
            actor.userId,
            input.notes ?? null,
          ],
        );
        await this.appendHistory(client, actor, {
          entityType: 'SHIPMENT_DOCUMENT',
          entityId: input.shipmentDocumentId,
          requestId: document.request_id,
          fromStatus: 'PENDING',
          toStatus: input.decision,
          action: 'VERIFY',
          reason: input.notes,
        });
        await this.outbox.record(client, {
          aggregateSchema: 'import',
          aggregateTable: 'shipment_documents',
          aggregateId: input.shipmentDocumentId,
          eventType: 'import.document.verified',
          payload: {
            shipmentDocumentId: input.shipmentDocumentId,
            requestId: document.request_id,
            status: input.decision,
          },
        });
        await this.completeIdempotent(
          client,
          operation,
          input.idempotencyKey,
          input.shipmentDocumentId,
        );
        return {
          shipmentDocumentId: input.shipmentDocumentId,
          status: input.decision,
          replayed: false,
        };
      },
    );
  }

  recordCustomsDeclaration(
    actor: AuthenticatedActor,
    input: CreateCustomsDeclarationInput,
  ): Promise<{ customsDeclarationId: string; status: string; replayed: boolean }> {
    return this.runner.run(
      actor,
      'import.update',
      { schema: 'import', table: 'requests', id: input.requestId },
      async (client) => {
        const operation = 'import.customs.record';
        const replay = await this.beginIdempotent(
          client,
          operation,
          input.idempotencyKey,
          {
            requestId: input.requestId,
            declarationNo: input.declarationNo,
            declarationDate: input.declarationDate,
          },
        );
        if (replay) {
          const existing = await client.query<{ status: string }>(
            'SELECT status FROM import.customs_declarations WHERE id = $1',
            [replay],
          );
          return {
            customsDeclarationId: replay,
            status: existing.rows[0]?.status ?? 'UNKNOWN',
            replayed: true,
          };
        }
        const request = await this.lockRequest(client, input.requestId);
        if (['CANCELLED', 'REJECTED', 'CLOSED'].includes(request.status)) {
          throw new ConflictException({ code: 'IMPORT_REQUEST_NOT_EDITABLE' });
        }
        const inserted = await client.query<{ id: string }>(
          `INSERT INTO import.customs_declarations(
             request_id, declaration_no, declaration_date, customs_office,
             declared_value, currency, status, created_by)
           VALUES ($1,$2,$3::date,$4,$5,$6,'SUBMITTED',$7)
           RETURNING id`,
          [
            input.requestId,
            input.declarationNo,
            input.declarationDate,
            input.customsOffice ?? null,
            input.declaredValue ?? null,
            input.currency ?? null,
            actor.userId,
          ],
        );
        const customsDeclarationId = inserted.rows[0].id;
        await this.appendHistory(client, actor, {
          entityType: 'CUSTOMS_DECLARATION',
          entityId: customsDeclarationId,
          requestId: input.requestId,
          fromStatus: null,
          toStatus: 'SUBMITTED',
          action: 'RECORD',
          details: { declarationNo: input.declarationNo },
        });
        await this.outbox.record(client, {
          aggregateSchema: 'import',
          aggregateTable: 'customs_declarations',
          aggregateId: customsDeclarationId,
          eventType: 'import.customs.recorded',
          payload: { customsDeclarationId, requestId: input.requestId },
        });
        await this.completeIdempotent(
          client,
          operation,
          input.idempotencyKey,
          customsDeclarationId,
        );
        return {
          customsDeclarationId,
          status: 'SUBMITTED',
          replayed: false,
        };
      },
    );
  }

  recordArrival(
    actor: AuthenticatedActor,
    input: CreateArrivalInput,
  ): Promise<{ arrivalId: string; status: string; replayed: boolean }> {
    return this.runner.run(
      actor,
      'import.update',
      { schema: 'import', table: 'requests', id: input.requestId },
      async (client) => {
        const operation = 'import.arrival.record';
        const replay = await this.beginIdempotent(
          client,
          operation,
          input.idempotencyKey,
          {
            requestId: input.requestId,
            arrivalNo: input.arrivalNo,
            arrivalDate: input.arrivalDate,
          },
        );
        if (replay) {
          const existing = await client.query<{ status: string }>(
            'SELECT status FROM import.arrivals WHERE id = $1',
            [replay],
          );
          return {
            arrivalId: replay,
            status: existing.rows[0]?.status ?? 'UNKNOWN',
            replayed: true,
          };
        }
        const request = await this.lockRequest(client, input.requestId);
        this.requireStatus(
          request,
          ['APPROVED', 'PERMIT_ISSUED'],
          'IMPORT_REQUEST_NOT_ARRIVABLE',
        );
        const inserted = await client.query<{ id: string }>(
          `INSERT INTO import.arrivals(
             request_id, arrival_no, arrival_date, port_of_entry,
             carrier_name, vehicle_reference, seal_no, status,
             arrived_by, notes)
           VALUES ($1,$2,$3::date,$4,$5,$6,$7,'ARRIVED',$8,$9)
           RETURNING id`,
          [
            input.requestId,
            input.arrivalNo,
            input.arrivalDate,
            input.portOfEntry ?? null,
            input.carrierName ?? null,
            input.vehicleReference ?? null,
            input.sealNo ?? null,
            actor.userId,
            input.notes ?? null,
          ],
        );
        const arrivalId = inserted.rows[0].id;
        await client.query(
          "UPDATE import.requests SET status = 'ARRIVED' WHERE id = $1",
          [input.requestId],
        );
        await this.appendHistory(client, actor, {
          entityType: 'REQUEST',
          entityId: input.requestId,
          requestId: input.requestId,
          fromStatus: request.status,
          toStatus: 'ARRIVED',
          action: 'RECORD_ARRIVAL',
          details: { arrivalId, arrivalNo: input.arrivalNo },
        });
        await this.appendHistory(client, actor, {
          entityType: 'ARRIVAL',
          entityId: arrivalId,
          requestId: input.requestId,
          fromStatus: null,
          toStatus: 'ARRIVED',
          action: 'ARRIVE',
        });
        await this.outbox.record(client, {
          aggregateSchema: 'import',
          aggregateTable: 'arrivals',
          aggregateId: arrivalId,
          eventType: 'import.arrival.recorded',
          payload: { arrivalId, requestId: input.requestId },
        });
        await this.completeIdempotent(
          client,
          operation,
          input.idempotencyKey,
          arrivalId,
        );
        return { arrivalId, status: 'ARRIVED', replayed: false };
      },
    );
  }

  recordConsignmentInspection(
    actor: AuthenticatedActor,
    input: CreateConsignmentInspectionInput,
  ): Promise<{
    consignmentInspectionId: string;
    outcome: string;
    replayed: boolean;
  }> {
    return this.runner.run(
      actor,
      'import.review',
      { schema: 'import', table: 'requests', id: input.requestId },
      async (client) => {
        const operation = 'import.inspection.record';
        const replay = await this.beginIdempotent(
          client,
          operation,
          input.idempotencyKey,
          {
            requestId: input.requestId,
            outcome: input.outcome,
            inspectionId: input.inspectionId ?? null,
          },
        );
        if (replay) {
          const existing = await client.query<{ outcome: string }>(
            'SELECT outcome FROM import.consignment_inspections WHERE id = $1',
            [replay],
          );
          return {
            consignmentInspectionId: replay,
            outcome: existing.rows[0]?.outcome ?? 'UNKNOWN',
            replayed: true,
          };
        }
        const request = await this.lockRequest(client, input.requestId);
        this.requireStatus(request, ['ARRIVED'], 'IMPORT_REQUEST_NOT_INSPECTABLE');
        if (input.inspectionId) {
          const linked = await client.query(
            'SELECT 1 FROM inspection.inspections WHERE id = $1',
            [input.inspectionId],
          );
          if (linked.rows.length === 0) {
            throw new NotFoundException({ code: 'INSPECTION_NOT_FOUND' });
          }
        }
        const inserted = await client.query<{ id: string }>(
          `INSERT INTO import.consignment_inspections(
             request_id, inspection_id, inspection_type, outcome,
             findings, inspected_by)
           VALUES ($1,$2,$3,$4,$5,$6)
           RETURNING id`,
          [
            input.requestId,
            input.inspectionId ?? null,
            input.inspectionType ?? 'CONSIGNMENT',
            input.outcome,
            input.findings ?? null,
            actor.userId,
          ],
        );
        const consignmentInspectionId = inserted.rows[0].id;
        await client.query(
          "UPDATE import.requests SET status = 'INSPECTED' WHERE id = $1",
          [input.requestId],
        );
        await this.appendHistory(client, actor, {
          entityType: 'REQUEST',
          entityId: input.requestId,
          requestId: input.requestId,
          fromStatus: request.status,
          toStatus: 'INSPECTED',
          action: 'RECORD_INSPECTION',
          details: { consignmentInspectionId, outcome: input.outcome },
        });
        await this.appendHistory(client, actor, {
          entityType: 'CONSIGNMENT_INSPECTION',
          entityId: consignmentInspectionId,
          requestId: input.requestId,
          fromStatus: null,
          toStatus: input.outcome,
          action: 'INSPECT',
          reason: input.findings,
        });
        await this.outbox.record(client, {
          aggregateSchema: 'import',
          aggregateTable: 'consignment_inspections',
          aggregateId: consignmentInspectionId,
          eventType: 'import.inspection.recorded',
          payload: {
            consignmentInspectionId,
            requestId: input.requestId,
            outcome: input.outcome,
          },
        });
        await this.completeIdempotent(
          client,
          operation,
          input.idempotencyKey,
          consignmentInspectionId,
        );
        return {
          consignmentInspectionId,
          outcome: input.outcome,
          replayed: false,
        };
      },
    );
  }

  recordQuantityReconciliation(
    actor: AuthenticatedActor,
    input: CreateQuantityReconciliationInput,
  ): Promise<{
    reconciliationId: string;
    differenceQuantity: string;
    status: string;
    replayed: boolean;
  }> {
    return this.runner.run(
      actor,
      'import.review',
      { schema: 'import', table: 'requests', id: input.requestId },
      async (client) => {
        const operation = 'import.reconciliation.record';
        const replay = await this.beginIdempotent(
          client,
          operation,
          input.idempotencyKey,
          {
            requestId: input.requestId,
            declaredQuantity: input.declaredQuantity,
            arrivedQuantity: input.arrivedQuantity,
            releasedQuantity: input.releasedQuantity ?? 0,
          },
        );
        if (replay) {
          const existing = await client.query<{
            difference_quantity: string;
            status: string;
          }>(
            `SELECT difference_quantity::text AS difference_quantity, status
               FROM import.quantity_reconciliations WHERE id = $1`,
            [replay],
          );
          return {
            reconciliationId: replay,
            differenceQuantity: existing.rows[0]?.difference_quantity ?? '0',
            status: existing.rows[0]?.status ?? 'UNKNOWN',
            replayed: true,
          };
        }
        const request = await this.lockRequest(client, input.requestId);
        this.requireStatus(
          request,
          ['ARRIVED', 'INSPECTED'],
          'IMPORT_REQUEST_NOT_RECONCILABLE',
        );
        const inserted = await client.query<{
          id: string;
          difference_quantity: string;
          status: string;
        }>(
          `INSERT INTO import.quantity_reconciliations(
             request_id, declared_quantity, arrived_quantity,
             released_quantity, unit_code, status, reconciled_at,
             reconciled_by, notes)
           VALUES ($1,$2,$3,$4,$5,
                   CASE WHEN $2::numeric = $3::numeric THEN 'BALANCED' ELSE 'DISCREPANCY' END,
                   clock_timestamp(),$6,$7)
           RETURNING id, difference_quantity::text AS difference_quantity, status`,
          [
            input.requestId,
            input.declaredQuantity,
            input.arrivedQuantity,
            input.releasedQuantity ?? 0,
            input.unitCode ?? null,
            actor.userId,
            input.notes ?? null,
          ],
        );
        const row = inserted.rows[0];
        await this.appendHistory(client, actor, {
          entityType: 'QUANTITY_RECONCILIATION',
          entityId: row.id,
          requestId: input.requestId,
          fromStatus: null,
          toStatus: row.status,
          action: 'RECONCILE',
          details: {
            declaredQuantity: input.declaredQuantity,
            arrivedQuantity: input.arrivedQuantity,
            differenceQuantity: row.difference_quantity,
          },
        });
        await this.outbox.record(client, {
          aggregateSchema: 'import',
          aggregateTable: 'quantity_reconciliations',
          aggregateId: row.id,
          eventType: 'import.reconciliation.recorded',
          payload: {
            reconciliationId: row.id,
            requestId: input.requestId,
            status: row.status,
            differenceQuantity: row.difference_quantity,
          },
        });
        await this.completeIdempotent(
          client,
          operation,
          input.idempotencyKey,
          row.id,
        );
        return {
          reconciliationId: row.id,
          differenceQuantity: row.difference_quantity,
          status: row.status,
          replayed: false,
        };
      },
    );
  }

  recordRegulatoryRelease(
    actor: AuthenticatedActor,
    input: CreateRegulatoryReleaseInput,
  ): Promise<{ regulatoryReleaseId: string; status: string; replayed: boolean }> {
    return this.runner.run(
      actor,
      'import.approve',
      { schema: 'import', table: 'requests', id: input.requestId },
      async (client) => {
        const operation = 'import.release.record';
        const replay = await this.beginIdempotent(
          client,
          operation,
          input.idempotencyKey,
          {
            requestId: input.requestId,
            decision: input.decision,
            validUntil: input.validUntil ?? null,
          },
        );
        if (replay) {
          const existing = await client.query<{ status: string }>(
            'SELECT status FROM import.regulatory_releases WHERE id = $1',
            [replay],
          );
          return {
            regulatoryReleaseId: replay,
            status: existing.rows[0]?.status ?? 'UNKNOWN',
            replayed: true,
          };
        }
        const request = await this.lockRequest(client, input.requestId);
        this.requireStatus(
          request,
          ['INSPECTED'],
          'IMPORT_REQUEST_NOT_RELEASABLE',
        );
        const inspection = await client.query<{ outcome: string }>(
          `SELECT outcome FROM import.consignment_inspections
            WHERE request_id = $1
            ORDER BY inspected_at DESC
            LIMIT 1`,
          [input.requestId],
        );
        if (
          input.decision !== 'REJECTED' &&
          inspection.rows[0]?.outcome === 'FAILED'
        ) {
          throw new ConflictException({ code: 'RELEASE_NOT_AUTHORIZED' });
        }
        const active = await client.query(
          "SELECT 1 FROM import.regulatory_releases WHERE request_id = $1 AND status = 'ACTIVE'",
          [input.requestId],
        );
        if (active.rows.length > 0) {
          throw new ConflictException({ code: 'ACTIVE_RELEASE_EXISTS' });
        }
        const releaseNo = reference('REL');
        const releaseStatus = input.decision === 'REJECTED' ? 'REJECTED' : 'ACTIVE';
        const inserted = await client.query<{ id: string }>(
          `INSERT INTO import.regulatory_releases(
             request_id, release_no, direction, decision, conditions,
             status, released_by, valid_until)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8::date)
           RETURNING id`,
          [
            input.requestId,
            releaseNo,
            request.direction,
            input.decision,
            input.conditions ?? null,
            releaseStatus,
            actor.userId,
            input.validUntil ?? null,
          ],
        );
        const regulatoryReleaseId = inserted.rows[0].id;
        const requestStatus = input.decision === 'REJECTED' ? 'REJECTED' : 'RELEASED';
        await client.query(
          'UPDATE import.requests SET status = $2 WHERE id = $1',
          [input.requestId, requestStatus],
        );
        await this.appendHistory(client, actor, {
          entityType: 'REQUEST',
          entityId: input.requestId,
          requestId: input.requestId,
          fromStatus: request.status,
          toStatus: requestStatus,
          action: 'RELEASE_DECISION',
          reason: input.conditions,
          details: { regulatoryReleaseId, decision: input.decision },
        });
        await this.appendHistory(client, actor, {
          entityType: 'REGULATORY_RELEASE',
          entityId: regulatoryReleaseId,
          requestId: input.requestId,
          fromStatus: null,
          toStatus: releaseStatus,
          action: 'RELEASE',
          reason: input.conditions,
          details: { decision: input.decision, releaseNo },
        });
        await this.outbox.record(client, {
          aggregateSchema: 'import',
          aggregateTable: 'regulatory_releases',
          aggregateId: regulatoryReleaseId,
          eventType: 'import.release.recorded',
          payload: {
            regulatoryReleaseId,
            requestId: input.requestId,
            decision: input.decision,
            status: releaseStatus,
          },
        });
        await this.completeIdempotent(
          client,
          operation,
          input.idempotencyKey,
          regulatoryReleaseId,
        );
        return {
          regulatoryReleaseId,
          status: releaseStatus,
          replayed: false,
        };
      },
    );
  }
}
