import { Body, Controller, Get, Post, Query } from '@nestjs/common';
import {
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
} from 'class-validator';
import { Actor, AuthenticatedActor } from '../../common/auth/actor.decorator';
import { RequirePermission } from '../../common/auth/permission.decorator';
import { ComplaintsCommandService } from './complaints-command.service';

export class CreateComplaintDto {
  @IsString()
  complaintNo: string;

  @IsOptional()
  @IsString()
  channel?: string;

  @IsOptional()
  @IsString()
  complainantName?: string;

  @IsOptional()
  @IsString()
  complainantContact?: string;

  @IsString()
  subject: string;

  @IsString()
  description: string;

  @IsOptional()
  @IsUUID()
  relatedImporterId?: string;

  @IsOptional()
  @IsUUID()
  relatedProductId?: string;

  @IsOptional()
  @IsIn(['LOW', 'NORMAL', 'HIGH', 'URGENT'])
  priority?: string;
}

@Controller('complaints/cases')
export class ComplaintsController {
  constructor(private readonly complaints: ComplaintsCommandService) {}

  @Post()
  @RequirePermission('complaints.create')
  create(@Actor() actor: AuthenticatedActor, @Body() dto: CreateComplaintDto) {
    return this.complaints.createCase(actor, {
      complaintNo: dto.complaintNo,
      channel: dto.channel,
      complainantName: dto.complainantName,
      complainantContact: dto.complainantContact,
      subject: dto.subject,
      description: dto.description,
      relatedImporterId: dto.relatedImporterId,
      relatedProductId: dto.relatedProductId,
      priority: dto.priority,
    });
  }

  @Get()
  @RequirePermission('complaints.view')
  list(@Query('status') status?: string, @Query('limit') limit?: string) {
    return this.complaints.listCases(status, Number(limit ?? 100));
  }
}
