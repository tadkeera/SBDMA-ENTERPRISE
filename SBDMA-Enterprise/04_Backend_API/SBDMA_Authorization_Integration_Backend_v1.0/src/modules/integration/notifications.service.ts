import { Injectable, NotFoundException } from '@nestjs/common';
import { AuthenticatedActor } from '../../common/auth/actor.decorator';
import { DatabaseService } from '../../common/database/database.service';

@Injectable()
export class NotificationsService {
  constructor(private readonly db: DatabaseService) {}

  async listMine(actor: AuthenticatedActor): Promise<Array<Record<string, unknown>>> {
    const result = await this.db.query(
      `SELECT id, title, body, link, is_read, created_at
         FROM integration.notifications
        WHERE user_id = $1
        ORDER BY created_at DESC
        LIMIT 100`,
      [actor.userId],
    );
    return result.rows as Array<Record<string, unknown>>;
  }

  async markRead(
    actor: AuthenticatedActor,
    notificationId: string,
  ): Promise<{ id: string; read: boolean }> {
    const updated = await this.db.query(
      `UPDATE integration.notifications
          SET is_read = true
        WHERE id = $1 AND user_id = $2
        RETURNING id`,
      [notificationId, actor.userId],
    );
    if (updated.rows.length === 0) {
      throw new NotFoundException({ code: 'NOTIFICATION_NOT_FOUND' });
    }
    return { id: notificationId, read: true };
  }
}
