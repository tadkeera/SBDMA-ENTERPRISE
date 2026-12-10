import { SetMetadata } from '@nestjs/common';
export const REQUIRED_PERMISSION = 'sbdma:required-permission';
export const RequirePermission = (permissionCode: string) =>
  SetMetadata(REQUIRED_PERMISSION, permissionCode);
