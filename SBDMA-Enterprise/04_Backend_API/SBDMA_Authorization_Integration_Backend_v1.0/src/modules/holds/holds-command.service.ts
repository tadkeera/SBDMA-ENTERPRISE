import { ConflictException, Injectable } from '@nestjs/common';
import { AuthenticatedActor } from '../../common/auth/actor.decorator';
import { AuthorizationCommandRunner } from '../../common/authz/authorization-command.runner';
import { OutboxService } from '../../common/outbox/outbox.service';

@Injectable()
export class HoldsCommandService {
  constructor(
    private readonly runner: AuthorizationCommandRunner,
    private readonly outbox: OutboxService,
  ) {}

  releaseHold(actor: AuthenticatedActor, input: {
    holdId: string; quantity: number; reason: string; idempotencyKey: string;
  }): Promise<string> {
    return this.runner.run(actor, 'inventory.release_hold', { schema: 'engine', table: 'hold_cases', id: input.holdId }, async (client) => {
      const r = await client.query<{ result_id: string }>(
        'SELECT engine.release_hold($1,$2,$3,$4) AS result_id',
        [input.holdId, input.quantity, input.reason, input.idempotencyKey],
      );
      return r.rows[0].result_id;
    });
  }

  /** Releases the entire remaining held quantity in one movement. */
  releaseHoldFull(actor: AuthenticatedActor, input: {
    holdId: string; reason: string; idempotencyKey: string;
  }): Promise<string> {
    return this.runner.run(actor, 'inventory.release_hold', { schema: 'engine', table: 'hold_cases', id: input.holdId }, async (client) => {
      const remaining = await client.query<{ remaining: string }>(
        `SELECT (quantity - released_quantity)::text AS remaining
           FROM engine.hold_cases
          WHERE id = $1 FOR UPDATE`,
        [input.holdId],
      );
      const quantity = Number(remaining.rows[0]?.remaining ?? 0);
      if (!remaining.rows[0] || !(quantity > 0)) {
        throw new ConflictException({ code: 'HOLD_NOT_ACTIVE' });
      }
      const r = await client.query<{ result_id: string }>(
        'SELECT engine.release_hold($1,$2,$3,$4) AS result_id',
        [input.holdId, quantity, input.reason, input.idempotencyKey],
      );
      await this.outbox.record(client, {
        aggregateSchema: 'engine',
        aggregateTable: 'hold_cases',
        aggregateId: input.holdId,
        eventType: 'inventory.hold.released_full',
        payload: { holdId: input.holdId, quantity, transactionId: r.rows[0].result_id },
      });
      return r.rows[0].result_id;
    });
  }

  approveHold(actor: AuthenticatedActor, input: {
    holdId: string; reason: string; idempotencyKey: string;
  }): Promise<string> {
    return this.runner.run(actor, 'inventory.approve', { schema: 'engine', table: 'hold_cases', id: input.holdId }, async (client) => {
      const r = await client.query<{ result_id: string }>(
        'SELECT engine.approve_hold($1,$2,$3) AS result_id',
        [input.holdId, input.reason, input.idempotencyKey],
      );
      await this.outbox.record(client, {
        aggregateSchema: 'engine',
        aggregateTable: 'hold_cases',
        aggregateId: input.holdId,
        eventType: 'inventory.hold.approved',
        payload: { holdId: input.holdId },
      });
      return r.rows[0].result_id;
    });
  }

  rejectHold(actor: AuthenticatedActor, input: {
    holdId: string; reason: string; idempotencyKey: string;
  }): Promise<string> {
    return this.runner.run(actor, 'inventory.approve', { schema: 'engine', table: 'hold_cases', id: input.holdId }, async (client) => {
      const r = await client.query<{ result_id: string }>(
        'SELECT engine.reject_hold($1,$2,$3) AS result_id',
        [input.holdId, input.reason, input.idempotencyKey],
      );
      await this.outbox.record(client, {
        aggregateSchema: 'engine',
        aggregateTable: 'hold_cases',
        aggregateId: input.holdId,
        eventType: 'inventory.hold.rejected',
        payload: { holdId: input.holdId },
      });
      return r.rows[0].result_id;
    });
  }
}
