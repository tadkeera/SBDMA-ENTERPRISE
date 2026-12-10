import { Injectable } from '@nestjs/common';
import { AuthenticatedActor } from '../../common/auth/actor.decorator';
import { AuthorizationCommandRunner } from '../../common/authz/authorization-command.runner';
@Injectable()
export class TransportCommandService {
  constructor(private readonly runner: AuthorizationCommandRunner) {}
  private async call(actor: AuthenticatedActor, permission: string, target: { schema?: string; table?: string; id?: string }, sql: string, values: unknown[]): Promise<string> {
    return this.runner.run(actor, permission, target, async (client) => {
      const r = await client.query<{ result_id: string }>(sql, values);
      return r.rows[0].result_id;
    });
  }
  reserveStock(actor: AuthenticatedActor, x: { lotId:string; locationId:string; quantity:number; permitLineId:string; idempotencyKey:string }): Promise<string> {
    return this.call(actor,'transport.approve',{schema:'transport',table:'permit_lines',id:x.permitLineId},'SELECT engine.reserve_stock($1,$2,$3,$4,$5) AS result_id',[x.lotId,x.locationId,x.quantity,x.permitLineId,x.idempotencyKey]);
  }
  unreserveStock(actor: AuthenticatedActor, x: { permitLineId:string; quantity:number; reason:string; idempotencyKey:string }): Promise<string> {
    return this.call(actor,'transport.cancel_reservation',{schema:'transport',table:'permit_lines',id:x.permitLineId},'SELECT engine.unreserve_stock($1,$2,$3,$4) AS result_id',[x.permitLineId,x.quantity,x.reason,x.idempotencyKey]);
  }
  dispatchPermitLine(actor: AuthenticatedActor, x: { permitLineId:string; quantity:number; idempotencyKey:string }): Promise<string> {
    return this.call(actor,'transport.dispatch',{schema:'transport',table:'permit_lines',id:x.permitLineId},'SELECT engine.dispatch_permit_line($1,$2,$3) AS result_id',[x.permitLineId,x.quantity,x.idempotencyKey]);
  }
  receivePermitLine(actor: AuthenticatedActor, x: { permitLineId:string; destinationLocationId:string; quantity:number; receiptId:string; idempotencyKey:string }): Promise<string> {
    return this.call(actor,'transport.receive',{schema:'transport',table:'permit_lines',id:x.permitLineId},'SELECT engine.receive_permit_line($1,$2,$3,$4,$5) AS result_id',[x.permitLineId,x.destinationLocationId,x.quantity,x.receiptId,x.idempotencyKey]);
  }
  openManifest(actor: AuthenticatedActor, x: { permitId:string; manifestNo:string }): Promise<string> {
    return this.call(actor,'transport.dispatch',{schema:'transport',table:'permits',id:x.permitId},'SELECT engine.open_transfer_manifest($1,$2) AS result_id',[x.permitId,x.manifestNo]);
  }
}
