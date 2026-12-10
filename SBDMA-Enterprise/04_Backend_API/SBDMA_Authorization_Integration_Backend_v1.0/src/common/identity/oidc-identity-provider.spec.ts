import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import { IdentityError } from './identity-error';
import { KeyResolver, OidcIdentityProvider } from './oidc-identity-provider';

const config = {
  issuer: 'https://issuer.test',
  audience: 'sbdma-api',
  jwksUrl: 'https://issuer.test/.well-known/jwks.json',
};

async function setupKeys() {
  const { publicKey, privateKey } = await generateKeyPair('RS256');
  const jwk = await exportJWK(publicKey);
  const localSet = createLocalJWKSet({
    keys: [{ ...jwk, kid: 'test-key-1', alg: 'RS256', use: 'sig' }],
  });
  const sign = (overrides: {
    issuer?: string;
    audience?: string;
  } = {}) =>
    new SignJWT({ token_type: 'access' })
      .setProtectedHeader({ alg: 'RS256', kid: 'test-key-1' })
      .setSubject('subject-1')
      .setIssuer(overrides.issuer ?? config.issuer)
      .setAudience(overrides.audience ?? config.audience)
      .setIssuedAt()
      .setExpirationTime('10m')
      .sign(privateKey);
  return { localSet, sign };
}

describe('OidcIdentityProvider', () => {
  it('verifies an RS256 token against the local JWKS', async () => {
    const { localSet, sign } = await setupKeys();
    const provider = new OidcIdentityProvider(config, localSet as never);
    const identity = await provider.verifyToken(await sign());
    expect(identity.subject).toBe('subject-1');
    expect(provider.isStub).toBe(false);
  });

  it('rejects a wrong issuer with INVALID_ISSUER', async () => {
    const { localSet, sign } = await setupKeys();
    const provider = new OidcIdentityProvider(config, localSet as never);
    await expect(
      provider.verifyToken(await sign({ issuer: 'https://evil.test' })),
    ).rejects.toMatchObject({ code: 'INVALID_ISSUER' });
  });

  it('I-13: maps JWKS unavailability to 503 without bypassing verification', async () => {
    const failingResolver = (async () => {
      throw new Error('fetch failed: network unavailable');
    }) as unknown as KeyResolver;
    const provider = new OidcIdentityProvider(config, failingResolver);
    let caught: unknown;
    try {
      await provider.verifyToken('any.token.value');
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeInstanceOf(IdentityError);
    expect((caught as IdentityError).code).toBe(
      'IDENTITY_PROVIDER_UNAVAILABLE',
    );
    expect((caught as IdentityError).httpStatus).toBe(503);
  });
});
