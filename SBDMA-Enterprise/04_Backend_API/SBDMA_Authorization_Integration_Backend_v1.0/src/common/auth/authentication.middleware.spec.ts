import { UnauthorizedException } from '@nestjs/common';
import { AuthenticationMiddleware } from './authentication.middleware';

const linkedActive = {
  userId: 'real-user-id',
  staffId: 'real-staff-id',
  isActive: true,
  permissions: ['inventory.receive'],
  identityId: 'identity-row-id',
};

function makeMiddleware(overrides: {
  verifyToken?: jest.Mock;
  findActiveUser?: jest.Mock;
} = {}) {
  const provider = {
    isStub: true,
    verifyToken:
      overrides.verifyToken ??
      jest.fn().mockResolvedValue({
        issuer: 'https://issuer.test',
        subject: 'subject-1',
        audience: 'sbdma-api',
        tokenType: 'access',
        tokenExpiresAt: 9999999999,
        claims: {},
      }),
  };
  const linker = {
    findActiveUser:
      overrides.findActiveUser ?? jest.fn().mockResolvedValue(linkedActive),
    touchLastSeen: jest.fn().mockResolvedValue(undefined),
  };
  const db = { query: jest.fn().mockResolvedValue({ rows: [] }) };
  const middleware = new AuthenticationMiddleware(
    provider as never,
    linker as never,
    db as never,
  );
  return { middleware, provider, linker, db };
}

function makeReq(overrides: Record<string, unknown> = {}) {
  return {
    headers: { authorization: 'Bearer valid-token' },
    method: 'GET',
    path: '/api/v1/inspection',
    url: '/api/v1/inspection',
    body: { actor_user_id: 'evil-from-body' },
    ...overrides,
  } as never;
}

describe('AuthenticationMiddleware', () => {
  it('I-01: rejects a request without a bearer token', async () => {
    const { middleware } = makeMiddleware();
    const next = jest.fn();
    await expect(
      middleware.use(
        makeReq({ headers: {} }) as never,
        {} as never,
        next as never,
      ),
    ).rejects.toMatchObject({
      status: 401,
      response: { code: 'AUTHENTICATION_REQUIRED' },
    });
    expect(next).not.toHaveBeenCalled();
  });

  it('I-08: ignores a forged X-User-Id header without a token', async () => {
    const { middleware, provider } = makeMiddleware();
    await expect(
      middleware.use(
        makeReq({ headers: { 'x-user-id': 'forged-user' } }) as never,
        {} as never,
        jest.fn() as never,
      ),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(provider.verifyToken).not.toHaveBeenCalled();
  });

  it('rejects a non-Bearer authorization scheme as INVALID_TOKEN', async () => {
    const { middleware } = makeMiddleware();
    await expect(
      middleware.use(
        makeReq({ headers: { authorization: 'Token abc' } }) as never,
        {} as never,
        jest.fn() as never,
      ),
    ).rejects.toMatchObject({
      status: 401,
      response: { code: 'INVALID_TOKEN' },
    });
  });

  it('I-07/I-14: builds the actor server-side from the verified token link only', async () => {
    const { middleware, linker, db } = makeMiddleware();
    const req = makeReq({
      headers: {
        authorization: 'Bearer valid-token',
        'x-user-id': 'forged-user',
      },
      body: { actor_user_id: 'evil-from-body', userId: 'evil', permissions: ['*'] },
    }) as { actor?: unknown };
    const next = jest.fn();
    await middleware.use(req as never, {} as never, next as never);
    expect(next).toHaveBeenCalledTimes(1);
    expect(req.actor).toMatchObject({
      userId: 'real-user-id',
      staffId: 'real-staff-id',
      permissions: ['inventory.receive'],
    });
    expect(linker.touchLastSeen).toHaveBeenCalledWith('identity-row-id');
    expect(db.query).toHaveBeenCalledWith(
      expect.stringContaining('IDENTITY_ACCEPTED'),
      expect.anything(),
    );
  });

  it('I-09: rejects a verified identity with no local link', async () => {
    const { middleware } = makeMiddleware({
      findActiveUser: jest.fn().mockResolvedValue(null),
    });
    await expect(
      middleware.use(makeReq() as never, {} as never, jest.fn() as never),
    ).rejects.toMatchObject({
      status: 403,
      response: { code: 'ACCOUNT_NOT_LINKED' },
    });
  });

  it('I-10/I-11/I-15: rejects a linked account that is disabled', async () => {
    const { middleware } = makeMiddleware({
      findActiveUser: jest.fn().mockResolvedValue({
        ...linkedActive,
        isActive: false,
        permissions: [],
      }),
    });
    await expect(
      middleware.use(makeReq() as never, {} as never, jest.fn() as never),
    ).rejects.toMatchObject({
      status: 403,
      response: { code: 'ACCOUNT_DISABLED' },
    });
  });

  it('allows the public health-live path without a token', async () => {
    const { middleware, provider } = makeMiddleware();
    const next = jest.fn();
    await middleware.use(
      makeReq({
        headers: {},
        path: '/api/v1/health/live',
        url: '/api/v1/health/live',
      }) as never,
      {} as never,
      next as never,
    );
    expect(next).toHaveBeenCalledTimes(1);
    expect(provider.verifyToken).not.toHaveBeenCalled();
  });

  it('still requires authentication for health-ready', async () => {
    const { middleware } = makeMiddleware();
    await expect(
      middleware.use(
        makeReq({
          headers: {},
          path: '/api/v1/health/ready',
          url: '/api/v1/health/ready',
        }) as never,
        {} as never,
        jest.fn() as never,
      ),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });
});
