import { IdentityProviderAdapter } from './identity-provider.interface';
import { OidcIdentityProvider } from './oidc-identity-provider';
import { StubIdentityProvider } from './stub-identity-provider';

/**
 * Selects the identity adapter from the environment, fail-closed:
 * - stub only when IDENTITY_STUB_ENABLED=true, a strong secret is set, and
 *   NODE_ENV is not production;
 * - otherwise a fully configured OIDC provider (issuer/audience/JWKS URL)
 *   is required at startup. No provider or endpoint is invented.
 */
export function createIdentityProviderAdapter(
  env: NodeJS.ProcessEnv = process.env,
): IdentityProviderAdapter {
  if (env.IDENTITY_STUB_ENABLED === 'true') {
    if (env.NODE_ENV === 'production') {
      throw new Error(
        'IDENTITY_STUB_ENABLED must not be enabled when NODE_ENV=production',
      );
    }
    const secret = env.IDENTITY_STUB_SECRET ?? '';
    if (secret.length < 16) {
      throw new Error(
        'IDENTITY_STUB_SECRET must be set with at least 16 characters when the stub is enabled',
      );
    }
    return new StubIdentityProvider({
      secret,
      issuer: env.IDENTITY_ISSUER || 'https://identity.local-stub.invalid',
      audience: env.IDENTITY_AUDIENCE || 'sbdma-api',
    });
  }
  const required = ['IDENTITY_ISSUER', 'IDENTITY_AUDIENCE', 'IDENTITY_JWKS_URL'];
  const missing = required.filter((key) => !(env[key] ?? '').trim());
  if (missing.length > 0) {
    throw new Error(
      `Identity provider is not configured; missing ${missing.join(', ')}`,
    );
  }
  return new OidcIdentityProvider({
    issuer: env.IDENTITY_ISSUER as string,
    audience: env.IDENTITY_AUDIENCE as string,
    jwksUrl: env.IDENTITY_JWKS_URL as string,
  });
}
