import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { Pool, PoolClient, QueryResultRow } from 'pg';

export interface ActorContext {
  userId: string;
  requestId: string;
  facilityId?: string;
}

/**
 * SQL-first PostgreSQL access. Every business command must use withActorTransaction
 * so database functions see a trusted server-derived actor context.
 */
@Injectable()
export class DatabaseService implements OnModuleDestroy {
  private readonly pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    max: Number(process.env.DB_POOL_MAX ?? 20),
    application_name: 'sbdma-backend',
    ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: true } : undefined,
  });

  async query<T extends QueryResultRow = QueryResultRow>(sql: string, values: unknown[] = []) {
    return this.pool.query<T>(sql, values);
  }

  async withActorTransaction<T>(
    actor: ActorContext,
    work: (client: PoolClient) => Promise<T>,
  ): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      // set_config(..., true) is transaction-local; never accept actor IDs from request bodies.
      await client.query(
        `SELECT set_config('app.user_id', $1, true),
                set_config('app.request_id', $2, true),
                set_config('app.facility_id', $3, true)`,
        [actor.userId, actor.requestId, actor.facilityId ?? ''],
      );
      const result = await work(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async onModuleDestroy() { await this.pool.end(); }
}
