import { TotpService } from './totp.service';

describe('TotpService (RFC 4226/6238 known answers)', () => {
  const totp = new TotpService();
  // ASCII seed "12345678901234567890" from the RFC test vectors.
  const secret = TotpService.base32Encode(
    Buffer.from('12345678901234567890', 'utf8'),
  );

  it('encodes the RFC seed to the known base32 form', () => {
    expect(secret).toBe('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
  });

  it('accepts the counter-1 code at T=59s and its ±1 neighbours', () => {
    // Counter 0 = 755224, counter 1 = 287082, counter 2 = 359152.
    expect(totp.verify(secret, '287082', 59)).toBe(true);
    expect(totp.verify(secret, '755224', 59)).toBe(true);
    expect(totp.verify(secret, '359152', 59)).toBe(true);
  });

  it('rejects wrong and malformed codes', () => {
    expect(totp.verify(secret, '000000', 59)).toBe(false);
    expect(totp.verify(secret, '12345', 59)).toBe(false);
    expect(totp.verify(secret, 'abcdef', 59)).toBe(false);
    expect(totp.verify('!!not-base32!!', '287082', 59)).toBe(false);
  });

  it('generates secrets and otpauth urls', () => {
    const generated = totp.generateSecret();
    expect(generated).toMatch(/^[A-Z2-7]{32}$/);
    const url = totp.buildOtpauthUrl(generated, 'user@example.test');
    expect(url.startsWith('otpauth://totp/SBDMA:user%40example.test?secret=')).toBe(true);
    expect(url).toContain('&digits=6&period=30');
  });
});
