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
  | 'IDENTITY_PROVIDER_UNAVAILABLE'
  | 'INVALID_CREDENTIALS'
  | 'ACCOUNT_LOCKED'
  | 'INVALID_MFA_CODE'
  | 'WEAK_PASSWORD';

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
  INVALID_CREDENTIALS: 401,
  ACCOUNT_LOCKED: 403,
  INVALID_MFA_CODE: 401,
  WEAK_PASSWORD: 400,
};

/**
 * Coded authentication failure. Extends HttpException so Nest renders the
 * correct status and body ({ code }) wherever it is thrown (middleware or
 * controllers). Messages/codes never carry token or password details.
 */
export class IdentityError extends HttpException {
  readonly code: IdentityErrorCode;
  readonly httpStatus: number;

  constructor(code: IdentityErrorCode, message?: string) {
    super({ code }, IDENTITY_ERROR_HTTP_STATUS[code]);
    this.name = 'IdentityError';
    this.code = code;
    this.httpStatus = IDENTITY_ERROR_HTTP_STATUS[code];
    if (message) {
      this.message = message;
    }
  }

  toHttpException(): HttpException {
    if (this.httpStatus === 401) return new UnauthorizedException({ code: this.code });
    if (this.httpStatus === 403) return new ForbiddenException({ code: this.code });
    if (this.httpStatus === 503)
      return new ServiceUnavailableException({ code: this.code });
    return this;
  }
}
