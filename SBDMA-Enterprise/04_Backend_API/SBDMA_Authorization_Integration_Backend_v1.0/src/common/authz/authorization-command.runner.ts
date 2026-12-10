import { Injectable } from '@nestjs/common';
import { PoolClient } from 'pg';
import { AuthenticatedActor } from '../auth/actor.decorator';
import { DatabaseService } from '../database/database.service';

export interface AuthorizationEventTarget {
  schema?: string; table?: string; id?: string;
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
      return await this.db.withActorTransaction(actor, work);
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
