import { Body, Controller, Headers, Post, Req } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Request } from 'express';
import {
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
} from 'class-validator';
import { Actor, AuthenticatedActor } from '../../common/auth/actor.decorator';
import {
  AuthenticatedOnly,
  Public,
} from '../../common/auth/public.decorator';
import { AuthService } from '../../common/identity/auth.service';
import { SessionMeta } from '../../common/identity/session.service';

export class LoginDto {
  @IsString()
  @IsNotEmpty()
  username: string;

  @IsString()
  @IsNotEmpty()
  password: string;

  @IsOptional()
  @IsString()
  mfaCode?: string;
}

export class CompleteMfaDto {
  @IsString()
  @IsNotEmpty()
  mfaToken: string;

  @IsString()
  @IsNotEmpty()
  code: string;
}

export class ChangePasswordDto {
  @IsString()
  @IsNotEmpty()
  currentPassword: string;

  @IsString()
  @IsNotEmpty()
  newPassword: string;
}

export class RedeemResetDto {
  @IsString()
  @IsNotEmpty()
  token: string;

  @IsString()
  @IsNotEmpty()
  newPassword: string;
}

export class BootstrapAdminDto {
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
  password: string;
}

export class MfaCodeDto {
  @IsString()
  @IsNotEmpty()
  code: string;
}

export class DisableMfaDto {
  @IsString()
  @IsNotEmpty()
  password: string;

  @IsString()
  @IsNotEmpty()
  code: string;
}

function metaOf(req: Request): SessionMeta {
  return {
    ipAddress: req.ip,
    userAgent: req.headers['user-agent'],
  };
}

function bearerOf(req: Request): string | undefined {
  const header = req.headers.authorization;
  if (!header) return undefined;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match?.[1]?.trim();
}

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('login')
  login(@Body() dto: LoginDto, @Req() req: Request) {
    return this.auth.login(dto.username, dto.password, metaOf(req), dto.mfaCode);
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('login/mfa')
  completeMfa(@Body() dto: CompleteMfaDto, @Req() req: Request) {
    return this.auth.completeMfa(dto.mfaToken, dto.code, metaOf(req));
  }

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('password-reset/redeem')
  redeemReset(@Body() dto: RedeemResetDto) {
    return this.auth.redeemPasswordReset(dto.token, dto.newPassword);
  }

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('bootstrap-admin')
  bootstrapAdmin(
    @Body() dto: BootstrapAdminDto,
    @Headers('x-bootstrap-token') bootstrapToken?: string,
  ) {
    return this.auth.bootstrapAdmin(bootstrapToken, dto);
  }

  @AuthenticatedOnly()
  @Post('logout')
  logout(@Req() req: Request) {
    return this.auth.logout(bearerOf(req) ?? '').then(() => ({ loggedOut: true }));
  }

  @AuthenticatedOnly()
  @Post('change-password')
  changePassword(
    @Actor() actor: AuthenticatedActor,
    @Body() dto: ChangePasswordDto,
    @Req() req: Request,
  ) {
    return this.auth
      .changePassword(actor.userId, dto.currentPassword, dto.newPassword, bearerOf(req))
      .then(() => ({ changed: true }));
  }

  @AuthenticatedOnly()
  @Post('mfa/enroll')
  enrollMfa(@Actor() actor: AuthenticatedActor) {
    return this.auth.enrollMfa(actor.userId);
  }

  @AuthenticatedOnly()
  @Post('mfa/confirm')
  confirmMfa(@Actor() actor: AuthenticatedActor, @Body() dto: MfaCodeDto) {
    return this.auth.confirmMfa(actor.userId, dto.code).then(() => ({ mfaEnabled: true }));
  }

  @AuthenticatedOnly()
  @Post('mfa/disable')
  disableMfa(@Actor() actor: AuthenticatedActor, @Body() dto: DisableMfaDto) {
    return this.auth
      .disableMfa(actor.userId, dto.password, dto.code)
      .then(() => ({ mfaEnabled: false }));
  }
}
