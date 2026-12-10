export interface VerifiedIdentity {
  /** Exact match with the approved issuer. */
  issuer: string;
  /** Stable provider subject; never reassigned. */
  subject: string;
  /** Display only; never used for authorization. */
  displayName?: string;
  /** Never used as a linking key. */
  email?: string;
  /** Unix seconds. */
  tokenExpiresAt: number;
  issuedAt?: number;
  audience: string;
  tokenType: 'access' | 'id';
  /** Raw claims for verification purposes only. */
  claims: Record<string, unknown>;
}

export interface IdentityProviderAdapter {
  /** Verifies a token and returns a verified identity or throws IdentityError. */
  verifyToken(rawToken: string): Promise<VerifiedIdentity>;
  /** Required for local testing only; never enabled in production. */
  readonly isStub: boolean;
}
