import { SetMetadata } from '@nestjs/common';
export const REQUIRED_PERMISSION = 'sbdma:required-permission';
export const RequirePermission = (code: string) => SetMetadata(REQUIRED_PERMISSION, code);
