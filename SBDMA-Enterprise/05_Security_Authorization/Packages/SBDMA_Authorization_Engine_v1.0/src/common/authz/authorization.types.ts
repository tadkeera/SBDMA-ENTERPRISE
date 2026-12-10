import { PoolClient } from 'pg';

export interface AuthorizationActor {
  /** Derived only from the validated local session; never from request body. */
  userId: string;
  requestId: string;
  facilityId?: string;
}

/** Must be loaded from the target record by a server-side resolver. */
export interface AuthorizationResource {
  organizationId?: string;
  organizationalUnitId?: string;
  facilityId?: string;
  entitySchema: string;
  entityTable: string;
  entityId: string;
}

export interface AuthorizationDecision {
  allowed: boolean;
  reasonCode: string;
  permissionCode: string;
}

export type AuthorizationTransaction = PoolClient;
