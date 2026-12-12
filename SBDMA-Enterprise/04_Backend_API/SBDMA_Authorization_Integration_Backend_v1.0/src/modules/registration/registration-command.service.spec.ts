import { RegistrationCommandService } from './registration-command.service';

const actor = {
  userId: '44444444-4444-4444-4444-444444444441',
  staffId: 'staff-1',
  requestId: 'req-http-1',
  permissions: [
    'registration.create',
    'registration.submit',
    'registration.review',
    'registration.approve',
  ],
};

const productId = '11111111-2222-3333-4444-555555555555';

interface QueryCall {
  sql: string;
  params: unknown[];
}

function makeClient(
  calls: QueryCall[],
  responder?: (sql: string, params: unknown[]) => unknown,
) {
  return {
    query: jest.fn(async (sql: string, params: unknown[] = []) => {
      calls.push({ sql, params });
      if (responder) {
        const response = responder(sql, params);
        if (response !== undefined) return response;
      }
      if (sql.includes('begin_idempotent')) {
        return { rows: [{ replay: null }] };
      }
      return { rows: [], rowCount: 1 };
    }),
  };
}

function makeRunner(client: unknown) {
  return {
    run: jest.fn(
      async (
        _actor: unknown,
        _permission: unknown,
        _target: unknown,
        work: (c: unknown) => Promise<unknown>,
      ) => work(client),
    ),
  };
}

function lockedApplication(status: string) {
  return {
    rows: [
      {
        id: 'app-1',
        application_no: 'REG-1',
        application_type: 'NEW',
        status,
      },
    ],
  };
}

