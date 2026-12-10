import { Injectable } from '@nestjs/common';
import { PoolClient } from 'pg';

/** PostgreSQL resolves scope from the persisted inspection row. */
@Injectable()
export class ResourceAuthorizationService {
  async assertInspectionPermission(client: PoolClient, inspectionId: string, permissionCode: string): Promise<string> {
    const result = await client.query<{ actor_id: string }>(
      'SELECT engine.authorize_inspection_action($1::uuid, $2::text) AS actor_id',
      [inspectionId, permissionCode],
    );
    return result.rows[0].actor_id;
  }
}
