import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { AuthenticatedActor } from '../auth/actor.decorator';
import { DatabaseService } from '../database/database.service';
import { DelegationsService } from './delegations.service';

const DELEGATOR = 'delegator-1';
const DELEGATE = 'delegate-1';
const ADMIN = 'admin-1';

function actor(userId: string, permissions: string[] = []): AuthenticatedActor {
  return { userId, staffId: 'staff-1', requestId: 'req-1', permissions };
}

interface MockDb {
  query: jest.Mock;
  withActorTransaction: jest.Mock;
}

function mockDb(held: string[], delegationRow?: Record<string, unknown>): MockDb {
  const client = {
    query: jest.fn(async () => ({ rows: [{ id: 'delegation-1' }] })),
  };
  return {
    query: jest.fn(async (sql: string) => {
      if (sql.includes('FROM core.app_users')) {
        return { rows: [{ id: DELEGATE }] };
      }
      if (sql.includes('permission_code')) {
        return { rows: held.map((permission_code) => ({ permission_code })) };
      }
      if (sql.includes('FROM security.delegations')) {
        return { rows: delegationRow ? [delegationRow] : [] };
      }
      return { rows: [] };
    }),
    withActorTransaction: jest.fn(async (_a: unknown, fn: (c: typeof client) => Promise<void>) => {
      await fn(client);
    }),
  };
}

function service(db: MockDb): DelegationsService {
  return new DelegationsService(db as unknown as DatabaseService);
}

const baseInput = {
  delegateUserId: DELEGATE,
  permissionCodes: ['workflow.approvals.decide'],
  startsAt: '2026-12-13T00:00:00.000Z',
  endsAt: '2026-12-20T00:00:00.000Z',
};

const delegatorRow = {
  id: 'delegation-1',
  delegator_user_id: DELEGATOR,
  delegate_user_id: DELEGATE,
  permission_codes: ['workflow.approvals.decide'],
  organization_id: null,
  facility_id: null,
  starts_at: '2026-12-13T00:00:00.000Z',
  ends_at: '2026-12-20T00:00:00.000Z',
  status: 'PENDING_APPROVAL',
  document_ref: null,
  reason: null,
  approved_by: null,
  approved_at: null,
  revoked_by: null,
  revoked_at: null,
  revoke_reason: null,
  created_at: '2026-12-12T00:00:00.000Z',
  updated_at: '2026-12-12T00:00:00.000Z',
};

describe('DelegationsService (Phase 11)', () => {
  it('rejects delegation to self', async () => {
    const svc = service(mockDb(['workflow.approvals.decide']));
    await expect(
      svc.createDelegation(actor(DELEGATOR), {
        ...baseInput,
        delegateUserId: DELEGATOR,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects invalid window', async () => {
    const svc = service(mockDb(['workflow.approvals.decide']));
    await expect(
      svc.createDelegation(actor(DELEGATOR), {
        ...baseInput,
        endsAt: '2026-12-01T00:00:00.000Z',
      }),
    ).rejects.toMatchObject({ response: { code: 'DELEGATION_WINDOW_INVALID' } });
  });

  it('rejects permissions the delegator does not hold', async () => {
    const svc = service(mockDb(['inventory.view']));
    await expect(
      svc.createDelegation(actor(DELEGATOR), baseInput),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);
  });

  it('creates a pending delegation for a held permission subset', async () => {
    const db = mockDb(['workflow.approvals.decide', 'inventory.view']);
    const svc = service(db);
    const result = await svc.createDelegation(actor(DELEGATOR), baseInput);
    expect(result).toEqual({ id: 'delegation-1', status: 'PENDING_APPROVAL' });
    expect(db.withActorTransaction).toHaveBeenCalledTimes(1);
  });

  it('forbids self-approval of a delegation', async () => {
    const svc = service(mockDb([], delegatorRow));
    await expect(
      svc.decideDelegation(actor(DELEGATOR, ['security.users.manage']), 'delegation-1', 'ACTIVE'),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('rejects approval when not pending', async () => {
    const svc = service(
      mockDb([], { ...delegatorRow, status: 'ACTIVE' }),
    );
    await expect(
      svc.decideDelegation(actor(ADMIN, ['security.users.manage']), 'delegation-1', 'ACTIVE'),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('forbids revocation by an unrelated non-admin', async () => {
    const svc = service(mockDb([], delegatorRow));
    await expect(
      svc.revokeDelegation(actor('someone-else'), 'delegation-1'),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });
});
