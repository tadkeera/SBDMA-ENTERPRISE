import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import {
  ArrayMinSize,
  IsArray,
  IsDateString,
  IsOptional,
  IsString,
  IsUUID,
} from 'class-validator';
import { Actor, AuthenticatedActor } from '../../common/auth/actor.decorator';
import { RequirePermission } from '../../common/auth/permission.decorator';
import { AuthenticatedOnly } from '../../common/auth/public.decorator';
import { DelegationsService } from '../../common/identity/delegations.service';

export class CreateDelegationDto {
  @IsUUID()
  delegateUserId: string;

  @IsArray()
  @ArrayMinSize(1)
  @IsString({ each: true })
  permissionCodes: string[];

  @IsOptional()
  @IsUUID()
  organizationId?: string;

  @IsOptional()
  @IsUUID()
  facilityId?: string;

  @IsDateString()
  startsAt: string;

  @IsDateString()
  endsAt: string;

  @IsOptional()
  @IsString()
  documentRef?: string;

  @IsOptional()
  @IsString()
  reason?: string;
}

export class RevokeDelegationDto {
  @IsOptional()
  @IsString()
  reason?: string;
}

/**
 * Phase 11 delegation endpoints. Creation/revocation are scoped to the
 * delegator (service-enforced); approval and rejection additionally require
 * security.users.manage at the guard and can never be self-approved.
 */
@Controller('security/delegations')
export class DelegationsController {
  constructor(private readonly delegations: DelegationsService) {}

  @Post()
  @AuthenticatedOnly()
  create(@Actor() actor: AuthenticatedActor, @Body() dto: CreateDelegationDto) {
    return this.delegations.createDelegation(actor, dto);
  }

  @Get()
  @AuthenticatedOnly()
  list(@Actor() actor: AuthenticatedActor, @Query('scope') scope?: string) {
    return this.delegations.listDelegations(actor, scope);
  }

  @Get(':id')
  @AuthenticatedOnly()
  get(@Actor() actor: AuthenticatedActor, @Param('id') id: string) {
    return this.delegations.getDelegation(actor, id);
  }

  @Post(':id/approve')
  @RequirePermission('security.users.manage')
  approve(@Actor() actor: AuthenticatedActor, @Param('id') id: string) {
    return this.delegations.decideDelegation(actor, id, 'ACTIVE');
  }

  @Post(':id/reject')
  @RequirePermission('security.users.manage')
  reject(@Actor() actor: AuthenticatedActor, @Param('id') id: string) {
    return this.delegations.decideDelegation(actor, id, 'REJECTED');
  }

  @Post(':id/revoke')
  @AuthenticatedOnly()
  revoke(
    @Actor() actor: AuthenticatedActor,
    @Param('id') id: string,
    @Body() dto: RevokeDelegationDto,
  ) {
    return this.delegations.revokeDelegation(actor, id, dto?.reason);
  }
}
