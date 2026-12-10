import { Injectable } from '@nestjs/common';
import { PoolClient } from 'pg';

export interface OutboxEventInput {
  aggregateSchema: string;
  aggregateTable: string;
  aggregateId?: string;
  eventType: string;
  payload: Record<string, unknown>;
}

/**
 * Transactional outbox writer. Events are inserted on the caller's client so
 * they commit or roll back atomically with the business transaction.
 */
@Injectable()
export class OutboxService {
  async record(client: PoolClient, event: OutboxEventInput): Promise<void> {
    await client.query(
      `INSERT INTO security.outbox_events(
         aggregate_schema, aggregate_table, aggregate_id, event_type, payload)
       VALUES ($1, $2, $3, $4, $5::jsonb)`,
      [
        event.aggregateSchema,
        event.aggregateTable,
        event.aggregateId ?? null,
        event.eventType,
        JSON.stringify(event.payload),
      ],
    );
  }
}
