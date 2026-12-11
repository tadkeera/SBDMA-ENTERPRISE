import { Injectable } from '@nestjs/common';
import { AuthenticatedActor } from '../../common/auth/actor.decorator';
import { AuthorizationCommandRunner } from '../../common/authz/authorization-command.runner';
import { DatabaseService } from '../../common/database/database.service';
import { OutboxService } from '../../common/outbox/outbox.service';

export interface CreateDecisionInput {
  decisionNo: string;
  decisionType: string;
  title: string;
  description?: string;
  effectiveFrom?: string;
  effectiveTo?: string;
  documentId?: string;
}

export interface CreateRestrictionInput {
  restrictionType: string;
  targetSchema: string;
  targetTable: string;
  targetId: string;
  reason: string;
  decisionId?: string;
  effectiveFrom?: string;
  effectiveTo?: string;
}

@Injectable()
export class RegulatoryCommandService {
  constructor(
    private readonly runner: AuthorizationCommandRunner,
    private readonly db: DatabaseService,
    private readonly outbox: OutboxService,
  ) {}

  createDecision(
    actor: AuthenticatedActor,
    input: CreateDecisionInput,
  ): Promise<{ decisionId: string }> {
    return this.runner.run(actor, 'regulatory.create', {}, async (client) => {
      const created = await client.query<{ id: string }>(
        `INSERT INTO regulatory.decisions(
           decision_no, decision_type, title, description,
           effective_from, effective_to, document_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING id`,
        [
          input.decisionNo,
          input.decisionType,
          input.title,
          input.description ?? null,
          input.effectiveFrom ?? null,
          input.effectiveTo ?? null,
          input.documentId ?? null,
        ],
      );
      const decisionId = created.rows[0].id;
      await client.query(
        `INSERT INTO audit.security_events(
           event_type, outcome, actor_user_id, request_id, reason_code, details)
         VALUES ('ADMIN_SECURITY_CHANGE', 'SUCCESS', $1, $2, 'REGULATORY_DECISION_CREATED', $3::jsonb)`,
        [
          actor.userId,
          actor.requestId,
          JSON.stringify({ action: 'REGULATORY_DECISION_CREATED', decisionId }),
        ],
      );
      await this.outbox.record(client, {
        aggregateSchema: 'regulatory',
        aggregateTable: 'decisions',
        aggregateId: decisionId,
        eventType: 'regulatory.decision.created',
        payload: { decisionId, decisionNo: input.decisionNo },
      });
      return { decisionId };
    });
  }

  async listDecisions(
    status?: string,
    limit = 100,
  ): Promise<Array<Record<string, unknown>>> {
    const safeLimit = Math.min(200, Math.max(1, limit));
    const result = await this.db.query(
      `SELECT id, decision_no, decision_type, title, description,
              effective_from, effective_to, status, approved_by, approved_at,
              document_id, created_at
         FROM regulatory.decisions
        WHERE ($1::text IS NULL OR status = $1)
        ORDER BY created_at DESC
        LIMIT $2`,
      [status ?? null, safeLimit],
    );
    return result.rows as Array<Record<string, unknown>>;
  }

  createRestriction(
    actor: AuthenticatedActor,
    input: CreateRestrictionInput,
  ): Promise<{ restrictionId: string }> {
    return this.runner.run(actor, 'regulatory.create', {}, async (client) => {
      const created = await client.query<{ id: string }>(
        `INSERT INTO regulatory.restrictions(
           restriction_type, target_schema, target_table, target_id,
           reason, decision_id, effective_from, effective_to)
         VALUES ($1, $2, $3, $4, $5, $6, COALESCE($7::timestamptz, now()), $8)
         RETURNING id`,
        [
          input.restrictionType,
          input.targetSchema,
          input.targetTable,
          input.targetId,
          input.reason,
          input.decisionId ?? null,
          input.effectiveFrom ?? null,
          input.effectiveTo ?? null,
        ],
      );
      const restrictionId = created.rows[0].id;
      await client.query(
        `INSERT INTO audit.security_events(
           event_type, outcome, actor_user_id, request_id, reason_code, details)
         VALUES ('ADMIN_SECURITY_CHANGE', 'SUCCESS', $1, $2, 'REGULATORY_RESTRICTION_CREATED', $3::jsonb)`,
        [
          actor.userId,
          actor.requestId,
          JSON.stringify({ action: 'REGULATORY_RESTRICTION_CREATED', restrictionId }),
        ],
      );
      await this.outbox.record(client, {
        aggregateSchema: 'regulatory',
        aggregateTable: 'restrictions',
        aggregateId: restrictionId,
        eventType: 'regulatory.restriction.created',
        payload: { restrictionId, targetId: input.targetId },
      });
      return { restrictionId };
    });
  }

  async listRestrictions(
    filter: { targetSchema?: string; targetTable?: string; targetId?: string },
    limit = 100,
  ): Promise<Array<Record<string, unknown>>> {
    const safeLimit = Math.min(200, Math.max(1, limit));
    const result = await this.db.query(
      `SELECT id, restriction_type, target_schema, target_table, target_id,
              reason, decision_id, effective_from, effective_to, status, created_at
         FROM regulatory.restrictions
        WHERE ($1::text IS NULL OR target_schema = $1)
          AND ($2::text IS NULL OR target_table = $2)
          AND ($3::uuid IS NULL OR target_id = $3)
        ORDER BY created_at DESC
        LIMIT $4`,
      [
        filter.targetSchema ?? null,
        filter.targetTable ?? null,
        filter.targetId ?? null,
        safeLimit,
      ],
    );
    return result.rows as Array<Record<string, unknown>>;
  }
}
