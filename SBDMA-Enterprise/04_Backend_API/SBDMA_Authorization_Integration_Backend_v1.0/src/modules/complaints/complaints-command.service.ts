import { Injectable } from '@nestjs/common';
import { AuthenticatedActor } from '../../common/auth/actor.decorator';
import { AuthorizationCommandRunner } from '../../common/authz/authorization-command.runner';
import { DatabaseService } from '../../common/database/database.service';
import { OutboxService } from '../../common/outbox/outbox.service';

export interface CreateComplaintInput {
  complaintNo: string;
  channel?: string;
  complainantName?: string;
  complainantContact?: string;
  subject: string;
  description: string;
  relatedImporterId?: string;
  relatedProductId?: string;
  priority?: string;
}

@Injectable()
export class ComplaintsCommandService {
  constructor(
    private readonly runner: AuthorizationCommandRunner,
    private readonly db: DatabaseService,
    private readonly outbox: OutboxService,
  ) {}

  createCase(
    actor: AuthenticatedActor,
    input: CreateComplaintInput,
  ): Promise<{ caseId: string }> {
    return this.runner.run(actor, 'complaints.create', {}, async (client) => {
      const created = await client.query<{ id: string }>(
        `INSERT INTO complaints.cases(
           complaint_no, channel, complainant_name, complainant_contact,
           subject, description, related_importer_id, related_product_id, priority)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, COALESCE($9, 'NORMAL'))
         RETURNING id`,
        [
          input.complaintNo,
          input.channel ?? null,
          input.complainantName ?? null,
          input.complainantContact ?? null,
          input.subject,
          input.description,
          input.relatedImporterId ?? null,
          input.relatedProductId ?? null,
          input.priority ?? null,
        ],
      );
      const caseId = created.rows[0].id;
      await client.query(
        `INSERT INTO audit.security_events(
           event_type, outcome, actor_user_id, request_id, reason_code, details)
         VALUES ('ADMIN_SECURITY_CHANGE', 'SUCCESS', $1, $2, 'COMPLAINT_CREATED', $3::jsonb)`,
        [
          actor.userId,
          actor.requestId,
          JSON.stringify({ action: 'COMPLAINT_CREATED', complaintId: caseId }),
        ],
      );
      await this.outbox.record(client, {
        aggregateSchema: 'complaints',
        aggregateTable: 'cases',
        aggregateId: caseId,
        eventType: 'complaints.case.created',
        payload: { caseId, complaintNo: input.complaintNo },
      });
      return { caseId };
    });
  }

  async listCases(
    status?: string,
    limit = 100,
  ): Promise<Array<Record<string, unknown>>> {
    const safeLimit = Math.min(200, Math.max(1, limit));
    const result = await this.db.query(
      `SELECT id, complaint_no, received_at, channel, subject, description,
              related_importer_id, related_product_id, priority, status
         FROM complaints.cases
        WHERE ($1::text IS NULL OR status = $1)
        ORDER BY received_at DESC
        LIMIT $2`,
      [status ?? null, safeLimit],
    );
    return result.rows as Array<Record<string, unknown>>;
  }
}
