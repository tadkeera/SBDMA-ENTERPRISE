import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { DatabaseService } from '../../common/database/database.service';
import { AuthenticatedActor } from '../../common/auth/actor.decorator';
import { AuthorizationCommandRunner } from '../../common/authz/authorization-command.runner';
import { OutboxService } from '../../common/outbox/outbox.service';
import { InspectionAuthorizationService } from './inspection-authorization.service';

export interface CreateInspectionInput {
  inspectionNo: string;
  importerId?: string;
  facilityId: string;
  inspectionType: string;
  plannedAt?: string;
  leadInspectorId?: string;
  teamStaffIds?: string[];
}

@Injectable()
export class InspectionCommandService {
  constructor(
    private readonly runner: AuthorizationCommandRunner,
    private readonly inspectionAuthz: InspectionAuthorizationService,
    private readonly outbox: OutboxService,
    private readonly db: DatabaseService,
  ) {}

  createInspection(
    actor: AuthenticatedActor,
    input: CreateInspectionInput,
  ): Promise<{ inspectionId: string }> {
    return this.runner.run(actor, 'inspection.create', {}, async (client) => {
      await client.query(
        'SELECT security.require_facility_permission($1,$2)',
        ['inspection.create', input.facilityId],
      );
      const created = await client.query<{ id: string }>(
        `INSERT INTO inspection.inspections(
           inspection_no, importer_id, facility_id, inspection_type,
           planned_at, lead_inspector_id, status)
         VALUES ($1, $2, $3, $4, $5, $6, 'PLANNED')
         RETURNING id`,
        [
          input.inspectionNo,
          input.importerId ?? null,
          input.facilityId,
          input.inspectionType,
          input.plannedAt ?? null,
          input.leadInspectorId ?? null,
        ],
      );
      const inspectionId = created.rows[0].id;
      for (const staffId of input.teamStaffIds ?? []) {
        await client.query(
          `INSERT INTO inspection.inspection_team(inspection_id, staff_id)
           VALUES ($1, $2)
           ON CONFLICT DO NOTHING`,
          [inspectionId, staffId],
        );
      }
      await this.outbox.record(client, {
        aggregateSchema: 'inspection',
        aggregateTable: 'inspections',
        aggregateId: inspectionId,
        eventType: 'inspection.created',
        payload: { inspectionId, inspectionNo: input.inspectionNo },
      });
      return { inspectionId };
    });
  }

  getInspection(
    actor: AuthenticatedActor,
    inspectionId: string,
  ): Promise<Record<string, unknown>> {
    return this.inspectionAuthz.withAuthorizedInspection(
      actor,
      inspectionId,
      'inspection.view',
      async (client) => {
        const result = await client.query(
          `SELECT id, inspection_no, importer_id, facility_id, inspection_type,
                  planned_at, started_at, completed_at, lead_inspector_id,
                  status, findings, report_document_id
             FROM inspection.inspections
            WHERE id = $1`,
          [inspectionId],
        );
        const row = result.rows[0] as Record<string, unknown> | undefined;
        if (!row) {
          throw new NotFoundException({ code: 'INSPECTION_NOT_FOUND' });
        }
        return row;
      },
    );
  }

  addViolation(
    actor: AuthenticatedActor,
    inspectionId: string,
    input: {
      violationCode?: string;
      severity: string;
      description: string;
      legalReference?: string;
    },
  ): Promise<{ violationId: string }> {
    return this.inspectionAuthz.withAuthorizedInspection(
      actor,
      inspectionId,
      'inspection.create',
      async (client) => {
        const created = await client.query<{ id: string }>(
          `INSERT INTO inspection.violations(
             inspection_id, violation_code, severity, description, legal_reference)
           VALUES ($1, $2, $3, $4, $5)
           RETURNING id`,
          [
            inspectionId,
            input.violationCode ?? null,
            input.severity,
            input.description,
            input.legalReference ?? null,
          ],
        );
        return { violationId: created.rows[0].id };
      },
    );
  }

