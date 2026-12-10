import { PasswordHasher, validatePasswordPolicy } from './password-hasher';

describe('PasswordHasher (scrypt)', () => {
  const hasher = new PasswordHasher();

  it('hashes with embedded params and verifies the correct password', async () => {
    const stored = await hasher.hash('Correct-Horse-1!');
    expect(stored.startsWith('scrypt$32768$8$1$')).toBe(true);
    await expect(hasher.verify('Correct-Horse-1!', stored)).resolves.toBe(true);
    await expect(hasher.verify('Wrong-Horse-1!', stored)).resolves.toBe(false);
  });

  it('rejects malformed stored hashes without throwing', async () => {
    await expect(hasher.verify('whatever', null)).resolves.toBe(false);
    await expect(hasher.verify('whatever', 'plaintext-password')).resolves.toBe(false);
    await expect(hasher.verify('whatever', 'scrypt$abc$8$1$AA==$AA==')).resolves.toBe(false);
  });

  it('flags legacy parameters for rehash', async () => {
    const stored = await hasher.hash('Correct-Horse-1!');
    expect(hasher.needsRehash(stored)).toBe(false);
    expect(hasher.needsRehash('scrypt$16384$8$1$c2FsdA==$aGFzaA==')).toBe(true);
    expect(hasher.needsRehash(null)).toBe(true);
  });

  it('enforces the password policy', () => {
    expect(validatePasswordPolicy('short1!A')).not.toBeNull();
    expect(validatePasswordPolicy('alllowercase1!')).not.toBeNull();
    expect(validatePasswordPolicy('ALLUPPERCASE1!')).not.toBeNull();
    expect(validatePasswordPolicy('NoDigitsHere!!')).not.toBeNull();
    expect(validatePasswordPolicy('Correct-Horse-1!')).toBeNull();
    expect(validatePasswordPolicy('Phase4_active', 'phase4_active')).not.toBeNull();
  });
});
