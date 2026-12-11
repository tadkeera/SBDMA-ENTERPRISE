import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import {
  IsArray,
  IsDateString,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
} from 'class-validator';
import { Actor, AuthenticatedActor } from '../../common/auth/actor.decorator';
import { RequirePermission } from '../../common/auth/permission.decorator';
import { InspectionCommandService } from './inspection-command.service';

export class CreateInspectionDto {
  @IsString()
  inspectionNo: string;

  @IsOptional()
  @IsUUID()
  importerId?: string;

  @IsUUID()
  facilityId: string;

  @IsString()
  inspectionType: string;

  @IsOptional()
  @IsDateString()
  plannedAt?: string;

  @IsOptional()
  @IsUUID()
  leadInspectorId?: string;

  @IsOptional()
  @IsArray()
  @IsUUID('all', { each: true })
  teamStaffIds?: string[];
}

export class CreateViolationDto {
  @IsOptional()
  @IsString()
  violationCode?: string;

  @IsIn(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'])
  severity: string;

  @IsString()
  description: string;

  @IsOptional()
  @IsString()
  legalReference?: string;
}

export class TeamMemberDto {
  @IsUUID()
  staffId: string;

  @IsOptional()
  @IsString()
  teamRole?: string;
}

@Controller('inspection/inspections')
export class InspectionController {
  constructor(private readonly inspections: InspectionCommandService) {}

  @Post()
  @RequirePermission('inspection.create')
  create(@Actor() actor: AuthenticatedActor, @Body() dto: CreateInspectionDto) {
    return this.inspections.createInspection(actor, {
      inspectionNo: dto.inspectionNo,
      importerId: dto.importerId,
      facilityId: dto.facilityId,
      inspectionType: dto.inspectionType,
      plannedAt: dto.plannedAt,
      leadInspectorId: dto.leadInspectorId,
      teamStaffIds: dto.teamStaffIds,
    });
  }

  @Get(':id')
  @RequirePermission('inspection.view')
  get(@Actor() actor: AuthenticatedActor, @Param('id') id: string) {
    return this.inspections.getInspection(actor, id);
  }

  @Post(':id/violations')
  @RequirePermission('inspection.create')
  addViolation(
    @Actor() actor: AuthenticatedActor,
    @Param('id') id: string,
    @Body() dto: CreateViolationDto,
  ) {
    return this.inspections.addViolation(actor, id, {
      violationCode: dto.violationCode,
      severity: dto.severity,
      description: dto.description,
      legalReference: dto.legalReference,
    });
  }

  @Post(':id/complete')
  @RequirePermission('inspection.close')
  complete(@Actor() actor: AuthenticatedActor, @Param('id') id: string) {
    return this.inspections.completeInspection(actor, id);
  }

  @Get()
  @RequirePermission('inspection.view')
  list(
    @Query('status') status?: string,
    @Query('facilityId') facilityId?: string,
    @Query('limit') limit?: string,
  ) {
    return this.inspections.listInspections(status, facilityId, Number(limit ?? 100));
  }

  @Post(':id/start')
  @RequirePermission('inspection.update')
  start(@Actor() actor: AuthenticatedActor, @Param('id') id: string) {
    return this.inspections.startInspection(actor, id);
  }

  @Post(':id/team')
  @RequirePermission('inspection.update')
  addTeamMember(
    @Actor() actor: AuthenticatedActor,
    @Param('id') id: string,
    @Body() dto: TeamMemberDto,
  ) {
    return this.inspections.addTeamMember(actor, id, {
      staffId: dto.staffId,
      teamRole: dto.teamRole,
    });
  }
}
