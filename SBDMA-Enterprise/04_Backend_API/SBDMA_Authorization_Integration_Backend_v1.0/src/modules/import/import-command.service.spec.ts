import { ImportCommandService } from './import-command.service';

const actor = {
  userId: '44444444-4444-4444-4444-444444444441',
  staffId: 'staff-1',
  requestId: 'req-http-1',
  permissions: [
    'import.create',
    'import.submit',
    'import.review',
    'import.approve',
  ],
};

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

describe('ImportCommandService', () => {
  it('creates a request, records create authorization history and completes idempotency', async () => {
    const calls: QueryCall[] = [];
    const client = makeClient(calls, (sql) => {
      if (sql.includes('mdm.importers')) {
        return { rows: [{ local_operational_status: 'ACTIVE' }] };
      }
      if (sql.includes('INSERT INTO import.requests')) {
        return { rows: [{ id: 'req-1' }] };
      }
      return undefined;
    });
    const runner = makeRunner(client);
    const outbox = { record: jest.fn().mockResolvedValue(undefined) };
    const service = new ImportCommandService(runner as never, outbox as never);

    const result = await service.createRequest(actor, {
      importerId: '389fac02-c8e4-4676-b21e-78567878dc4e',
      direction: 'IMPORT',
      supplierName: 'Phase 12 Supplier',
      idempotencyKey: 'create-request-key-1',
    });

    expect(result).toEqual({
      requestId: 'req-1',
      requestNo: expect.stringMatching(/^IMP-\d{8}-[A-F0-9]{8}$/),
      status: 'DRAFT',
      replayed: false,
    });
    const authorizationHistory = calls.find(
      (c) =>
        c.sql.includes('security.authorization_action_history') &&
        c.sql.includes('import.create'),
    );
    expect(authorizationHistory).toBeDefined();
    expect(authorizationHistory?.params).toContain('req-1');
    expect(
      calls.some(
        (c) => c.sql.includes('import.status_history') && c.params.includes('CREATE'),
      ),
    ).toBe(true);
    expect(
      calls.some(
        (c) =>
          c.sql.includes('complete_idempotent') &&
          c.params[2] === 'req-1',
      ),
    ).toBe(true);
    expect(outbox.record).toHaveBeenCalledWith(
      client,
      expect.objectContaining({ eventType: 'import.request.created' }),
    );
  });

  it('replays a completed create without inserting a second request', async () => {
    const calls: QueryCall[] = [];
    const client = makeClient(calls, (sql) => {
      if (sql.includes('begin_idempotent')) {
        return { rows: [{ replay: 'req-existing' }] };
      }
      if (sql.includes('SELECT request_no, status')) {
        return { rows: [{ request_no: 'IMP-20261212-AAAA1111', status: 'APPROVED' }] };
      }
      return undefined;
    });
    const service = new ImportCommandService(
      makeRunner(client) as never,
      { record: jest.fn() } as never,
    );

    const result = await service.createRequest(actor, {
      importerId: '389fac02-c8e4-4676-b21e-78567878dc4e',
      idempotencyKey: 'create-request-key-1',
    });

    expect(result).toEqual({
      requestId: 'req-existing',
      requestNo: 'IMP-20261212-AAAA1111',
      status: 'APPROVED',
      replayed: true,
    });
    expect(calls.some((c) => c.sql.includes('INSERT INTO import.requests'))).toBe(
      false,
    );
  });

  it('submits with exactly the two parameters used by the update statement', async () => {
    const calls: QueryCall[] = [];
    const client = makeClient(calls, (sql) => {
      if (sql.includes('FROM import.requests') && sql.includes('FOR UPDATE')) {
        return {
          rows: [
            {
              id: 'req-1',
              request_no: 'IMP-1',
              direction: 'IMPORT',
              status: 'DRAFT',
            },
          ],
        };
      }
      return undefined;
    });
    const service = new ImportCommandService(
      makeRunner(client) as never,
      { record: jest.fn().mockResolvedValue(undefined) } as never,
    );

    const result = await service.submitRequest(actor, {
      requestId: 'req-1',
      reason: 'submit for review',
      idempotencyKey: 'submit-key-1',
    });

    expect(result).toEqual({
      requestId: 'req-1',
      status: 'SUBMITTED',
      replayed: false,
    });
    const update = calls.find((c) =>
      c.sql.includes("SET status = 'SUBMITTED'"),
    );
    expect(update?.params).toHaveLength(2);
  });

  it('rejects approval when the request was not reviewed first', async () => {
    const calls: QueryCall[] = [];
    const client = makeClient(calls, (sql) => {
      if (sql.includes('FROM import.requests') && sql.includes('FOR UPDATE')) {
        return {
          rows: [
            {
              id: 'req-1',
              request_no: 'IMP-1',
              direction: 'IMPORT',
              status: 'SUBMITTED',
            },
          ],
        };
      }
      return undefined;
    });
    const service = new ImportCommandService(
      makeRunner(client) as never,
      { record: jest.fn().mockResolvedValue(undefined) } as never,
    );

    await expect(
      service.approveRequest(actor, {
        requestId: 'req-1',
        reason: 'approved',
        idempotencyKey: 'approve-key-1',
      }),
    ).rejects.toMatchObject({
      response: { code: 'IMPORT_REQUEST_NOT_APPROVABLE' },
    });
  });

  it('blocks a release when the latest consignment inspection failed', async () => {
    const calls: QueryCall[] = [];
    const client = makeClient(calls, (sql) => {
      if (sql.includes('FROM import.requests') && sql.includes('FOR UPDATE')) {
        return {
          rows: [
            {
              id: 'req-1',
              request_no: 'IMP-1',
              direction: 'IMPORT',
              status: 'INSPECTED',
            },
          ],
        };
      }
      if (sql.includes('FROM import.consignment_inspections')) {
        return { rows: [{ outcome: 'FAILED' }] };
      }
      return undefined;
    });
    const service = new ImportCommandService(
      makeRunner(client) as never,
      { record: jest.fn().mockResolvedValue(undefined) } as never,
    );

    await expect(
      service.recordRegulatoryRelease(actor, {
        requestId: 'req-1',
        decision: 'APPROVED',
        idempotencyKey: 'release-key-1',
      }),
    ).rejects.toMatchObject({
      response: { code: 'RELEASE_NOT_AUTHORIZED' },
    });
  });
});
