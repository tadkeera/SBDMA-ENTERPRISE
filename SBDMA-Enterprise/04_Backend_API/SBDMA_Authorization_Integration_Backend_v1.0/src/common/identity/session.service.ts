import { Injectable } from '@nestjs/common';
import { createHash, randomBytes } from 'crypto';
import { QueryResultRow } from 'pg';
import { DatabaseService } from '../database/database.service';
import { IdentityError } from './identity-error';

export type SessionKind = 'FULL' | 'MFA_PENDING';

export interface SessionMeta {
  ipAddress?: string;
  userAgent?: string;
}

export interface CreatedSession {
  token: string;
  sessionId: string;
  userId: string;
  kind: SessionKind;
  expiresAt: Date;
}

interface SessionRow extends QueryResultRow {
  id: string;
  user_id: string;
  kind: string;
  expires_at: Date;
}

/** SHA-256 hex of a raw opaque token; only this digest is ever stored. */
export function hashToken(rawToken: string): string {
  return createHash('sha256').update(rawToken).digest('hex');
}

/**
 * Database-backed opaque sessions (revocable). MFA_PENDING sessions are a
 * short-lived first factor that can only be exchanged at the MFA endpoint;
 * they never authenticate API requests.
 */
@Injectable()
export class SessionService {
  constructor(private readonly db: DatabaseService) {}

  async create(
    userId: string,
    kind: SessionKind,
    ttlMinutes: number,
    meta: SessionMeta = {},
  ): Promise<CreatedSession> {
    const token = randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + ttlMinutes * 60000);
    const result = await this.db.query<SessionRow>(
      `INSERT INTO security.sessions(
         user_id, token_hash, kind, expires_at, ip_address, user_agent)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, user_id, kind, expires_at`,
      [
        userId,
        hashToken(token),
        kind,
        expiresAt,
        meta.ipAddress ?? null,
        meta.userAgent ?? null,
      ],
    );
    const row = result.rows[0];
    return {
      token,
      sessionId: row.id,
      userId: row.user_id,
      kind: kind,
      expiresAt: new Date(row.expires_at),
    };
  }

  async validateFull(token: string): Promise<{ sessionId: string; userId: string }> {
    return this.validateKind(token, 'FULL');
  }

  async validateMfaPending(
    token: string,
  ): Promise<{ sessionId: string; userId: string }> {
    return this.validateKind(token, 'MFA_PENDING');
  }

  private async validateKind(
    token: string,
    expectedKind: SessionKind,
  ): Promise<{ sessionId: string; userId: string }> {
    if (!token?.trim()) {
      throw new IdentityError('INVALID_TOKEN');
    }
    const result = await this.db.query<SessionRow>(
      `SELECT id, user_id, kind, expires_at
         FROM security.sessions
        WHERE token_hash = $1 AND revoked_at IS NULL`,
      [hashToken(token.trim())],
    );
    const row = result.rows[0];
    if (!row || row.kind !== expectedKind) {
      throw new IdentityError('INVALID_TOKEN');
    }
    if (new Date(row.expires_at).getTime() <= Date.now()) {
      throw new IdentityError('TOKEN_EXPIRED');
    }
    return { sessionId: row.id, userId: row.user_id };
  }

  async touch(sessionId: string): Promise<void> {
    await this.db.query(
      'UPDATE security.sessions SET last_seen_at = now() WHERE id = $1',
      [sessionId],
    );
  }

  async revokeByToken(token: string): Promise<void> {
    if (!token?.trim()) return;
    await this.db.query(
      'UPDATE security.sessions SET revoked_at = now() WHERE token_hash = $1 AND revoked_at IS NULL',
      [hashToken(token.trim())],
    );
  }

  async revokeAllForUser(userId: string): Promise<void> {
    await this.db.query(
      'UPDATE security.sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL',
      [userId],
    );
  }

  async revokeAllForUserExcept(
    userId: string,
    keepRawToken?: string,
  ): Promise<void> {
    if (keepRawToken?.trim()) {
      await this.db.query(
        `UPDATE security.sessions SET revoked_at = now()
          WHERE user_id = $1 AND revoked_at IS NULL AND token_hash <> $2`,
        [userId, hashToken(keepRawToken.trim())],
      );
      return;
    }
    await this.revokeAllForUser(userId);
  }
}