  completeInspection(
    actor: AuthenticatedActor,
    inspectionId: string,
  ): Promise<{ inspectionId: string; status: string }> {
    return this.inspectionAuthz.withAuthorizedInspection(
      actor,
      inspectionId,
      'inspection.close',
      async (client) => {
        const updated = await client.query<{ id: string; status: string }>(
          `UPDATE inspection.inspections
              SET status = 'COMPLETED', completed_at = now()
            WHERE id = $1
            RETURNING id, status`,
          [inspectionId],
        );
        const row = updated.rows[0];
        if (!row) {
          throw new NotFoundException({ code: 'INSPECTION_NOT_FOUND' });
        }
        await this.outbox.record(client, {
          aggregateSchema: 'inspection',
          aggregateTable: 'inspections',
          aggregateId: inspectionId,
          eventType: 'inspection.completed',
          payload: { inspectionId },
        });
        return { inspectionId: row.id, status: row.status };
      },
    );
  }

  async listInspections(
    status?: string,
    facilityId?: string,
    limit = 100,
  ): Promise<Array<Record<string, unknown>>> {
    const safeLimit = Math.min(200, Math.max(1, limit));
    const result = await this.db.query(
      `SELECT id, inspection_no, importer_id, facility_id, inspection_type,
              planned_at, started_at, completed_at, lead_inspector_id, status
         FROM inspection.inspections
        WHERE ($1::text IS NULL OR status = $1)
          AND ($2::uuid IS NULL OR facility_id = $2)
        ORDER BY planned_at DESC NULLS LAST, inspection_no
        LIMIT $3`,
      [status ?? null, facilityId ?? null, safeLimit],
    );
    return result.rows as Array<Record<string, unknown>>;
  }

  startInspection(
    actor: AuthenticatedActor,
    inspectionId: string,
  ): Promise<{ inspectionId: string; status: string }> {
    return this.inspectionAuthz.withAuthorizedInspection(
      actor,
      inspectionId,
      'inspection.update',
      async (client) => {
        const updated = await client.query<{ id: string; status: string }>(
          `UPDATE inspection.inspections
              SET status = 'IN_PROGRESS', started_at = COALESCE(started_at, now())
            WHERE id = $1 AND status = 'PLANNED'
            RETURNING id, status`,
          [inspectionId],
        );
        const row = updated.rows[0];
        if (!row) {
          const existing = await client.query(
            'SELECT status FROM inspection.inspections WHERE id = $1',
            [inspectionId],
          );
          if (existing.rows.length === 0) {
            throw new NotFoundException({ code: 'INSPECTION_NOT_FOUND' });
          }
          throw new ConflictException({ code: 'INSPECTION_NOT_STARTABLE' });
        }
        await this.outbox.record(client, {
          aggregateSchema: 'inspection',
          aggregateTable: 'inspections',
          aggregateId: inspectionId,
          eventType: 'inspection.started',
          payload: { inspectionId },
        });
        return { inspectionId: row.id, status: row.status };
      },
    );
  }

  addTeamMember(
    actor: AuthenticatedActor,
    inspectionId: string,
    input: { staffId: string; teamRole?: string },
  ): Promise<{ assigned: boolean; inspectionId: string; staffId: string }> {
    return this.inspectionAuthz.withAuthorizedInspection(
      actor,
      inspectionId,
      'inspection.update',
      async (client) => {
        const inserted = await client.query(
          `INSERT INTO inspection.inspection_team(inspection_id, staff_id, team_role)
           VALUES ($1, $2, $3)
           ON CONFLICT DO NOTHING`,
          [inspectionId, input.staffId, input.teamRole ?? null],
        );
        return {
          assigned: (inserted.rowCount ?? 0) > 0,
          inspectionId,
          staffId: input.staffId,
        };
      },
    );
  }
}
