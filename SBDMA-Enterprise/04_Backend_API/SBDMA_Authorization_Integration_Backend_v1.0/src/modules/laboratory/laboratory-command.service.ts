import { Injectable } from '@nestjs/common';
import { AuthenticatedActor } from '../../common/auth/actor.decorator';
import { AuthorizationCommandRunner } from '../../common/authz/authorization-command.runner';
@Injectable()
export class LaboratoryCommandService {
  constructor(private readonly runner: AuthorizationCommandRunner) {}
  approveResult(actor: AuthenticatedActor, x: { resultId:string; decision:'PASS'|'FAIL'|'INCONCLUSIVE'|'NOT_APPLICABLE'; note?:string }): Promise<string> {
    return this.runner.run(actor, 'laboratory.result.approve', { schema: 'laboratory', table: 'test_results', id: x.resultId }, async (client) => {
      const r = await client.query<{ result_id:string }>(
        'SELECT engine.approve_lab_result($1,$2,$3) AS result_id',[x.resultId,x.decision,x.note ?? null],
      );
      return r.rows[0].result_id;
    });
  }
  applyDisposition(actor: AuthenticatedActor, x: { resultId:string; holdId:string; releaseQuantity:number; reason:string; idempotencyKey:string }): Promise<string> {
    return this.runner.run(actor, 'laboratory.disposition.apply', { schema: 'laboratory', table: 'test_results', id: x.resultId }, async (client) => {
      const r = await client.query<{ result_id:string }>(
        'SELECT engine.apply_lab_disposition($1,$2,$3,$4,$5) AS result_id',
        [x.resultId,x.holdId,x.releaseQuantity,x.reason,x.idempotencyKey],
      );
      return r.rows[0].result_id;
    });
  }
}
