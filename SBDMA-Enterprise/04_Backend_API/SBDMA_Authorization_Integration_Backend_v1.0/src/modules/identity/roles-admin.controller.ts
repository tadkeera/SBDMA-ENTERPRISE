import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import {
  IsArray,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
} from 'class-validator';
import { Actor, AuthenticatedActor } from '../../common/auth/actor.decorator';
import { RequirePermission } from '../../common/auth/permission.decorator';
import { RoleAdminService } from '../../common/identity/roles-admin.service';

export class CreateRoleDto {
  @IsString()
  @IsNotEmpty()
  roleCode: string;

  @IsString()
  @IsNotEmpty()
  roleNameAr: string;

  @IsOptional()
  @IsString()
  roleNameEn?: string;

  @IsOptional()
  @IsUUID()
  owningUnitId?: string;
}

export class SetRolePermissionsDto {
  @IsArray()
  @IsString({ each: true })
  permissionCodes: string[];
}

@Controller('security/roles')
export class RolesAdminController {
  constructor(private readonly roleAdmin: RoleAdminService) {}

  @Get()
  @RequirePermission('security.permissions.view')
  list() {
    return this.roleAdmin.listRoles();
  }

  @Post()
  @RequirePermission('security.roles.manage')
  create(@Actor() actor: AuthenticatedActor, @Body() dto: CreateRoleDto) {
    return this.roleAdmin.createRole(actor, {
      roleCode: dto.roleCode,
      roleNameAr: dto.roleNameAr,
      roleNameEn: dto.roleNameEn,
      owningUnitId: dto.owningUnitId,
    });
  }

  @Post(':id/permissions')
  @RequirePermission('security.roles.manage')
  setPermissions(
    @Actor() actor: AuthenticatedActor,
    @Param('id') id: string,
    @Body() dto: SetRolePermissionsDto,
  ) {
    return this.roleAdmin.setRolePermissions(actor, id, dto.permissionCodes);
  }
}

@Controller('security/matrix')
export class MatrixController {
  constructor(private readonly roleAdmin: RoleAdminService) {}

  @Get('screens')
  @RequirePermission('security.permissions.view')
  screens() {
    return this.roleAdmin.getScreens();
  }

  @Get('role-screens/:roleCode')
  @RequirePermission('security.permissions.view')
  roleScreens(@Param('roleCode') roleCode: string) {
    return this.roleAdmin.getRoleScreens(roleCode);
  }

  @Get('versions')
  @RequirePermission('security.permissions.view')
  versions() {
    return this.roleAdmin.getMatrixVersions();
  }
}
