import { Injectable } from '@nestjs/common';
import { AuthenticatedActor } from '../../common/auth/actor.decorator';
import { AuthorizationCommandRunner } from '../../common/authz/authorization-command.runner';
@Injectable()
export class HoldsCommandService {
  constructor(private readonly runner: AuthorizationCommandRunner) {}
  releaseHold(actor: AuthenticatedActor, input: {
    holdId: string; quantity: number; reason: string; idempotencyKey: string;
  }): Promise<string> {
    return this.runner.run(actor, 'inventory.release_hold', { schema: 'engine', table: 'hold_cases', id: input.holdId }, async (client) => {
      const r = await client.query<{ result_id: string }>(
        'SELECT engine.release_hold($1,$2,$3,$4) AS result_id',
        [input.holdId,input.quantity,input.reason,input.idempotencyKey],
      );
      return r.rows[0].result_id;
    });
  }
}
