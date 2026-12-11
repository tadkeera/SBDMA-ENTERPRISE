import { Body, Controller, Get, Post, Query } from '@nestjs/common';
import {
  IsDateString,
  IsOptional,
  IsString,
  IsUUID,
} from 'class-validator';
import { Actor, AuthenticatedActor } from '../../common/auth/actor.decorator';
import { RequirePermission } from '../../common/auth/permission.decorator';
import { RegulatoryCommandService } from './regulatory-command.service';

export class CreateDecisionDto {
  @IsString()
  decisionNo: string;

  @IsString()
  decisionType: string;

  @IsString()
  title: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsDateString()
  effectiveFrom?: string;

  @IsOptional()
  @IsDateString()
  effectiveTo?: string;

  @IsOptional()
  @IsUUID()
  documentId?: string;
}

export class CreateRestrictionDto {
  @IsString()
  restrictionType: string;

  @IsString()
  targetSchema: string;

  @IsString()
  targetTable: string;

  @IsUUID()
  targetId: string;

  @IsString()
  reason: string;

  @IsOptional()
  @IsUUID()
  decisionId?: string;

  @IsOptional()
  @IsDateString()
  effectiveFrom?: string;

  @IsOptional()
  @IsDateString()
  effectiveTo?: string;
}

@Controller('regulatory')
export class RegulatoryController {
  constructor(private readonly regulatory: RegulatoryCommandService) {}

  @Get('decisions')
  @RequirePermission('regulatory.view')
  decisions(@Query('status') status?: string, @Query('limit') limit?: string) {
    return this.regulatory.listDecisions(status, Number(limit ?? 100));
  }

  @Post('decisions')
  @RequirePermission('regulatory.create')
  createDecision(
    @Actor() actor: AuthenticatedActor,
    @Body() dto: CreateDecisionDto,
  ) {
    return this.regulatory.createDecision(actor, {
      decisionNo: dto.decisionNo,
      decisionType: dto.decisionType,
      title: dto.title,
      description: dto.description,
      effectiveFrom: dto.effectiveFrom,
      effectiveTo: dto.effectiveTo,
      documentId: dto.documentId,
    });
  }

  @Get('restrictions')
  @RequirePermission('regulatory.view')
  restrictions(
    @Query('targetSchema') targetSchema?: string,
    @Query('targetTable') targetTable?: string,
    @Query('targetId') targetId?: string,
    @Query('limit') limit?: string,
  ) {
    return this.regulatory.listRestrictions(
      { targetSchema, targetTable, targetId },
      Number(limit ?? 100),
    );
  }

  @Post('restrictions')
  @RequirePermission('regulatory.create')
  createRestriction(
    @Actor() actor: AuthenticatedActor,
    @Body() dto: CreateRestrictionDto,
  ) {
    return this.regulatory.createRestriction(actor, {
      restrictionType: dto.restrictionType,
      targetSchema: dto.targetSchema,
      targetTable: dto.targetTable,
      targetId: dto.targetId,
      reason: dto.reason,
      decisionId: dto.decisionId,
      effectiveFrom: dto.effectiveFrom,
      effectiveTo: dto.effectiveTo,
    });
  }
}
