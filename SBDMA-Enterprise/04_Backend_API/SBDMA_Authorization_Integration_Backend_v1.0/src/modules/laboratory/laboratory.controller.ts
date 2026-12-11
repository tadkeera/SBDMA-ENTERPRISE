import { Body, Controller, Headers, Param, Post } from '@nestjs/common';
import {
  IsArray,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MinLength,
} from 'class-validator';
import { Actor, AuthenticatedActor } from '../../common/auth/actor.decorator';
import { requireIdempotencyKey } from '../../common/auth/idempotency-key';
import { RequirePermission } from '../../common/auth/permission.decorator';
import { LaboratoryCommandService } from './laboratory-command.service';

const QUANTITY_PATTERN = /^[0-9]+(\.[0-9]{1,3})?$/;

export class LabApprovalDto {
  @IsIn(['PASS', 'FAIL', 'INCONCLUSIVE', 'NOT_APPLICABLE'])
  outcome: 'PASS' | 'FAIL' | 'INCONCLUSIVE' | 'NOT_APPLICABLE';

  @IsString()
  @MinLength(3)
  decisionNote: string;

  @IsOptional()
  @IsString()
  specificationVersion?: string;

  @IsOptional()
  @IsArray()
  @IsUUID('all', { each: true })
  evidenceDocumentIds?: string[];
}

export class LabDispositionDto {
  @IsUUID()
  holdId: string;

  @IsString()
  @Matches(QUANTITY_PATTERN)
  quantity: string;

  @IsString()
  @MinLength(3)
  reason: string;
}

export class CreateResultDto {
  @IsUUID()
  testOrderId: string;

  @IsUUID()
  testId: string;

  @IsOptional()
  @IsString()
  resultValue?: string;

  @IsOptional()
  @IsString()
  resultUnit?: string;

  @IsOptional()
  @IsString()
  specification?: string;
}

export class ReviewResultDto {
  @IsOptional()
  @IsString()
  note?: string;
}

@Controller('laboratory')
export class LaboratoryController {
  constructor(private readonly laboratory: LaboratoryCommandService) {}

  @Post('results/:resultId/approve')
  @RequirePermission('laboratory.result.approve')
  async approve(
    @Actor() actor: AuthenticatedActor,
    @Param('resultId') resultId: string,
    @Body() dto: LabApprovalDto,
    @Headers('idempotency-key') key?: string,
  ) {
    const approvedId = await this.laboratory.approveResult(actor, {
      resultId,
      decision: dto.outcome,
      note: dto.decisionNote,
      idempotencyKey: requireIdempotencyKey(key),
      evidenceDocumentIds: dto.evidenceDocumentIds,
    });
    return { resultId: approvedId, outcome: dto.outcome };
  }

  @Post('results/:resultId/disposition')
  @RequirePermission('laboratory.disposition.apply')
  async disposition(
    @Actor() actor: AuthenticatedActor,
    @Param('resultId') resultId: string,
    @Body() dto: LabDispositionDto,
    @Headers('idempotency-key') key?: string,
  ) {
    const transactionId = await this.laboratory.applyDisposition(actor, {
      resultId,
      holdId: dto.holdId,
      releaseQuantity: Number(dto.quantity),
      reason: dto.reason,
      idempotencyKey: requireIdempotencyKey(key),
    });
    return { transactionId, resultId, holdId: dto.holdId, quantity: dto.quantity };
  }

  @Post('results')
  @RequirePermission('laboratory.create')
  createResult(
    @Actor() actor: AuthenticatedActor,
    @Body() dto: CreateResultDto,
  ) {
    return this.laboratory.createResult(actor, {
      testOrderId: dto.testOrderId,
      testId: dto.testId,
      resultValue: dto.resultValue,
      resultUnit: dto.resultUnit,
      specification: dto.specification,
    });
  }

  @Post('results/:resultId/review')
  @RequirePermission('laboratory.review')
  review(
    @Actor() actor: AuthenticatedActor,
    @Param('resultId') resultId: string,
  ) {
    return this.laboratory.reviewResult(actor, { resultId });
  }
}