describe('RegistrationCommandService', () => {
  it('creates an application, records create authorization history and completes idempotency', async () => {
    const calls: QueryCall[] = [];
    const client = makeClient(calls, (sql) => {
      if (sql.includes('mdm.products')) {
        return { rows: [{ '?column?': 1 }] };
      }
      if (sql.includes('INSERT INTO registration.applications')) {
        return { rows: [{ id: 'app-1' }] };
      }
      return undefined;
    });
    const runner = makeRunner(client);
    const outbox = { record: jest.fn().mockResolvedValue(undefined) };
    const service = new RegistrationCommandService(runner as never, outbox as never);

    const result = await service.createApplication(actor, {
      productId,
      applicationType: 'NEW',
      mahName: 'Phase 13 MAH',
      idempotencyKey: 'create-application-key-1',
    });

    expect(result).toEqual({
      applicationId: 'app-1',
      applicationNo: expect.stringMatching(/^REG-\d{8}-[A-F0-9]{8}$/),
      status: 'DRAFT',
      replayed: false,
    });
    const authorizationHistory = calls.find(
      (c) =>
        c.sql.includes('security.authorization_action_history') &&
        c.sql.includes('registration.create'),
    );
    expect(authorizationHistory).toBeDefined();
    expect(authorizationHistory?.params).toContain('app-1');
    expect(
      calls.some(
        (c) =>
          c.sql.includes('registration.status_history') && c.params.includes('CREATE'),
      ),
    ).toBe(true);
    expect(
      calls.some(
        (c) =>
          c.sql.includes('complete_idempotent') &&
          c.params[2] === 'app-1',
      ),
    ).toBe(true);
    expect(outbox.record).toHaveBeenCalledWith(
      client,
      expect.objectContaining({ eventType: 'registration.application.created' }),
    );
  });

  it('replays a completed create without inserting a second application', async () => {
    const calls: QueryCall[] = [];
    const client = makeClient(calls, (sql) => {
      if (sql.includes('begin_idempotent')) {
        return { rows: [{ replay: 'app-existing' }] };
      }
      if (sql.includes('SELECT application_no, status')) {
        return { rows: [{ application_no: 'REG-20261212-AAAA1111', status: 'APPROVED' }] };
      }
      return undefined;
    });
    const service = new RegistrationCommandService(
      makeRunner(client) as never,
      { record: jest.fn() } as never,
    );

    const result = await service.createApplication(actor, {
      productId,
      idempotencyKey: 'create-application-key-1',
    });

    expect(result).toEqual({
      applicationId: 'app-existing',
      applicationNo: 'REG-20261212-AAAA1111',
      status: 'APPROVED',
      replayed: true,
    });
    expect(calls.some((c) => c.sql.includes('INSERT INTO registration.applications'))).toBe(
      false,
    );
  });

  it('requires a previous application for renewals and variations', async () => {
    const calls: QueryCall[] = [];
    const client = makeClient(calls, (sql) => {
      if (sql.includes('mdm.products')) {
        return { rows: [{ '?column?': 1 }] };
      }
      return undefined;
    });
    const service = new RegistrationCommandService(
      makeRunner(client) as never,
      { record: jest.fn().mockResolvedValue(undefined) } as never,
    );

    await expect(
      service.createApplication(actor, {
        productId,
        applicationType: 'RENEWAL',
        idempotencyKey: 'create-renewal-key-1',
      }),
    ).rejects.toMatchObject({
      response: { code: 'PREVIOUS_APPLICATION_REQUIRED' },
    });
  });

  it('submits with exactly the two parameters used by the update statement', async () => {
    const calls: QueryCall[] = [];
    const client = makeClient(calls, (sql) => {
      if (sql.includes('FROM registration.applications') && sql.includes('FOR UPDATE')) {
        return lockedApplication('DRAFT');
      }
      return undefined;
    });
    const service = new RegistrationCommandService(
      makeRunner(client) as never,
      { record: jest.fn().mockResolvedValue(undefined) } as never,
    );

    const result = await service.submitApplication(actor, {
      applicationId: 'app-1',
      reason: 'submit for review',
      idempotencyKey: 'submit-key-1',
    });

    expect(result).toEqual({
      applicationId: 'app-1',
      status: 'SUBMITTED',
      replayed: false,
    });
    const update = calls.find((c) =>
      c.sql.includes("SET status = 'SUBMITTED'"),
    );
    expect(update?.params).toHaveLength(2);
  });

  it('rejects approval when the application was not reviewed first', async () => {
    const calls: QueryCall[] = [];
    const client = makeClient(calls, (sql) => {
      if (sql.includes('FROM registration.applications') && sql.includes('FOR UPDATE')) {
        return lockedApplication('SUBMITTED');
      }
      return undefined;
    });
    const service = new RegistrationCommandService(
      makeRunner(client) as never,
      { record: jest.fn().mockResolvedValue(undefined) } as never,
    );

    await expect(
      service.approveApplication(actor, {
        applicationId: 'app-1',
        reason: 'approved',
        idempotencyKey: 'approve-key-1',
      }),
    ).rejects.toMatchObject({
      response: { code: 'REGISTRATION_APPLICATION_NOT_APPROVABLE' },
    });
    expect(
      calls.some((c) => c.sql.includes('INSERT INTO registration.decisions')),
    ).toBe(false);
  });

  it('blocks a technical review unless the application is under review', async () => {
    const calls: QueryCall[] = [];
    const client = makeClient(calls, (sql) => {
      if (sql.includes('FROM registration.applications') && sql.includes('FOR UPDATE')) {
        return lockedApplication('SUBMITTED');
      }
      return undefined;
    });
    const service = new RegistrationCommandService(
      makeRunner(client) as never,
      { record: jest.fn().mockResolvedValue(undefined) } as never,
    );

    await expect(
      service.recordTechnicalReview(actor, {
        applicationId: 'app-1',
        outcome: 'RECOMMENDED',
        findings: 'dossier complete',
        idempotencyKey: 'technical-review-key-1',
      }),
    ).rejects.toMatchObject({
      response: { code: 'REGISTRATION_APPLICATION_NOT_TECHNICALLY_REVIEWABLE' },
    });
  });
});
