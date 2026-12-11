import { Body, Controller, Get, Headers, Param, Post } from '@nestjs/common';
import { IsIn, IsString, MinLength } from 'class-validator';
import { Actor, AuthenticatedActor } from '../../common/auth/actor.decorator';
import { requireIdempotencyKey } from '../../common/auth/idempotency-key';
import { RequirePermission } from '../../common/auth/permission.decorator';
import { WorkflowCommandService } from './workflow-command.service';

export class ApprovalDecisionDto {
  @IsIn(['APPROVED', 'REJECTED', 'RETURNED'])
  decision: 'APPROVED' | 'REJECTED' | 'RETURNED';

  @IsString()
  @MinLength(3)
  reason: string;
}

@Controller('workflow')
export class WorkflowController {
  constructor(private readonly workflow: WorkflowCommandService) {}

  @Post('approvals/:approvalId/decide')
  @RequirePermission('workflow.approve')
  async decide(
    @Actor() actor: AuthenticatedActor,
    @Param('approvalId') approvalId: string,
    @Body() dto: ApprovalDecisionDto,
    @Headers('idempotency-key') key?: string,
  ) {
    const decisionId = await this.workflow.decideApproval(actor, {
      approvalId,
      decision: dto.decision,
      reason: dto.reason,
      idempotencyKey: requireIdempotencyKey(key),
    });
    return { decisionId, approvalId, decision: dto.decision };
  }

  @Get('tasks')
  @RequirePermission('workflow.tasks.view')
  tasks(@Actor() actor: AuthenticatedActor) {
    return this.workflow.listTasks(actor);
  }

  @Get('approvals')
  @RequirePermission('workflow.approvals.view')
  approvals(@Actor() actor: AuthenticatedActor) {
    return this.workflow.listApprovals(actor);
  }
}
