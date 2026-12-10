import { randomBytes } from 'crypto';
import { IdentityError } from './identity-error';
import { StubIdentityProvider } from './stub-identity-provider';

const provider = new StubIdentityProvider({
  secret: randomBytes(32).toString('hex'),
  issuer: 'https://issuer.test',
  audience: 'sbdma-api',
});

async function expectCode(
  promise: Promise<unknown>,
  code: string,
): Promise<void> {
  try {
    await promise;
    throw new Error(`expected IdentityError ${code}`);
  } catch (error) {
    expect(error).toBeInstanceOf(IdentityError);
    expect((error as IdentityError).code).toBe(code);
  }
}

describe('StubIdentityProvider', () => {
  it('verifies a valid access token', async () => {
    const token = await provider.issueToken({ subject: 'subject-1' });
    const identity = await provider.verifyToken(token);
    expect(identity.subject).toBe('subject-1');
    expect(identity.issuer).toBe('https://issuer.test');
    expect(identity.audience).toBe('sbdma-api');
    expect(identity.tokenType).toBe('access');
    expect(provider.isStub).toBe(true);
  });

  it('I-02: rejects a token with a tampered signature', async () => {
    const token = await provider.issueToken({ subject: 'subject-1' });
    const parts = token.split('.');
    const sig = parts[2];
    const flipped = sig.slice(0, 4) + (sig[4] === 'A' ? 'B' : 'A') + sig.slice(5);
    await expectCode(
      provider.verifyToken(`${parts[0]}.${parts[1]}.${flipped}`),
      'INVALID_TOKEN',
    );
  });

  it('I-03: rejects an expired token', async () => {
    const token = await provider.issueToken({
      subject: 'subject-1',
      expiresInSeconds: -60,
    });
    await expectCode(provider.verifyToken(token), 'TOKEN_EXPIRED');
  });

  it('I-04: rejects a token from a different issuer', async () => {
    const token = await provider.issueToken({
      subject: 'subject-1',
      issuer: 'https://other-issuer.test',
    });
    await expectCode(provider.verifyToken(token), 'INVALID_ISSUER');
  });

  it('I-05: rejects a token for a different audience', async () => {
    const token = await provider.issueToken({
      subject: 'subject-1',
      audience: 'other-api',
    });
    await expectCode(provider.verifyToken(token), 'INVALID_AUDIENCE');
  });

  it('I-06: rejects an id token instead of an access token', async () => {
    const token = await provider.issueToken({
      subject: 'subject-1',
      tokenType: 'id',
    });
    await expectCode(provider.verifyToken(token), 'INVALID_TOKEN_TYPE');
  });
});
