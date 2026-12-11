import { OutboxPublisherService } from './outbox-publisher.service';

describe('OutboxPublisherService.processPending', () => {
  it('creates notifications only for recipient-bearing events and marks all published', async () => {
    const insertedNotifications: unknown[][] = [];
    const db = {
      query: jest.fn(async (sql: string, params: unknown[] = []) => {
        if (sql.includes('FROM security.outbox_events')) {
          return {
            rows: [
              {
                id: '1',
                event_type: 'integration.import.committed',
                payload: {
                  batchId: 'batch-1',
                  inserted: 1,
                  updated: 0,
                  recipientUserId: 'user-9',
                },
              },
              { id: '2', event_type: 'other.event', payload: {} },
            ],
          };
        }
        if (sql.includes('INSERT INTO integration.notifications')) {
          insertedNotifications.push(params);
          return { rows: [], rowCount: 1 };
        }
        if (sql.includes('INSERT INTO integration.sync_runs')) {
          return { rows: [], rowCount: 1 };
        }
        return { rows: [], rowCount: 1 };
      }),
    };
    const publisher = new OutboxPublisherService(db as never);

    await expect(publisher.processPending(50)).resolves.toEqual({
      processed: 2,
      notificationsCreated: 1,
    });
    expect(insertedNotifications).toHaveLength(1);
    expect(insertedNotifications[0][0]).toBe('user-9');
    expect(insertedNotifications[0][1]).toBe('Import batch committed');
  });
});
