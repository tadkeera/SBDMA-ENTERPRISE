import { createIdentityProviderAdapter } from './identity-provider.factory';

describe('createIdentityProviderAdapter (fail-closed selection)', () => {
  it('refuses the stub in production', () => {
    expect(() =>
      createIdentityProviderAdapter({
        NODE_ENV: 'production',
        IDENTITY_STUB_ENABLED: 'true',
        IDENTITY_STUB_SECRET: 'x'.repeat(20),
      } as NodeJS.ProcessEnv),
    ).toThrow(/production/);
  });

  it('refuses the stub without a sufficiently long secret', () => {
    expect(() =>
      createIdentityProviderAdapter({
        NODE_ENV: 'development',
        IDENTITY_STUB_ENABLED: 'true',
        IDENTITY_STUB_SECRET: 'short',
      } as NodeJS.ProcessEnv),
    ).toThrow(/IDENTITY_STUB_SECRET/);
  });

  it('refuses startup without a configured real provider', () => {
    expect(() =>
      createIdentityProviderAdapter({} as NodeJS.ProcessEnv),
    ).toThrow(/not configured/);
  });

  it('selects the stub only when explicitly enabled in development', () => {
    const adapter = createIdentityProviderAdapter({
      NODE_ENV: 'development',
      IDENTITY_STUB_ENABLED: 'true',
      IDENTITY_STUB_SECRET: 'x'.repeat(20),
    } as NodeJS.ProcessEnv);
    expect(adapter.isStub).toBe(true);
  });

  it('selects the OIDC adapter when fully configured', () => {
    const adapter = createIdentityProviderAdapter({
      IDENTITY_ISSUER: 'https://issuer.test',
      IDENTITY_AUDIENCE: 'sbdma-api',
      IDENTITY_JWKS_URL: 'https://issuer.test/.well-known/jwks.json',
    } as NodeJS.ProcessEnv);
    expect(adapter.isStub).toBe(false);
  });
});
