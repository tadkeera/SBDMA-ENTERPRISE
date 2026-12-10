import { Injectable } from '@nestjs/common';
import { createHmac, randomBytes, timingSafeEqual } from 'crypto';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

/**
 * Minimal RFC 4226/6238 TOTP (SHA-1, 6 digits, 30-second step, ±1 window).
 * Secrets are generated and encrypted by the caller; this service never
 * persists anything itself.
 */
@Injectable()
export class TotpService {
  generateSecret(): string {
    return TotpService.base32Encode(randomBytes(20));
  }

  buildOtpauthUrl(secret: string, accountName: string, issuer = 'SBDMA'): string {
    const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(accountName)}`;
    return `otpauth://totp/${label}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&digits=6&period=30`;
  }

  verify(
    secretBase32: string,
    code: string,
    nowSeconds: number = Math.floor(Date.now() / 1000),
  ): boolean {
    if (!/^[0-9]{6}$/.test(code)) return false;
    let secret: Buffer;
    try {
      secret = TotpService.base32Decode(secretBase32);
    } catch {
      return false;
    }
    if (secret.length === 0) return false;
    const counter = Math.floor(nowSeconds / 30);
    const candidate = Buffer.from(code, 'utf8');
    for (const delta of [-1, 0, 1]) {
      const expected = Buffer.from(this.hotp(secret, counter + delta), 'utf8');
      if (
        expected.length === candidate.length &&
        timingSafeEqual(expected, candidate)
      ) {
        return true;
      }
    }
    return false;
  }

  private hotp(secret: Buffer, counter: number): string {
    const message = Buffer.alloc(8);
    message.writeBigUInt64BE(BigInt(counter));
    const digest = createHmac('sha1', secret).update(message).digest();
    const offset = digest[digest.length - 1] & 0x0f;
    const binary =
      ((digest[offset] & 0x7f) << 24) |
      ((digest[offset + 1] & 0xff) << 16) |
      ((digest[offset + 2] & 0xff) << 8) |
      (digest[offset + 3] & 0xff);
    return String(binary % 1000000).padStart(6, '0');
  }

  static base32Encode(buffer: Buffer): string {
    let bits = 0;
    let value = 0;
    let output = '';
    for (const byte of buffer) {
      value = (value << 8) | byte;
      bits += 8;
      while (bits >= 5) {
        output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
        bits -= 5;
      }
    }
    if (bits > 0) {
      output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
    }
    return output;
  }

  static base32Decode(input: string): Buffer {
    const normalized = input.replace(/[\s-]/g, '').toUpperCase();
    let bits = 0;
    let value = 0;
    const bytes: number[] = [];
    for (const char of normalized) {
      const index = BASE32_ALPHABET.indexOf(char);
      if (index === -1) throw new Error('Invalid base32 character');
      value = (value << 5) | index;
      bits += 5;
      if (bits >= 8) {
        bytes.push((value >>> (bits - 8)) & 0xff);
        bits -= 8;
      }
    }
    return Buffer.from(bytes);
  }
}
