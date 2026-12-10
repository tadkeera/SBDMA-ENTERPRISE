export interface LinkedAccount {
  userId: string;
  staffId: string;
  isActive: boolean;
  permissions: string[];
  identityId: string;
}

export interface AccountLinker {
  /** Returns the active local user linked to (issuer, subject) or null. */
  findActiveUser(issuer: string, subject: string): Promise<LinkedAccount | null>;
  /** Updates last-seen; never creates an account automatically (no JIT). */
  touchLastSeen(identityId: string): Promise<void>;
}
