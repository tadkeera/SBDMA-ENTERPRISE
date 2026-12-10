import { createRemoteJWKSet, decodeProtectedHeader, jwtVerify } from 'jose';
import { IdentityError } from './identity-error';
import {
  IdentityProviderAdapter,
  VerifiedIdentity,
} from './identity-provider.interface';

export interface OidcIdentityProviderConfig {
  issuer: string;
  audience: string;
  jwksUrl: string;
}

export type KeyResolver = Parameters<typeof jwtVerify>[1];

/**
 * Real-provider adapter skeleton (contract sections 3-6). Keys are fetched
 * from the configured JWKS endpoint only; any fetch failure denies access
 * with IDENTITY_PROVIDER_UNAVAILABLE and never falls back to acceptance.
 * A key resolver may be injected for tests.
 */
export class OidcIdentityProvider implements IdentityProviderAdapter {
  readonly isStub = false;
  private readonly resolver: KeyResolver;

  constructor(
    private readonly config: OidcIdentityProviderConfig,
    keyResolver?: KeyResolver,
  ) {
    this.resolver =
      keyResolver ?? (createRemoteJWKSet(new URL(config.jwksUrl)) as KeyResolver);
  }

  async verifyToken(rawToken: string): Promise<VerifiedIdentity> {
    const token = rawToken?.trim() ?? '';
    if (!token) {
      throw new IdentityError('AUTHENTICATION_REQUIRED');
    }
    let payload: Record<string, unknown>;
    let key: unknown;
    try {
      const header = decodeProtectedHeader(token);
      const resolveKey = this.resolver as (
        protectedHeader: unknown,
        jwtToken: string,
      ) => Promise<unknown> | unknown;
      key = await resolveKey(header, token);
    } catch (error) {
      const code = (error as { code?: string } | null)?.code ?? '';
      if (code === 'ERR_JWKS_NO_MATCHING_KEY') {
        throw new IdentityError('INVALID_TOKEN');
      }
      if (code.startsWith('ERR_JWT') || code.startsWith('ERR_JWS')) {
        throw new IdentityError('INVALID_TOKEN');
      }
      // Key resolution itself failed (e.g. JWKS fetch): deny as unavailable.
      throw new IdentityError('IDENTITY_PROVIDER_UNAVAILABLE');
    }
    try {
      const verified = await jwtVerify(token, key as KeyResolver, {
        issuer: this.config.issuer,
        audience: this.config.audience,
        clockTolerance: '5s',
      });
      payload = verified.payload as Record<string, unknown>;
    } catch (error) {
      throw OidcIdentityProvider.mapError(error);
    }
    // Provider access tokens may omit token_type; reject only explicit id tokens.
    if (payload.token_type !== undefined && payload.token_type !== 'access') {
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
      email: typeof payload.email === 'string' ? payload.email : undefined,
      tokenExpiresAt: typeof payload.exp === 'number' ? payload.exp : 0,
      issuedAt: typeof payload.iat === 'number' ? payload.iat : undefined,
      audience: this.config.audience,
      tokenType: 'access',
      claims: payload,
    };
  }

  private static mapError(error: unknown): IdentityError {
    const err = error as { code?: string; claim?: string; message?: string } | null;
    const code = err?.code ?? '';
    if (code === 'ERR_JWT_EXPIRED') {
      return new IdentityError('TOKEN_EXPIRED');
    }
    if (code === 'ERR_JWT_CLAIM_VALIDATION_FAILED') {
      if (err?.claim === 'iss') return new IdentityError('INVALID_ISSUER');
      if (err?.claim === 'aud') return new IdentityError('INVALID_AUDIENCE');
      return new IdentityError('INVALID_TOKEN');
    }
    if (code.startsWith('ERR_JWKS')) {
      return new IdentityError('IDENTITY_PROVIDER_UNAVAILABLE');
    }
    const message = err?.message ?? '';
    if (/fetch|network|econn|enotfound|getaddrinfo|timeout|unavailable/i.test(message)) {
      return new IdentityError('IDENTITY_PROVIDER_UNAVAILABLE');
    }
    return new IdentityError('INVALID_TOKEN');
  }
}
