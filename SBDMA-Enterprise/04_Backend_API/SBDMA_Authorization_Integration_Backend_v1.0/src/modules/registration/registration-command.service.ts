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

interface ApplicationRow {
  id: string;
  application_no: string;
  application_type: string;
  status: string;
}

interface CertificateRow {
  id: string;
  certificate_no: string;
  application_id: string;
  status: string;
}

export interface CreateRegistrationApplicationInput {
  applicationType?: 'NEW' | 'RENEWAL' | 'VARIATION';
  priority?: string;
  productId: string;
  manufacturerId?: string;
  importerId?: string;
  mahName?: string;
  applicantName?: string;
  previousApplicationId?: string;
  requestedValidityYears?: number;
  justification?: string;
  idempotencyKey: string;
}

export interface UpdateRegistrationApplicationInput {
  applicationId: string;
  priority?: string;
  mahName?: string;
  applicantName?: string;
  requestedValidityYears?: number;
  justification?: string;
  idempotencyKey: string;
}

export interface ReviewRegistrationApplicationInput {
  applicationId: string;
  notes: string;
  decision?: 'FORWARD' | 'RETURN';
  idempotencyKey: string;
}

export interface RegistrationDecisionInput {
  applicationId: string;
  reason: string;
  conditions?: string;
  validUntil?: string;
  idempotencyKey: string;
}

export interface SimpleRegistrationDecisionInput {
  applicationId: string;
  reason: string;
  idempotencyKey: string;
}

export interface IssueCertificateInput {
  applicationId: string;
  validFrom: string;
  validTo: string;
  conditions?: string;
  idempotencyKey: string;
}

export interface RevokeCertificateInput {
  certificateId: string;
  reason: string;
  idempotencyKey: string;
}

export interface AddApplicationDocumentInput {
  applicationId: string;
  documentId?: string;
  certificateId?: string;
  documentTypeCode?: string;
  documentNo?: string;
  title?: string;
  issuer?: string;
  issueDate?: string;
  expiryDate?: string;
  idempotencyKey: string;
}

export interface VerifyApplicationDocumentInput {
  applicationDocumentId: string;
  decision: 'VERIFIED' | 'REJECTED';
  notes?: string;
  idempotencyKey: string;
}

export interface CreateTechnicalReviewInput {
  applicationId: string;
  outcome: 'RECOMMENDED' | 'NOT_RECOMMENDED' | 'CONDITIONAL';
  findings?: string;
  idempotencyKey: string;
}

function reference(prefix: string): string {
  return `${prefix}-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${randomBytes(4)
    .toString('hex')
    .toUpperCase()}`;
}

