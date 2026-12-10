import { IdentityError } from '../identity/identity-error';
import { AuthenticationMiddleware } from './authentication.middleware';

function makeMiddleware(overrides: {
  validateFull?: jest.Mock;
  loadActor?: jest.Mock;
} = {}) {
  const sessions = {
    validateFull:
      overrides.validateFull ??
      jest.fn().mockResolvedValue({ sessionId: 'session-1', userId: 'user-1' }),
    touch: jest.fn().mockResolvedValue(undefined),
  };
  const auth = {
    loadActor:
      overrides.loadActor ??
      jest.fn().mockResolvedValue({
        userId: 'user-1',
        staffId: 'staff-1',
        requestId: 'req-1',
        permissions: ['inventory.receive'],
      }),
  };
  const middleware = new AuthenticationMiddleware(
    sessions as never,
    auth as never,
  );
  return { middleware, sessions, auth };
}

function makeReq(overrides: Record<string, unknown> = {}) {
  return {
    headers: { authorization: 'Bearer session-token' },
    method: 'GET',
    path: '/api/v1/inspection',
    url: '/api/v1/inspection',
    body: { actor_user_id: 'evil-from-body' },
    ...overrides,
  } as never;
}

describe('AuthenticationMiddleware (local sessions)', () => {
  it('rejects a request without a bearer token', async () => {
    const { middleware } = makeMiddleware();
    await expect(
      middleware.use(makeReq({ headers: {} }) as never, {} as never, jest.fn() as never),
    ).rejects.toMatchObject({
      status: 401,
      response: { code: 'AUTHENTICATION_REQUIRED' },
    });
  });

  it('ignores forged identity headers and body fields', async () => {
    const { middleware, sessions } = makeMiddleware();
    const req = makeReq({
      headers: { authorization: 'Bearer session-token', 'x-user-id': 'forged' },
      body: { actor_user_id: 'evil', userId: 'evil', permissions: ['*'] },
    }) as { actor?: { userId: string } };
    const next = jest.fn();
    await middleware.use(req as never, {} as never, next as never);
    expect(next).toHaveBeenCalledTimes(1);
    expect(sessions.validateFull).toHaveBeenCalledWith('session-token');
    expect(req.actor?.userId).toBe('user-1');
  });

  it('rejects when the session is invalid', async () => {
    const { middleware } = makeMiddleware({
      validateFull: jest
        .fn()
        .mockRejectedValue(new IdentityError('INVALID_TOKEN')),
    });
    await expect(
      middleware.use(makeReq() as never, {} as never, jest.fn() as never),
    ).rejects.toMatchObject({
      status: 401,
      response: { code: 'INVALID_TOKEN' },
    });
  });

  it('rejects a disabled account even with a valid session', async () => {
    const { middleware } = makeMiddleware({
      loadActor: jest
        .fn()
        .mockRejectedValue(new IdentityError('ACCOUNT_DISABLED')),
    });
    await expect(
      middleware.use(makeReq() as never, {} as never, jest.fn() as never),
    ).rejects.toMatchObject({
      status: 403,
      response: { code: 'ACCOUNT_DISABLED' },
    });
  });

  it('allows the public health-live path without a token', async () => {
    const { middleware, sessions } = makeMiddleware();
    const next = jest.fn();
    await middleware.use(
      makeReq({ headers: {}, path: '/api/v1/health/live', url: '/api/v1/health/live' }) as never,
      {} as never,
      next as never,
    );
    expect(next).toHaveBeenCalledTimes(1);
    expect(sessions.validateFull).not.toHaveBeenCalled();
  });

  it('allows the public login endpoint without a token', async () => {
    const { middleware, sessions } = makeMiddleware();
    const next = jest.fn();
    await middleware.use(
      makeReq({
        headers: {},
        method: 'POST',
        path: '/api/v1/auth/login',
        url: '/api/v1/auth/login',
      }) as never,
      {} as never,
      next as never,
    );
    expect(next).toHaveBeenCalledTimes(1);
    expect(sessions.validateFull).not.toHaveBeenCalled();
  });

  it('touches the session last-seen timestamp on success', async () => {
    const { middleware, sessions } = makeMiddleware();
    await middleware.use(makeReq() as never, {} as never, jest.fn() as never);
    expect(sessions.touch).toHaveBeenCalledWith('session-1');
  });
});
