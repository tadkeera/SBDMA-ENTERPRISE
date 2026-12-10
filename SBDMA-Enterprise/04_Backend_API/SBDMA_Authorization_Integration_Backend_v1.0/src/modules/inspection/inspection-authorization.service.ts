import { Injectable } from '@nestjs/common';
import { PoolClient } from 'pg';
import { AuthenticatedActor } from '../../common/auth/actor.decorator';
import { AuthorizationCommandRunner } from '../../common/authz/authorization-command.runner';
import { ResourceAuthorizationService } from '../../common/authz/resource-authorization.service';

@Injectable()
export class InspectionAuthorizationService {
  constructor(private readonly runner: AuthorizationCommandRunner, private readonly resources: ResourceAuthorizationService) {}

  /**
   * Mandatory wrapper for every inspection command until dedicated SQL command
   * functions are added. Authorization and caller mutation share one transaction.
   */
  withAuthorizedInspection<T>(
    actor: AuthenticatedActor, inspectionId: string, permissionCode: string,
    work: (client: PoolClient, actorUserId: string) => Promise<T>,
  ): Promise<T> {
    return this.runner.run(actor, permissionCode, { schema: 'inspection', table: 'inspections', id: inspectionId }, async (client) => {
      const actorUserId = await this.resources.assertInspectionPermission(client, inspectionId, permissionCode);
      return work(client, actorUserId);
    });
  }
}