@Injectable()
export class RegistrationCommandService {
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
      applicationId: string;
      fromStatus: string | null;
      toStatus: string;
      action: string;
      reason?: string;
      details?: Record<string, unknown>;
    },
  ): Promise<void> {
    await client.query(
      `INSERT INTO registration.status_history(
         entity_type, entity_id, registration_application_id, from_status,
         to_status, action, reason, actor_user_id, http_request_id, details)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb)`,
      [
        input.entityType,
        input.entityId,
        input.applicationId,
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

  private async lockApplication(
    client: PoolClient,
    applicationId: string,
  ): Promise<ApplicationRow> {
    const result = await client.query<ApplicationRow>(
      `SELECT id, application_no, application_type, status
         FROM registration.applications
        WHERE id = $1 AND deleted_at IS NULL
        FOR UPDATE`,
      [applicationId],
    );
    const application = result.rows[0];
    if (!application) {
      throw new NotFoundException({ code: 'REGISTRATION_APPLICATION_NOT_FOUND' });
    }
    return application;
  }

  private requireStatus(
    application: ApplicationRow,
    allowed: string[],
    code: string,
  ): void {
    if (!allowed.includes(application.status)) {
      throw new ConflictException({ code });
    }
  }

  private async applicationStatus(
    client: PoolClient,
    applicationId: string,
  ): Promise<string> {
    const result = await client.query<{ status: string }>(
      'SELECT status FROM registration.applications WHERE id = $1',
      [applicationId],
    );
    if (!result.rows[0]) {
      throw new NotFoundException({ code: 'REGISTRATION_APPLICATION_NOT_FOUND' });
    }
    return result.rows[0].status;
  }

  createApplication(
    actor: AuthenticatedActor,
    input: CreateRegistrationApplicationInput,
  ): Promise<{
    applicationId: string;
    applicationNo: string;
    status: string;
    replayed: boolean;
  }> {
    return this.runner.run(actor, 'registration.create', {}, async (client) => {
      const operation = 'registration.application.create';
      const applicationType = input.applicationType ?? 'NEW';
      const payload = {
        applicationType,
        priority: input.priority ?? 'NORMAL',
        productId: input.productId,
        manufacturerId: input.manufacturerId ?? null,
        importerId: input.importerId ?? null,
        mahName: input.mahName ?? null,
        applicantName: input.applicantName ?? null,
        previousApplicationId: input.previousApplicationId ?? null,
        requestedValidityYears: input.requestedValidityYears ?? null,
        justification: input.justification ?? null,
      };
      const replay = await this.beginIdempotent(
        client,
        operation,
        input.idempotencyKey,
        payload,
      );
      if (replay) {
        const existing = await client.query<{ application_no: string; status: string }>(
          'SELECT application_no, status FROM registration.applications WHERE id = $1',
          [replay],
        );
        return {
          applicationId: replay,
          applicationNo: existing.rows[0]?.application_no ?? '',
          status: existing.rows[0]?.status ?? 'UNKNOWN',
          replayed: true,
        };
      }

      const product = await client.query(
        'SELECT 1 FROM mdm.products WHERE id = $1',
        [input.productId],
      );
      if (product.rows.length === 0) {
        throw new NotFoundException({ code: 'PRODUCT_NOT_FOUND' });
      }
      if (input.manufacturerId) {
        const manufacturer = await client.query(
          'SELECT 1 FROM mdm.manufacturers WHERE id = $1',
          [input.manufacturerId],
        );
        if (manufacturer.rows.length === 0) {
          throw new NotFoundException({ code: 'MANUFACTURER_NOT_FOUND' });
        }
      }
      if (input.importerId) {
        const importer = await client.query(
          'SELECT 1 FROM mdm.importers WHERE id = $1',
          [input.importerId],
        );
        if (importer.rows.length === 0) {
          throw new NotFoundException({ code: 'IMPORTER_NOT_FOUND' });
        }
      }
      if (applicationType !== 'NEW' && !input.previousApplicationId) {
        throw new BadRequestException({ code: 'PREVIOUS_APPLICATION_REQUIRED' });
      }
      if (input.previousApplicationId) {
        const previous = await client.query(
          `SELECT 1 FROM registration.applications
            WHERE id = $1 AND deleted_at IS NULL`,
          [input.previousApplicationId],
        );
        if (previous.rows.length === 0) {
          throw new NotFoundException({ code: 'PREVIOUS_APPLICATION_NOT_FOUND' });
        }
      }

      const applicationNo = reference('REG');
      const inserted = await client.query<{ id: string }>(
        `INSERT INTO registration.applications(
           application_no, application_type, priority, product_id,
           manufacturer_id, importer_id, mah_name, applicant_name,
           previous_application_id, requested_validity_years,
           justification, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
         RETURNING id`,
        [
          applicationNo,
          applicationType,
          input.priority ?? 'NORMAL',
          input.productId,
          input.manufacturerId ?? null,
          input.importerId ?? null,
          input.mahName ?? null,
          input.applicantName ?? null,
          input.previousApplicationId ?? null,
          input.requestedValidityYears ?? null,
          input.justification ?? null,
          actor.userId,
        ],
      );
      const applicationId = inserted.rows[0].id;

      // The runner records authorization history only when the target already
      // has an id. A newly created application must record its creator
      // explicitly so the create/review and create/approve SoD rules can block.
      await client.query(
        `INSERT INTO security.authorization_action_history(
           actor_user_id, permission_code, entity_schema, entity_table,
           entity_id, request_id, details)
         VALUES ($1,'registration.create','registration','applications',$2::uuid,$3,'{}'::jsonb)`,
        [actor.userId, applicationId, actor.requestId],
      );
      await this.appendHistory(client, actor, {
        entityType: 'APPLICATION',
        entityId: applicationId,
        applicationId,
        fromStatus: null,
        toStatus: 'DRAFT',
        action: 'CREATE',
        details: { applicationType, applicationNo },
      });
      await this.outbox.record(client, {
        aggregateSchema: 'registration',
        aggregateTable: 'applications',
        aggregateId: applicationId,
        eventType: 'registration.application.created',
        payload: { applicationId, applicationNo, applicationType },
      });
      await this.completeIdempotent(
        client,
        operation,
        input.idempotencyKey,
        applicationId,
      );
      return { applicationId, applicationNo, status: 'DRAFT', replayed: false };
    });
  }

  updateApplication(
    actor: AuthenticatedActor,
    input: UpdateRegistrationApplicationInput,
  ): Promise<{ applicationId: string; status: string; replayed: boolean }> {
    return this.runner.run(
      actor,
      'registration.update',
      { schema: 'registration', table: 'applications', id: input.applicationId },
      async (client) => {
        const operation = 'registration.application.update';
        const replay = await this.beginIdempotent(
          client,
          operation,
          input.idempotencyKey,
          {
            applicationId: input.applicationId,
            priority: input.priority ?? null,
            mahName: input.mahName ?? null,
            applicantName: input.applicantName ?? null,
            requestedValidityYears: input.requestedValidityYears ?? null,
            justification: input.justification ?? null,
          },
        );
        if (replay) {
          return {
            applicationId: replay,
            status: await this.applicationStatus(client, replay),
            replayed: true,
          };
        }
        const application = await this.lockApplication(client, input.applicationId);
        this.requireStatus(application, ['DRAFT'], 'REGISTRATION_APPLICATION_NOT_EDITABLE');
        await client.query(
          `UPDATE registration.applications
              SET priority = COALESCE($2, priority),
                  mah_name = COALESCE($3, mah_name),
                  applicant_name = COALESCE($4, applicant_name),
                  requested_validity_years = COALESCE($5, requested_validity_years),
                  justification = COALESCE($6, justification)
            WHERE id = $1`,
          [
            input.applicationId,
            input.priority ?? null,
            input.mahName ?? null,
            input.applicantName ?? null,
            input.requestedValidityYears ?? null,
            input.justification ?? null,
          ],
        );
        await this.appendHistory(client, actor, {
          entityType: 'APPLICATION',
          entityId: input.applicationId,
          applicationId: input.applicationId,
          fromStatus: application.status,
          toStatus: application.status,
          action: 'UPDATE',
        });
        await this.completeIdempotent(
          client,
          operation,
          input.idempotencyKey,
          input.applicationId,
        );
        return {
          applicationId: input.applicationId,
          status: application.status,
          replayed: false,
        };
      },
    );
  }

  submitApplication(
    actor: AuthenticatedActor,
    input: SimpleRegistrationDecisionInput,
  ): Promise<{ applicationId: string; status: string; replayed: boolean }> {
    return this.transition(actor, input, {
      permission: 'registration.submit',
      operation: 'registration.application.submit',
      allowed: ['DRAFT'],
      errorCode: 'REGISTRATION_APPLICATION_NOT_SUBMITTABLE',
      nextStatus: 'SUBMITTED',
      action: 'SUBMIT',
      updateSql: `UPDATE registration.applications
                    SET status = 'SUBMITTED',
                        submitted_at = clock_timestamp(),
                        submitted_by = $2
                  WHERE id = $1`,
    });
  }

  reviewApplication(
    actor: AuthenticatedActor,
    input: ReviewRegistrationApplicationInput,
  ): Promise<{ applicationId: string; status: string; replayed: boolean }> {
    return this.runner.run(
      actor,
      'registration.review',
      { schema: 'registration', table: 'applications', id: input.applicationId },
      async (client) => {
        const operation = 'registration.application.review';
        const replay = await this.beginIdempotent(
          client,
          operation,
          input.idempotencyKey,
          {
            applicationId: input.applicationId,
            notes: input.notes,
            decision: input.decision ?? 'FORWARD',
          },
        );
        if (replay) {
          return {
            applicationId: replay,
            status: await this.applicationStatus(client, replay),
            replayed: true,
          };
        }
        const application = await this.lockApplication(client, input.applicationId);
        this.requireStatus(
          application,
          ['SUBMITTED'],
          'REGISTRATION_APPLICATION_NOT_REVIEWABLE',
        );
        const returned = input.decision === 'RETURN';
        const nextStatus = returned ? 'DRAFT' : 'UNDER_REVIEW';
        await client.query(
          `UPDATE registration.applications
              SET status = $2,
                  reviewed_at = clock_timestamp(),
                  reviewed_by = $3,
                  review_notes = $4
            WHERE id = $1`,
          [input.applicationId, nextStatus, actor.userId, input.notes],
        );
        await this.appendHistory(client, actor, {
          entityType: 'APPLICATION',
          entityId: input.applicationId,
          applicationId: input.applicationId,
          fromStatus: application.status,
          toStatus: nextStatus,
          action: returned ? 'RETURN' : 'REVIEW',
          reason: input.notes,
        });
        await this.outbox.record(client, {
          aggregateSchema: 'registration',
          aggregateTable: 'applications',
          aggregateId: input.applicationId,
          eventType: returned
            ? 'registration.application.returned'
            : 'registration.application.reviewed',
          payload: { applicationId: input.applicationId, status: nextStatus },
        });
        await this.completeIdempotent(
          client,
          operation,
          input.idempotencyKey,
          input.applicationId,
        );
        return { applicationId: input.applicationId, status: nextStatus, replayed: false };
      },
    );
  }

  approveApplication(
    actor: AuthenticatedActor,
    input: RegistrationDecisionInput,
  ): Promise<{
    applicationId: string;
    status: string;
    decisionId: string;
    replayed: boolean;
  }> {
    return this.decide(actor, input, {
      operation: 'registration.application.approve',
      allowed: ['UNDER_REVIEW'],
      errorCode: 'REGISTRATION_APPLICATION_NOT_APPROVABLE',
      decision: 'APPROVED',
      decisionStatus: 'ACTIVE',
      nextStatus: 'APPROVED',
      action: 'APPROVE',
    });
  }

  rejectApplication(
    actor: AuthenticatedActor,
    input: RegistrationDecisionInput,
  ): Promise<{
    applicationId: string;
    status: string;
    decisionId: string;
    replayed: boolean;
  }> {
    return this.decide(actor, input, {
      operation: 'registration.application.reject',
      allowed: ['SUBMITTED', 'UNDER_REVIEW'],
      errorCode: 'REGISTRATION_APPLICATION_NOT_REJECTABLE',
      decision: 'REJECTED',
      decisionStatus: 'REJECTED',
      nextStatus: 'REJECTED',
      action: 'REJECT',
    });
  }

  private decide(
    actor: AuthenticatedActor,
    input: RegistrationDecisionInput,
    config: {
      operation: string;
      allowed: string[];
      errorCode: string;
      decision: 'APPROVED' | 'REJECTED';
      decisionStatus: 'ACTIVE' | 'REJECTED';
      nextStatus: string;
      action: string;
    },
  ): Promise<{
    applicationId: string;
    status: string;
    decisionId: string;
    replayed: boolean;
  }> {
    return this.runner.run(
      actor,
      'registration.approve',
      { schema: 'registration', table: 'applications', id: input.applicationId },
      async (client) => {
        const replay = await this.beginIdempotent(
          client,
          config.operation,
          input.idempotencyKey,
          {
            applicationId: input.applicationId,
            reason: input.reason,
            conditions: input.conditions ?? null,
            validUntil: input.validUntil ?? null,
          },
        );
        if (replay) {
          const existing = await client.query<{ id: string }>(
            `SELECT id FROM registration.decisions
              WHERE application_id = $1 AND decision = $2
              ORDER BY decided_at DESC LIMIT 1`,
            [replay, config.decision],
          );
          return {
            applicationId: replay,
            status: await this.applicationStatus(client, replay),
            decisionId: existing.rows[0]?.id ?? '',
            replayed: true,
          };
        }
        const application = await this.lockApplication(client, input.applicationId);
        this.requireStatus(application, config.allowed, config.errorCode);

        const decisionNo = reference('DEC');
        const inserted = await client.query<{ id: string }>(
          `INSERT INTO registration.decisions(
             application_id, decision_no, decision, conditions, status,
             valid_until, decided_by, reason)
           VALUES ($1,$2,$3,$4,$5,$6::date,$7,$8)
           RETURNING id`,
          [
            input.applicationId,
            decisionNo,
            config.decision,
            input.conditions ?? null,
            config.decisionStatus,
            input.validUntil ?? null,
            actor.userId,
            input.reason,
          ],
        );
        const decisionId = inserted.rows[0].id;

        if (config.decision === 'APPROVED') {
          await client.query(
            `UPDATE registration.applications
                SET status = 'APPROVED',
                    approved_at = clock_timestamp(),
                    approved_by = $2,
                    approval_reason = $3
              WHERE id = $1`,
            [input.applicationId, actor.userId, input.reason],
          );
        } else {
          await client.query(
            `UPDATE registration.applications
                SET status = 'REJECTED',
                    rejected_at = clock_timestamp(),
                    rejected_by = $2,
                    rejection_reason = $3
              WHERE id = $1`,
            [input.applicationId, actor.userId, input.reason],
          );
        }

        await this.appendHistory(client, actor, {
          entityType: 'APPLICATION',
          entityId: input.applicationId,
          applicationId: input.applicationId,
          fromStatus: application.status,
          toStatus: config.nextStatus,
          action: config.action,
          reason: input.reason,
          details: { decisionId, decisionNo, decision: config.decision },
        });
        await this.appendHistory(client, actor, {
          entityType: 'DECISION',
          entityId: decisionId,
          applicationId: input.applicationId,
          fromStatus: null,
          toStatus: config.decisionStatus,
          action: 'DECIDE',
          reason: input.reason,
          details: { decisionNo, decision: config.decision },
        });
        await this.outbox.record(client, {
          aggregateSchema: 'registration',
          aggregateTable: 'applications',
          aggregateId: input.applicationId,
          eventType: `registration.application.${config.action.toLowerCase()}`,
          payload: {
            applicationId: input.applicationId,
            status: config.nextStatus,
            decisionId,
            decisionNo,
          },
        });
        await this.completeIdempotent(
          client,
          config.operation,
          input.idempotencyKey,
          input.applicationId,
        );
        return {
          applicationId: input.applicationId,
          status: config.nextStatus,
          decisionId,
          replayed: false,
        };
      },
    );
  }

  cancelApplication(
    actor: AuthenticatedActor,
    input: SimpleRegistrationDecisionInput,
  ): Promise<{ applicationId: string; status: string; replayed: boolean }> {
    return this.transition(actor, input, {
      permission: 'registration.update',
      operation: 'registration.application.cancel',
      allowed: ['DRAFT', 'SUBMITTED'],
      errorCode: 'REGISTRATION_APPLICATION_NOT_CANCELLABLE',
      nextStatus: 'CANCELLED',
      action: 'CANCEL',
      reason: input.reason,
      updateSql: `UPDATE registration.applications
                    SET status = 'CANCELLED',
                        cancelled_at = clock_timestamp(),
                        cancelled_by = $2,
                        cancel_reason = $3
                  WHERE id = $1`,
    });
  }

  closeApplication(
    actor: AuthenticatedActor,
    input: SimpleRegistrationDecisionInput,
  ): Promise<{ applicationId: string; status: string; replayed: boolean }> {
    return this.transition(actor, input, {
      permission: 'registration.approve',
      operation: 'registration.application.close',
      allowed: ['REGISTERED'],
      errorCode: 'REGISTRATION_APPLICATION_NOT_CLOSABLE',
      nextStatus: 'CLOSED',
      action: 'CLOSE',
      reason: input.reason,
      updateSql: `UPDATE registration.applications
                    SET status = 'CLOSED',
                        closed_at = clock_timestamp(),
                        closed_by = $2
                  WHERE id = $1
                    AND $3::text IS NOT NULL`,
    });
  }

  deleteApplication(
    actor: AuthenticatedActor,
    input: SimpleRegistrationDecisionInput,
  ): Promise<{ applicationId: string; status: string; replayed: boolean }> {
    return this.runner.run(
      actor,
      'registration.delete',
      { schema: 'registration', table: 'applications', id: input.applicationId },
      async (client) => {
        const operation = 'registration.application.delete';
        const replay = await this.beginIdempotent(
          client,
          operation,
          input.idempotencyKey,
          { applicationId: input.applicationId },
        );
        if (replay) {
          return {
            applicationId: replay,
            status: await this.applicationStatus(client, replay),
            replayed: true,
          };
        }
        const application = await this.lockApplication(client, input.applicationId);
        this.requireStatus(
          application,
          ['DRAFT', 'CANCELLED'],
          'REGISTRATION_APPLICATION_NOT_DELETABLE',
        );
        await client.query(
          `UPDATE registration.applications
              SET deleted_at = clock_timestamp(), deleted_by = $2
            WHERE id = $1`,
          [input.applicationId, actor.userId],
        );
        await this.appendHistory(client, actor, {
          entityType: 'APPLICATION',
          entityId: input.applicationId,
          applicationId: input.applicationId,
          fromStatus: application.status,
          toStatus: application.status,
          action: 'DELETE',
          reason: input.reason,
        });
        await this.outbox.record(client, {
          aggregateSchema: 'registration',
          aggregateTable: 'applications',
          aggregateId: input.applicationId,
          eventType: 'registration.application.deleted',
          payload: { applicationId: input.applicationId, status: application.status },
        });
        await this.completeIdempotent(
          client,
          operation,
          input.idempotencyKey,
          input.applicationId,
        );
        return {
          applicationId: input.applicationId,
          status: application.status,
          replayed: false,
        };
      },
    );
  }

  private transition(
    actor: AuthenticatedActor,
    input: SimpleRegistrationDecisionInput,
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
  ): Promise<{ applicationId: string; status: string; replayed: boolean }> {
    return this.runner.run(
      actor,
      config.permission,
      { schema: 'registration', table: 'applications', id: input.applicationId },
      async (client) => {
        const replay = await this.beginIdempotent(
          client,
          config.operation,
          input.idempotencyKey,
          { applicationId: input.applicationId, reason: input.reason ?? null },
        );
        if (replay) {
          return {
            applicationId: replay,
            status: await this.applicationStatus(client, replay),
            replayed: true,
          };
        }
        const application = await this.lockApplication(client, input.applicationId);
        this.requireStatus(application, config.allowed, config.errorCode);
        const values: unknown[] = [input.applicationId, actor.userId];
        if (config.reason !== undefined) values.push(config.reason);
        await client.query(config.updateSql, values);
        await this.appendHistory(client, actor, {
          entityType: 'APPLICATION',
          entityId: input.applicationId,
          applicationId: input.applicationId,
          fromStatus: application.status,
          toStatus: config.nextStatus,
          action: config.action,
          reason: config.reason ?? input.reason,
        });
        await this.outbox.record(client, {
          aggregateSchema: 'registration',
          aggregateTable: 'applications',
          aggregateId: input.applicationId,
          eventType: `registration.application.${config.action.toLowerCase()}`,
          payload: {
            applicationId: input.applicationId,
            status: config.nextStatus,
            fromStatus: application.status,
          },
        });
        await this.completeIdempotent(
          client,
          config.operation,
          input.idempotencyKey,
          input.applicationId,
        );
        return {
          applicationId: input.applicationId,
          status: config.nextStatus,
          replayed: false,
        };
      },
    );
  }

  issueCertificate(
    actor: AuthenticatedActor,
    input: IssueCertificateInput,
  ): Promise<{
    certificateId: string;
    certificateNo: string;
    status: string;
    replayed: boolean;
  }> {
    return this.runner.run(
      actor,
      'registration.approve',
      { schema: 'registration', table: 'applications', id: input.applicationId },
      async (client) => {
        const operation = 'registration.certificate.issue';
        const replay = await this.beginIdempotent(
          client,
          operation,
          input.idempotencyKey,
          {
            applicationId: input.applicationId,
            validFrom: input.validFrom,
            validTo: input.validTo,
          },
        );
        if (replay) {
          const existing = await client.query<{ certificate_no: string; status: string }>(
            'SELECT certificate_no, status FROM registration.certificates WHERE id = $1',
            [replay],
          );
          return {
            certificateId: replay,
            certificateNo: existing.rows[0]?.certificate_no ?? '',
            status: existing.rows[0]?.status ?? 'UNKNOWN',
            replayed: true,
          };
        }
        const application = await this.lockApplication(client, input.applicationId);
        this.requireStatus(
          application,
          ['APPROVED'],
          'REGISTRATION_APPLICATION_NOT_CERTIFIABLE',
        );
        if (input.validTo < input.validFrom) {
          throw new BadRequestException({ code: 'INVALID_CERTIFICATE_VALIDITY_WINDOW' });
        }
        const active = await client.query(
          `SELECT 1 FROM registration.certificates
            WHERE application_id = $1 AND status = 'ISSUED'`,
          [input.applicationId],
        );
        if (active.rows.length > 0) {
          throw new ConflictException({ code: 'ACTIVE_CERTIFICATE_EXISTS' });
        }
        const decision = await client.query<{ id: string }>(
          `SELECT id FROM registration.decisions
            WHERE application_id = $1 AND status = 'ACTIVE'
            ORDER BY decided_at DESC LIMIT 1`,
          [input.applicationId],
        );
        const certificateNo = reference('CRT');
        const inserted = await client.query<{ id: string }>(
          `INSERT INTO registration.certificates(
             certificate_no, application_id, decision_id, status,
             valid_from, valid_to, conditions, issued_by)
           VALUES ($1,$2,$3,'ISSUED',$4::date,$5::date,$6,$7)
           RETURNING id`,
          [
            certificateNo,
            input.applicationId,
            decision.rows[0]?.id ?? null,
            input.validFrom,
            input.validTo,
            input.conditions ?? null,
            actor.userId,
          ],
        );
        const certificateId = inserted.rows[0].id;
        await client.query(
          "UPDATE registration.applications SET status = 'REGISTERED' WHERE id = $1",
          [input.applicationId],
        );
        await this.appendHistory(client, actor, {
          entityType: 'APPLICATION',
          entityId: input.applicationId,
          applicationId: input.applicationId,
          fromStatus: application.status,
          toStatus: 'REGISTERED',
          action: 'ISSUE_CERTIFICATE',
          details: { certificateId, certificateNo },
        });
        await this.appendHistory(client, actor, {
          entityType: 'CERTIFICATE',
          entityId: certificateId,
          applicationId: input.applicationId,
          fromStatus: null,
          toStatus: 'ISSUED',
          action: 'ISSUE',
          details: {
            certificateNo,
            validFrom: input.validFrom,
            validTo: input.validTo,
          },
        });
        await this.outbox.record(client, {
          aggregateSchema: 'registration',
          aggregateTable: 'certificates',
          aggregateId: certificateId,
          eventType: 'registration.certificate.issued',
          payload: { certificateId, certificateNo, applicationId: input.applicationId },
        });
        await this.completeIdempotent(
          client,
          operation,
          input.idempotencyKey,
          certificateId,
        );
        return { certificateId, certificateNo, status: 'ISSUED', replayed: false };
      },
    );
  }

  revokeCertificate(
    actor: AuthenticatedActor,
    input: RevokeCertificateInput,
  ): Promise<{ certificateId: string; status: string; replayed: boolean }> {
    return this.runner.run(
      actor,
      'registration.approve',
      { schema: 'registration', table: 'certificates', id: input.certificateId },
      async (client) => {
        const operation = 'registration.certificate.revoke';
        const replay = await this.beginIdempotent(
          client,
          operation,
          input.idempotencyKey,
          { certificateId: input.certificateId, reason: input.reason },
        );
        if (replay) {
          const existing = await client.query<{ status: string }>(
            'SELECT status FROM registration.certificates WHERE id = $1',
            [replay],
          );
          return {
            certificateId: replay,
            status: existing.rows[0]?.status ?? 'UNKNOWN',
            replayed: true,
          };
        }
        const result = await client.query<CertificateRow>(
          `SELECT id, certificate_no, application_id, status
             FROM registration.certificates WHERE id = $1 FOR UPDATE`,
          [input.certificateId],
        );
        const certificate = result.rows[0];
        if (!certificate) {
          throw new NotFoundException({ code: 'REGISTRATION_CERTIFICATE_NOT_FOUND' });
        }
        if (certificate.status !== 'ISSUED') {
          throw new ConflictException({
            code: 'REGISTRATION_CERTIFICATE_NOT_REVOCABLE',
          });
        }
        await client.query(
          `UPDATE registration.certificates
              SET status = 'REVOKED',
                  revoked_at = clock_timestamp(),
                  revoked_by = $2,
                  revoke_reason = $3
            WHERE id = $1`,
          [input.certificateId, actor.userId, input.reason],
        );
        await this.appendHistory(client, actor, {
          entityType: 'CERTIFICATE',
          entityId: input.certificateId,
          applicationId: certificate.application_id,
          fromStatus: certificate.status,
          toStatus: 'REVOKED',
          action: 'REVOKE',
          reason: input.reason,
        });
        await this.outbox.record(client, {
          aggregateSchema: 'registration',
          aggregateTable: 'certificates',
          aggregateId: input.certificateId,
          eventType: 'registration.certificate.revoked',
          payload: {
            certificateId: input.certificateId,
            applicationId: certificate.application_id,
          },
        });
        await this.completeIdempotent(
          client,
          operation,
          input.idempotencyKey,
          input.certificateId,
        );
        return {
          certificateId: input.certificateId,
          status: 'REVOKED',
          replayed: false,
        };
      },
    );
  }

  addApplicationDocument(
    actor: AuthenticatedActor,
    input: AddApplicationDocumentInput,
  ): Promise<{
    applicationDocumentId: string;
    documentId: string;
    status: string;
    replayed: boolean;
  }> {
    return this.runner.run(actor, 'registration.create', {}, async (client) => {
      const operation = 'registration.document.add';
      const replay = await this.beginIdempotent(
        client,
        operation,
        input.idempotencyKey,
        {
          applicationId: input.applicationId,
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
             FROM registration.application_documents WHERE id = $1`,
          [replay],
        );
        return {
          applicationDocumentId: replay,
          documentId: existing.rows[0]?.document_id ?? '',
          status: existing.rows[0]?.verification_status ?? 'UNKNOWN',
          replayed: true,
        };
      }
      const application = await this.lockApplication(client, input.applicationId);
      if (['CANCELLED', 'REJECTED', 'CLOSED'].includes(application.status)) {
        throw new ConflictException({
          code: 'REGISTRATION_APPLICATION_NOT_DOCUMENTABLE',
        });
      }
      if (input.certificateId) {
        const certificate = await client.query(
          `SELECT 1 FROM registration.certificates
            WHERE id = $1 AND application_id = $2`,
          [input.certificateId, input.applicationId],
        );
        if (certificate.rows.length === 0) {
          throw new NotFoundException({ code: 'REGISTRATION_CERTIFICATE_NOT_FOUND' });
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
        `INSERT INTO registration.application_documents(
           application_id, certificate_id, document_id, document_type_code,
           document_no, issuer, issue_date, expiry_date,
           verification_status, created_by)
         SELECT $1, $2, d.id, d.document_type_code, d.document_no, d.issuer,
                d.issue_date, d.expiry_date, 'PENDING', $3
           FROM documents.documents d
          WHERE d.id = $4
         RETURNING id`,
        [
          input.applicationId,
          input.certificateId ?? null,
          actor.userId,
          documentId,
        ],
      );
      if (!inserted.rows[0]) {
        throw new NotFoundException({ code: 'DOCUMENT_NOT_FOUND' });
      }
      const applicationDocumentId = inserted.rows[0].id;
      await client.query(
        `INSERT INTO documents.document_links(
           document_id, entity_schema, entity_table, entity_id)
         SELECT $1, 'registration', 'applications', $2::uuid
          WHERE NOT EXISTS (
            SELECT 1 FROM documents.document_links
             WHERE document_id = $1 AND entity_schema = 'registration'
               AND entity_table = 'applications' AND entity_id = $2::uuid)`,
        [documentId, input.applicationId],
      );
      await this.appendHistory(client, actor, {
        entityType: 'APPLICATION_DOCUMENT',
        entityId: applicationDocumentId,
        applicationId: input.applicationId,
        fromStatus: null,
        toStatus: 'PENDING',
        action: 'CREATE',
        details: { documentId },
      });
      await this.outbox.record(client, {
        aggregateSchema: 'registration',
        aggregateTable: 'application_documents',
        aggregateId: applicationDocumentId,
        eventType: 'registration.document.added',
        payload: { applicationDocumentId, applicationId: input.applicationId, documentId },
      });
      await this.completeIdempotent(
        client,
        operation,
        input.idempotencyKey,
        applicationDocumentId,
      );
      return {
        applicationDocumentId,
        documentId,
        status: 'PENDING',
        replayed: false,
      };
    });
  }

  verifyApplicationDocument(
    actor: AuthenticatedActor,
    input: VerifyApplicationDocumentInput,
  ): Promise<{ applicationDocumentId: string; status: string; replayed: boolean }> {
    return this.runner.run(
      actor,
      'registration.review',
      {
        schema: 'registration',
        table: 'application_documents',
        id: input.applicationDocumentId,
      },
      async (client) => {
        const operation = 'registration.document.verify';
        const replay = await this.beginIdempotent(
          client,
          operation,
          input.idempotencyKey,
          {
            applicationDocumentId: input.applicationDocumentId,
            decision: input.decision,
          },
        );
        if (replay) {
          const existing = await client.query<{ verification_status: string }>(
            'SELECT verification_status FROM registration.application_documents WHERE id = $1',
            [replay],
          );
          return {
            applicationDocumentId: replay,
            status: existing.rows[0]?.verification_status ?? 'UNKNOWN',
            replayed: true,
          };
        }
        const result = await client.query<{
          id: string;
          application_id: string;
          verification_status: string;
        }>(
          `SELECT id, application_id, verification_status
             FROM registration.application_documents WHERE id = $1 FOR UPDATE`,
          [input.applicationDocumentId],
        );
        const document = result.rows[0];
        if (!document) {
          throw new NotFoundException({ code: 'REGISTRATION_DOCUMENT_NOT_FOUND' });
        }
        if (document.verification_status !== 'PENDING') {
          throw new ConflictException({
            code: 'REGISTRATION_DOCUMENT_NOT_VERIFIABLE',
          });
        }
        await client.query(
          `UPDATE registration.application_documents
              SET verification_status = $2,
                  verified_at = clock_timestamp(),
                  verified_by = $3,
                  verification_notes = $4
            WHERE id = $1`,
          [
            input.applicationDocumentId,
            input.decision,
            actor.userId,
            input.notes ?? null,
          ],
        );
        await this.appendHistory(client, actor, {
          entityType: 'APPLICATION_DOCUMENT',
          entityId: input.applicationDocumentId,
          applicationId: document.application_id,
          fromStatus: 'PENDING',
          toStatus: input.decision,
          action: 'VERIFY',
          reason: input.notes,
        });
        await this.outbox.record(client, {
          aggregateSchema: 'registration',
          aggregateTable: 'application_documents',
          aggregateId: input.applicationDocumentId,
          eventType: 'registration.document.verified',
          payload: {
            applicationDocumentId: input.applicationDocumentId,
            applicationId: document.application_id,
            status: input.decision,
          },
        });
        await this.completeIdempotent(
          client,
          operation,
          input.idempotencyKey,
          input.applicationDocumentId,
        );
        return {
          applicationDocumentId: input.applicationDocumentId,
          status: input.decision,
          replayed: false,
        };
      },
    );
  }

  recordTechnicalReview(
    actor: AuthenticatedActor,
    input: CreateTechnicalReviewInput,
  ): Promise<{
    technicalReviewId: string;
    outcome: string;
    replayed: boolean;
  }> {
    return this.runner.run(
      actor,
      'registration.review',
      { schema: 'registration', table: 'applications', id: input.applicationId },
      async (client) => {
        const operation = 'registration.technical_review.record';
        const replay = await this.beginIdempotent(
          client,
          operation,
          input.idempotencyKey,
          {
            applicationId: input.applicationId,
            outcome: input.outcome,
            findings: input.findings ?? null,
          },
        );
        if (replay) {
          const existing = await client.query<{ outcome: string }>(
            'SELECT outcome FROM registration.technical_reviews WHERE id = $1',
            [replay],
          );
          return {
            technicalReviewId: replay,
            outcome: existing.rows[0]?.outcome ?? 'UNKNOWN',
            replayed: true,
          };
        }
        const application = await this.lockApplication(client, input.applicationId);
        this.requireStatus(
          application,
          ['UNDER_REVIEW'],
          'REGISTRATION_APPLICATION_NOT_TECHNICALLY_REVIEWABLE',
        );
        const inserted = await client.query<{ id: string }>(
          `INSERT INTO registration.technical_reviews(
             application_id, outcome, findings, reviewed_by)
           VALUES ($1,$2,$3,$4)
           RETURNING id`,
          [
            input.applicationId,
            input.outcome,
            input.findings ?? null,
            actor.userId,
          ],
        );
        const technicalReviewId = inserted.rows[0].id;
        await this.appendHistory(client, actor, {
          entityType: 'TECHNICAL_REVIEW',
          entityId: technicalReviewId,
          applicationId: input.applicationId,
          fromStatus: application.status,
          toStatus: input.outcome,
          action: 'TECHNICAL_REVIEW',
          reason: input.findings,
          details: { technicalReviewId, outcome: input.outcome },
        });
        await this.outbox.record(client, {
          aggregateSchema: 'registration',
          aggregateTable: 'technical_reviews',
          aggregateId: technicalReviewId,
          eventType: 'registration.technical_review.recorded',
          payload: {
            technicalReviewId,
            applicationId: input.applicationId,
            outcome: input.outcome,
          },
        });
        await this.completeIdempotent(
          client,
          operation,
          input.idempotencyKey,
          technicalReviewId,
        );
        return {
          technicalReviewId,
          outcome: input.outcome,
          replayed: false,
        };
      },
    );
  }
}
