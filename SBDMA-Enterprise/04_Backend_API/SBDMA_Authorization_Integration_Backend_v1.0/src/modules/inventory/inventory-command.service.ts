import { Injectable } from '@nestjs/common';
import { AuthenticatedActor } from '../../common/auth/actor.decorator';
import { AuthorizationCommandRunner } from '../../common/authz/authorization-command.runner';

@Injectable()
export class InventoryCommandService {
  constructor(private readonly runner: AuthorizationCommandRunner) {}

  receiveStock(actor: AuthenticatedActor, input: {
    lotId: string; locationId: string; quantity: number; referenceId: string;
    reason: string; idempotencyKey: string;
  }): Promise<string> {
    return this.runner.run(actor, 'inventory.receive', { schema: 'logistics', table: 'shipments', id: input.referenceId }, async (client) => {
      const r = await client.query<{ result_id: string }>(
        'SELECT engine.receive_stock($1,$2,$3,$4,$5,$6) AS result_id',
        [input.lotId,input.locationId,input.quantity,input.referenceId,input.reason,input.idempotencyKey],
      );
      return r.rows[0].result_id;
    });
  }

  placeHold(actor: AuthenticatedActor, input: {
    lotId: string; locationId: string; quantity: number; holdNo: string; reason: string;
    sourceSchema?: string; sourceTable?: string; sourceId?: string; idempotencyKey: string;
  }): Promise<string> {
    return this.runner.run(actor, 'inventory.hold', { schema: 'logistics', table: 'locations', id: input.locationId }, async (client) => {
      const r = await client.query<{ result_id: string }>(
        'SELECT engine.place_hold($1,$2,$3,$4,$5,$6,$7,$8,$9) AS result_id',
        [input.lotId,input.locationId,input.quantity,input.holdNo,input.reason,
          input.sourceSchema ?? null,input.sourceTable ?? null,input.sourceId ?? null,input.idempotencyKey],
      );
      return r.rows[0].result_id;
    });
  }
}
