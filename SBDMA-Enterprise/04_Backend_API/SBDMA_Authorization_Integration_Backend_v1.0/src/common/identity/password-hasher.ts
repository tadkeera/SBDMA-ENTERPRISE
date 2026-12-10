import { Injectable } from '@nestjs/common';
import { randomBytes, scrypt, timingSafeEqual } from 'crypto';
import { promisify } from 'util';

const scryptAsync = promisify(scrypt) as unknown as (
  password: string,
  salt: Buffer,
  keylen: number,
  options: { N: number; r: number; p: number; maxmem: number },
) => Promise<Buffer>;

export interface PasswordHashParams {
  N: number;
  r: number;
  p: number;
  keylen: number;
}

/** OWASP-aligned scrypt parameters (equivalent approved KDF; Argon2id-ready format). */
export const PASSWORD_HASH_PARAMS: PasswordHashParams = {
  N: 32768,
  r: 8,
  p: 1,
  keylen: 64,
};

const MAXMEM = 128 * 1024 * 1024;

/**
 * Returns a human-readable policy violation or null when acceptable.
 * Policy: at least 12 characters with upper, lower, digit and symbol.
 */
export function validatePasswordPolicy(
  password: string,
  username?: string,
): string | null {
  if (!password || password.length < 12) {
    return 'Password must be at least 12 characters long';
  }
  if (!/[A-Z]/.test(password)) return 'Password must contain an uppercase letter';
  if (!/[a-z]/.test(password)) return 'Password must contain a lowercase letter';
  if (!/[0-9]/.test(password)) return 'Password must contain a digit';
  if (!/[^A-Za-z0-9]/.test(password)) {
    return 'Password must contain a symbol';
  }
  if (username && password.toLowerCase() === username.toLowerCase()) {
    return 'Password must not equal the username';
  }
  return null;
}

/**
 * Salted scrypt password hashing. Stored format:
 * scrypt$N$r$p$<salt-base64>$<derived-base64> — parameters travel with the
 * hash so costs can be raised transparently over time.
 */
@Injectable()
export class PasswordHasher {
  async hash(password: string): Promise<string> {
    const { N, r, p, keylen } = PASSWORD_HASH_PARAMS;
    const salt = randomBytes(16);
    const derived = await scryptAsync(password, salt, keylen, {
      N,
      r,
      p,
      maxmem: MAXMEM,
    });
    return [
      'scrypt',
      String(N),
      String(r),
      String(p),
      salt.toString('base64'),
      derived.toString('base64'),
    ].join('$');
  }

  async verify(password: string, stored: string | null): Promise<boolean> {
    if (!stored) return false;
    const parts = stored.split('$');
    if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
    const N = Number(parts[1]);
    const r = Number(parts[2]);
    const p = Number(parts[3]);
    if (!Number.isInteger(N) || !Number.isInteger(r) || !Number.isInteger(p)) {
      return false;
    }
    let salt: Buffer;
    let expected: Buffer;
    try {
      salt = Buffer.from(parts[4], 'base64');
      expected = Buffer.from(parts[5], 'base64');
    } catch {
      return false;
    }
    if (salt.length === 0 || expected.length === 0) return false;
    let derived: Buffer;
    try {
      derived = await scryptAsync(password, salt, expected.length, {
        N,
        r,
        p,
        maxmem: MAXMEM,
      });
    } catch {
      return false;
    }
    return (
      derived.length === expected.length && timingSafeEqual(derived, expected)
    );
  }

  needsRehash(stored: string | null): boolean {
    if (!stored) return true;
    const parts = stored.split('$');
    if (parts.length !== 6 || parts[0] !== 'scrypt') return true;
    return (
      Number(parts[1]) !== PASSWORD_HASH_PARAMS.N ||
      Number(parts[2]) !== PASSWORD_HASH_PARAMS.r ||
      Number(parts[3]) !== PASSWORD_HASH_PARAMS.p
    );
  }
}
