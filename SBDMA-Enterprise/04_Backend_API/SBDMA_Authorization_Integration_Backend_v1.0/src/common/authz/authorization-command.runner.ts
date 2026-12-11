import { Injectable } from '@nestjs/common';
import { PoolClient } from 'pg';
import { AuthenticatedActor } from '../auth/actor.decorator';
import { DatabaseService } from '../database/database.service';

export interface AuthorizationEventTarget {
  schema?: string;
  table?: string;
  id?: string;
}

@Injectable()
export class AuthorizationCommandRunner {
  constructor(private readonly db: DatabaseService) {}

  async run<T>(
    actor: AuthenticatedActor,
    permissionCode: string,
    target: AuthorizationEventTarget,
    work: (client: PoolClient) => Promise<T>,
  ): Promise<T> {
    try {
      return await this.db.withActorTransaction(actor, async (client) => {
        // Approved SoD policy is enforced server-side before the command runs.
        // A blocking pair means this actor already performed the paired action
        // on the same entity (when the rule is entity-scoped).
        if (target.schema && target.table && target.id) {
          const sod = await client.query(
            `SELECT r.rule_code
               FROM security.sod_rules r
               JOIN security.authorization_action_history h
                 ON h.actor_user_id = $1
                AND (
                  (h.permission_code = r.first_permission_code
                   AND $2 = r.second_permission_code)
                  OR
                  (h.permission_code = r.second_permission_code
                   AND $2 = r.first_permission_code)
                )
                AND (
                  (r.applies_to_same_entity
                   AND h.entity_schema = $3
                   AND h.entity_table = $4
                   AND h.entity_id = $5::uuid)
                  OR NOT r.applies_to_same_entity
                )
              WHERE r.is_active
                AND r.is_blocking
                AND (r.effective_from IS NULL OR r.effective_from <= CURRENT_DATE)
                AND (r.effective_to IS NULL OR r.effective_to >= CURRENT_DATE)
              LIMIT 1`,
            [
              actor.userId,
              permissionCode,
              target.schema,
              target.table,
              target.id,
            ],
          );
          if (sod.rows.length > 0) {
            throw new Error(`SOD_POLICY_BLOCKED: ${permissionCode}`);
          }
        }
        const result = await work(client);
        // Link the successful action into the append-only history inside the
        // same transaction (SEC-03). Authorization itself was already enforced
        // scoped inside the database work, so no global re-check is repeated.
        if (target.schema && target.table && target.id) {
          await client.query(
            `INSERT INTO security.authorization_action_history(
               actor_user_id, permission_code, entity_schema, entity_table,
               entity_id, request_id, details)
             VALUES ($1, $2, $3, $4, $5::uuid, $6, '{}'::jsonb)`,
            [
              actor.userId,
              permissionCode,
              target.schema,
              target.table,
              target.id,
              actor.requestId,
            ],
          );
        }
        return result;
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'UNKNOWN_DATABASE_ERROR';
      const denied = /PERMISSION_OR_SCOPE_DENIED|PERMISSION_DENIED|SOD_POLICY_BLOCKED|SEGREGATION_OF_DUTIES_VIOLATION|RESOURCE_.*(REQUIRED|NOT_FOUND|INVALID)|ACTOR_INACTIVE|AUTHENTICATED_ACTOR_REQUIRED/.test(message);
      if (denied) {
        try {
          await this.db.query(
            `INSERT INTO audit.security_events(
              event_type,outcome,actor_user_id,request_id,permission_code,
              entity_schema,entity_table,entity_id,reason_code,details
            ) VALUES ('AUTHORIZATION_DENIED','DENIED',$1,$2,$3,$4,$5,$6,'RESOURCE_AUTHORIZATION_DENIED',$7::jsonb)`,
            [actor.userId, actor.requestId, permissionCode, target.schema ?? null,
              target.table ?? null, target.id ?? null,
              JSON.stringify({ database_error: message.slice(0, 400) })],
          );
        } catch {
          // Preserve the original denial. Operational monitoring must alert if audit writes fail.
        }
      }
      throw error;
    }
  }
}
