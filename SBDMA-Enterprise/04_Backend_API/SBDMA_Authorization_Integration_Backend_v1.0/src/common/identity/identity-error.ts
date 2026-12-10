import {
  ForbiddenException,
  HttpException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';

export type IdentityErrorCode =
  | 'AUTHENTICATION_REQUIRED'
  | 'INVALID_TOKEN'
  | 'INVALID_ISSUER'
  | 'INVALID_AUDIENCE'
  | 'TOKEN_EXPIRED'
  | 'INVALID_TOKEN_TYPE'
  | 'ACCOUNT_NOT_LINKED'
  | 'ACCOUNT_DISABLED'
  | 'IDENTITY_PROVIDER_UNAVAILABLE';

export const IDENTITY_ERROR_HTTP_STATUS: Record<IdentityErrorCode, number> = {
  AUTHENTICATION_REQUIRED: 401,
  INVALID_TOKEN: 401,
  INVALID_ISSUER: 401,
  INVALID_AUDIENCE: 401,
  TOKEN_EXPIRED: 401,
  INVALID_TOKEN_TYPE: 401,
  ACCOUNT_NOT_LINKED: 403,
  ACCOUNT_DISABLED: 403,
  IDENTITY_PROVIDER_UNAVAILABLE: 503,
};

export class IdentityError extends Error {
  readonly code: IdentityErrorCode;
  readonly httpStatus: number;

  constructor(code: IdentityErrorCode, message?: string) {
    super(message ?? code);
    this.name = 'IdentityError';
    this.code = code;
    this.httpStatus = IDENTITY_ERROR_HTTP_STATUS[code];
  }

  toHttpException(): HttpException {
    const body = { code: this.code };
    if (this.httpStatus === 401) return new UnauthorizedException(body);
    if (this.httpStatus === 403) return new ForbiddenException(body);
    if (this.httpStatus === 503) return new ServiceUnavailableException(body);
    return new HttpException(body, this.httpStatus);
  }
}
