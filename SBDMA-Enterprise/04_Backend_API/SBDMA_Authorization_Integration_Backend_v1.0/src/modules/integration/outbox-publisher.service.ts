import { Injectable } from '@nestjs/common';
import { QueryResultRow } from 'pg';
import { DatabaseService } from '../../common/database/database.service';

interface OutboxRow extends QueryResultRow {
  id: string;
  event_type: string;
  payload: Record<string, unknown>;
}

function notificationFor(event: OutboxRow): {
  userId: string;
  title: string;
  body: string;
  link: string | null;
} | null {
  const payload = event.payload ?? {};
  const recipient = payload['recipientUserId'];
  if (typeof recipient !== 'string' || !recipient) return null;
  if (event.event_type === 'integration.import.committed') {
    return {
      userId: recipient,
      title: 'Import batch committed',
      body: `Batch ${String(payload['batchId'] ?? '')}: ${String(payload['inserted'] ?? 0)} inserted, ${String(payload['updated'] ?? 0)} updated.`,
      link: `/integration/siamed/batches/${String(payload['batchId'] ?? '')}`,
    };
  }
  return {
    userId: recipient,
    title: event.event_type,
    body: JSON.stringify(payload).slice(0, 300),
    link: null,
  };
}

/**
 * Publishes transactional outbox events into user notifications and marks
 * them published, recording each cycle in integration.sync_runs. Events
 * without a recipientUserId are still marked published (processed) so the
 * queue drains; only recipient-bearing events create notifications.
 */
@Injectable()
export class OutboxPublisherService {
  constructor(private readonly db: DatabaseService) {}

  async processPending(
    limit = 50,
  ): Promise<{ processed: number; notificationsCreated: number }> {
    const safeLimit = Math.min(500, Math.max(1, limit));
    const events = await this.db.query<OutboxRow>(
      `SELECT id, event_type, payload
         FROM security.outbox_events
        WHERE published_at IS NULL
        ORDER BY id
        LIMIT $1`,
      [safeLimit],
    );
    let notificationsCreated = 0;
    for (const event of events.rows) {
      const notification = notificationFor(event);
      if (notification) {
        await this.db.query(
          `INSERT INTO integration.notifications(user_id, title, body, link)
           VALUES ($1, $2, $3, $4)`,
          [
            notification.userId,
            notification.title,
            notification.body,
            notification.link,
          ],
        );
        notificationsCreated++;
      }
      await this.db.query(
        'UPDATE security.outbox_events SET published_at = now() WHERE id = $1 AND published_at IS NULL',
        [event.id],
      );
    }
    await this.db.query(
      `INSERT INTO integration.sync_runs(
         source_code, status, records_read, records_created, details)
       VALUES ('SIAMED', 'SUCCEEDED', $1, $2, $3::jsonb)`,
      [
        events.rows.length,
        notificationsCreated,
        JSON.stringify({
          publisher: 'outbox',
          processed: events.rows.length,
          notificationsCreated,
        }),
      ],
    );
    return { processed: events.rows.length, notificationsCreated };
  }
}
