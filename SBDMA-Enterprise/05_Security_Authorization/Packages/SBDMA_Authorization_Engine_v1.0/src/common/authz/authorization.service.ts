import { ForbiddenException, Injectable, Logger } from '@nestjs/common';
import { PoolClient } from 'pg';
import { DatabaseService } from '../database/database.service';
import { AuthorizationActor, AuthorizationResource } from './authorization.types';

@Injectable()
export class AuthorizationService {
  private readonly logger = new Logger(AuthorizationService.name);

  constructor(private readonly database: DatabaseService) {}

  /**
   * Guard-level check for endpoints whose permission is intentionally global.
   * Scoped business commands MUST call assertInTransaction with a DB-resolved
   * AuthorizationResource immediately before mutation.
   */
  async assertGlobal(actor: AuthorizationActor, permissionCode: string): Promise<void> {
    try {
      await this.database.withActorTransaction(actor, async (client) => {
        await client.query('SELECT security.require_permission($1)', [permissionCode]);
      });
      await this.writeSecurityEvent(actor, permissionCode, 'AUTHORIZATION_ALLOWED', 'SUCCESS');
    } catch (error) {
      const reason = this.reasonCode(error);
      await this.writeSecurityEvent(actor, permissionCode, 'AUTHORIZATION_DENIED', 'DENIED', reason);
      throw new ForbiddenException({ code: reason, permission: permissionCode });
    }
  }

  /** Re-checks permission, scope and SoD inside the same transaction as a command. */
  async assertInTransaction(
    client: PoolClient,
    actor: AuthorizationActor,
    permissionCode: string,
    resource: AuthorizationResource,
  ): Promise<void> {
    this.validateResource(resource);
    await client.query(
      `SELECT set_config('app.user_id', $1, true),
              set_config('app.request_id', $2, true)`,
      [actor.userId, actor.requestId],
    );
    try {
      await client.query(
        `SELECT security.require_permission($1, $2::uuid, $3::uuid, $4::uuid,
                                             $5, $6, $7::uuid)`,
        [permissionCode, resource.organizationId ?? null,
          resource.organizationalUnitId ?? null, resource.facilityId ?? null,
          resource.entitySchema, resource.entityTable, resource.entityId],
      );
    } catch (error) {
      throw new ForbiddenException({ code: this.reasonCode(error), permission: permissionCode });
    }
  }

  /**
   * Call only after the business mutation succeeds, in the SAME transaction.
   * This creates the evidence used by subsequent SoD checks.
   */
  async recordCompletedAction(
    client: PoolClient,
    actor: AuthorizationActor,
    permissionCode: string,
    resource: AuthorizationResource,
    safeDetails: Record<string, unknown> = {},
  ): Promise<void> {
    this.validateResource(resource);
    await client.query(
      `SELECT set_config('app.user_id', $1, true),
              set_config('app.request_id', $2, true)`,
      [actor.userId, actor.requestId],
    );
    await client.query(
      `SELECT security.record_authorized_action(
         $1, $2, $3, $4::uuid, $5::uuid, $6::uuid, $7::uuid, $8::jsonb
       )`,
      [permissionCode, resource.entitySchema, resource.entityTable, resource.entityId,
        resource.organizationId ?? null, resource.organizationalUnitId ?? null,
        resource.facilityId ?? null, JSON.stringify(safeDetails)],
    );
  }

  private validateResource(resource: AuthorizationResource): void {
    if (!resource || !resource.entitySchema || !resource.entityTable || !resource.entityId) {
      throw new Error('TRUSTED_AUTHORIZATION_RESOURCE_REQUIRED');
    }
    // Prevent callers from using arbitrary SQL identifiers in audit metadata.
    // Entity schema/table values are labels only; actual scope must be DB-resolved.
    if (!/^[a-z][a-z0-9_]*$/.test(resource.entitySchema) ||
        !/^[a-z][a-z0-9_]*$/.test(resource.entityTable)) {
      throw new Error('INVALID_AUTHORIZATION_RESOURCE_LABEL');
    }
  }

  private reasonCode(error: unknown): string {
    const message = error instanceof Error ? error.message : '';
    if (message.includes('SOD_POLICY_BLOCKED')) return 'SOD_POLICY_BLOCKED';
    if (message.includes('ACTOR_INACTIVE')) return 'ACTOR_INACTIVE';
    if (message.includes('AUTHENTICATED_ACTOR_REQUIRED')) return 'AUTHENTICATION_REQUIRED';
    if (message.includes('PERMISSION_OR_SCOPE_DENIED')) return 'PERMISSION_OR_SCOPE_DENIED';
    if (message.includes('STAFF')) return 'LOCAL_ACCOUNT_OR_STAFF_INACTIVE';
    return 'AUTHORIZATION_DENIED';
  }

  private async writeSecurityEvent(
    actor: AuthorizationActor,
    permissionCode: string,
    eventType: 'AUTHORIZATION_ALLOWED' | 'AUTHORIZATION_DENIED',
    outcome: 'SUCCESS' | 'DENIED',
    reasonCode?: string,
  ): Promise<void> {
    try {
      await this.database.query(
        `INSERT INTO audit.security_events
          (event_type, outcome, actor_user_id, request_id, permission_code, reason_code)
         VALUES ($1, $2, $3::uuid, $4, $5, $6)`,
        [eventType, outcome, actor.userId, actor.requestId, permissionCode, reasonCode ?? null],
      );
    } catch (error) {
      // Never turn a denied request into an allowed one because audit logging failed.
      this.logger.error(`Security event persistence failed: ${String(error)}`);
    }
  }
}
