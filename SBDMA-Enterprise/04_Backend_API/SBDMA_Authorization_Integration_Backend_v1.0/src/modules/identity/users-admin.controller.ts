import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { Type } from 'class-transformer';
import {
  IsArray,
  IsDateString,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  ValidateNested,
} from 'class-validator';
import { Actor, AuthenticatedActor } from '../../common/auth/actor.decorator';
import { RequirePermission } from '../../common/auth/permission.decorator';
import { AuthService } from '../../common/identity/auth.service';
import {
  RoleAssignmentInput,
  UserAdminService,
} from '../../common/identity/user-admin.service';

export class AssignmentDto {
  @IsUUID()
  roleId: string;

  @IsOptional()
  @IsUUID()
  organizationId?: string;

  @IsOptional()
  @IsUUID()
  organizationalUnitId?: string;

  @IsOptional()
  @IsUUID()
  facilityId?: string;

  @IsOptional()
  @IsDateString()
  effectiveFrom?: string;

  @IsOptional()
  @IsDateString()
  effectiveTo?: string;

  @IsOptional()
  @IsString()
  grantReason?: string;
}

export class CreateUserDto {
  @IsString()
  @IsNotEmpty()
  username: string;

  @IsString()
  @IsNotEmpty()
  displayName: string;

  @IsUUID()
  staffId: string;

  @IsString()
  @IsNotEmpty()
  initialPassword: string;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => AssignmentDto)
  assignments?: AssignmentDto[];
}

export class RevokeRoleDto {
  @IsUUID()
  roleId: string;

  @IsOptional()
  @IsUUID()
  organizationId?: string;

  @IsOptional()
  @IsUUID()
  organizationalUnitId?: string;

  @IsOptional()
  @IsUUID()
  facilityId?: string;
}

export class SetAccountStatusDto {
  @IsIn(['ACTIVE', 'SUSPENDED', 'DEACTIVATED'])
  status: 'ACTIVE' | 'SUSPENDED' | 'DEACTIVATED';

  @IsOptional()
  @IsString()
  reason?: string;
}

function toAssignments(dtos?: AssignmentDto[]): RoleAssignmentInput[] {
  return (dtos ?? []).map((d) => ({
    roleId: d.roleId,
    organizationId: d.organizationId,
    organizationalUnitId: d.organizationalUnitId,
    facilityId: d.facilityId,
    effectiveFrom: d.effectiveFrom,
    effectiveTo: d.effectiveTo,
    grantReason: d.grantReason,
  }));
}

@Controller('security/users')
@RequirePermission('security.users.manage')
export class UsersAdminController {
  constructor(
    private readonly userAdmin: UserAdminService,
    private readonly auth: AuthService,
  ) {}

  @Post()
  create(@Actor() actor: AuthenticatedActor, @Body() dto: CreateUserDto) {
    return this.userAdmin.createUser(actor, {
      username: dto.username,
      displayName: dto.displayName,
      staffId: dto.staffId,
      initialPassword: dto.initialPassword,
      assignments: toAssignments(dto.assignments),
    });
  }

  @Get()
  list(
    @Query('search') search?: string,
    @Query('status') status?: string,
    @Query('limit') limit?: string,
  ) {
    return this.userAdmin.listUsers(search ?? '', status ?? '', Number(limit ?? 100));
  }

  @Get(':id/effective-permissions')
  effectivePermissions(@Param('id') id: string) {
    return this.userAdmin.getEffectivePermissions(id);
  }

  @Post(':id/roles')
  assignRoles(
    @Actor() actor: AuthenticatedActor,
    @Param('id') id: string,
    @Body() body: { assignments: AssignmentDto[] },
  ) {
    return this.userAdmin.assignRoles(actor, id, toAssignments(body.assignments));
  }

  @Post(':id/roles/revoke')
  revokeRole(
    @Actor() actor: AuthenticatedActor,
    @Param('id') id: string,
    @Body() dto: RevokeRoleDto,
  ) {
    return this.userAdmin.revokeRole(actor, id, {
      roleId: dto.roleId,
      organizationId: dto.organizationId,
      organizationalUnitId: dto.organizationalUnitId,
      facilityId: dto.facilityId,
    });
  }

  @Patch(':id/status')
  setStatus(
    @Actor() actor: AuthenticatedActor,
    @Param('id') id: string,
    @Body() dto: SetAccountStatusDto,
  ) {
    return this.userAdmin.setAccountStatus(actor, id, dto.status, dto.reason);
  }

  @Post(':id/password-reset')
  issuePasswordReset(@Actor() actor: AuthenticatedActor, @Param('id') id: string) {
    return this.auth.requestPasswordReset(actor.userId, id);
  }
}
