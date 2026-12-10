import { Body, Controller, Headers, Param, Post } from '@nestjs/common';
import {
  IsString,
  IsUUID,
  Matches,
  MinLength,
} from 'class-validator';
import { Actor, AuthenticatedActor } from '../../common/auth/actor.decorator';
import { requireIdempotencyKey } from '../../common/auth/idempotency-key';
import { RequirePermission } from '../../common/auth/permission.decorator';
import { RecallCommandService } from './recall-command.service';

const QUANTITY_PATTERN = /^[0-9]+(\.[0-9]{1,3})?$/;

export class DestructionDto {
  @IsUUID()
  lotId: string;

  @IsUUID()
  locationId: string;

  @IsString()
  @Matches(QUANTITY_PATTERN)
  quantity: string;

  @IsUUID()
  approvalId: string;

  @IsUUID()
  evidenceDocumentId: string;

  @IsString()
  @MinLength(3)
  reason: string;
}

@Controller('recalls')
export class RecallController {
  constructor(private readonly recall: RecallCommandService) {}

  @Post(':recallId/destructions')
  @RequirePermission('recall.destroy.execute')
  async destroy(
    @Actor() actor: AuthenticatedActor,
    @Param('recallId') recallId: string,
    @Body() dto: DestructionDto,
    @Headers('idempotency-key') key?: string,
  ) {
    const transactionId = await this.recall.destroyStock(actor, {
      recallId,
      lotId: dto.lotId,
      locationId: dto.locationId,
      quantity: Number(dto.quantity),
      approvalId: dto.approvalId,
      evidenceDocumentId: dto.evidenceDocumentId,
      reason: dto.reason,
      idempotencyKey: requireIdempotencyKey(key),
    });
    return { transactionId, recallId, quantity: dto.quantity };
  }
}
