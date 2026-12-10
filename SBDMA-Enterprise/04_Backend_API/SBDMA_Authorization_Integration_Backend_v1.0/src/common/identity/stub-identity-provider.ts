import { SignJWT, jwtVerify } from 'jose';
import { IdentityError } from './identity-error';
import {
  IdentityProviderAdapter,
  VerifiedIdentity,
} from './identity-provider.interface';

export interface StubIdentityProviderConfig {
  secret: string;
  issuer: string;
  audience: string;
}

export interface StubTokenOptions {
  subject: string;
  tokenType?: string;
  issuer?: string;
  audience?: string;
  expiresInSeconds?: number;
  displayName?: string;
}

/**
 * Local-only HS256 stub (contract section 10). Enabled explicitly and never in
 * production. issueToken exists so tests and local development can mint tokens
 * for synthetic linked users; it must never be reachable from a route.
 */
export class StubIdentityProvider implements IdentityProviderAdapter {
  readonly isStub = true;
  private readonly key: Uint8Array;

  constructor(private readonly config: StubIdentityProviderConfig) {
    if (!config.secret || config.secret.length < 16) {
      throw new Error('IDENTITY_STUB_SECRET must be set with at least 16 characters');
    }
    this.key = new TextEncoder().encode(config.secret);
  }

  async issueToken(options: StubTokenOptions): Promise<string> {
    const expiresInSeconds = options.expiresInSeconds ?? 600;
    const jwt = new SignJWT({
      token_type: options.tokenType ?? 'access',
      ...(options.displayName ? { name: options.displayName } : {}),
    })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(options.subject)
      .setIssuer(options.issuer ?? this.config.issuer)
      .setAudience(options.audience ?? this.config.audience)
      .setIssuedAt()
      .setExpirationTime(Math.floor(Date.now() / 1000) + expiresInSeconds);
    return jwt.sign(this.key);
  }

  async verifyToken(rawToken: string): Promise<VerifiedIdentity> {
    const token = rawToken?.trim() ?? '';
    if (!token) {
      throw new IdentityError('AUTHENTICATION_REQUIRED');
    }
    let payload: Record<string, unknown>;
    try {
      const verified = await jwtVerify(token, this.key, { clockTolerance: '5s' });
      payload = verified.payload as Record<string, unknown>;
    } catch (error) {
      const code = (error as { code?: string } | null)?.code;
      if (code === 'ERR_JWT_EXPIRED') {
        throw new IdentityError('TOKEN_EXPIRED');
      }
      throw new IdentityError('INVALID_TOKEN');
    }
    if (payload.iss !== this.config.issuer) {
      throw new IdentityError('INVALID_ISSUER');
    }
    const aud = payload.aud;
    const audienceOk = Array.isArray(aud)
      ? aud.includes(this.config.audience)
      : aud === this.config.audience;
    if (!audienceOk) {
      throw new IdentityError('INVALID_AUDIENCE');
    }
    if (payload.token_type !== 'access') {
      throw new IdentityError('INVALID_TOKEN_TYPE');
    }
    const subject = typeof payload.sub === 'string' ? payload.sub : '';
    if (!subject) {
      throw new IdentityError('INVALID_TOKEN');
    }
    return {
      issuer: this.config.issuer,
      subject,
      displayName: typeof payload.name === 'string' ? payload.name : undefined,
      tokenExpiresAt: typeof payload.exp === 'number' ? payload.exp : 0,
      issuedAt: typeof payload.iat === 'number' ? payload.iat : undefined,
      audience: this.config.audience,
      tokenType: 'access',
      claims: payload,
    };
  }
}
