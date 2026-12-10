import { ForbiddenException } from '@nestjs/common';
import { AllExceptionsFilter } from './all-exceptions.filter';

function runFilter(exception: unknown) {
  const filter = new AllExceptionsFilter();
  const res: {
    statusCode: number;
    body: unknown;
    status: (code: number) => unknown;
    json: (payload: unknown) => unknown;
  } = {
    statusCode: 0,
    body: undefined,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(payload: unknown) {
      this.body = payload;
      return this;
    },
  };
  const host = {
    switchToHttp: () => ({
      getResponse: () => res,
      getRequest: () => ({
        headers: {},
        actor: { requestId: 'req-1' },
      }),
    }),
  };
  filter.catch(exception, host as never);
  return res;
}

describe('AllExceptionsFilter', () => {
  it('preserves coded HTTP exceptions in the uniform envelope', () => {
    const res = runFilter(new ForbiddenException({ code: 'PERMISSION_DENIED' }));
    expect(res.statusCode).toBe(403);
    expect(res.body).toMatchObject({
      error: { code: 'PERMISSION_DENIED', retryable: false },
      meta: { request_id: 'req-1' },
    });
  });

  it('maps stock business errors to 409 conflicts', () => {
    const res = runFilter(new Error('ALLOCATED_STOCK_EXCEEDS_ON_HAND'));
    expect(res.statusCode).toBe(409);
    expect(res.body).toMatchObject({
      error: { code: 'ALLOCATED_STOCK_EXCEEDS_ON_HAND', retryable: false },
    });
  });

  it('maps scope denials to 403 with the leading token as code', () => {
    const res = runFilter(new Error('PERMISSION_OR_SCOPE_DENIED: inventory.receive'));
    expect(res.statusCode).toBe(403);
    expect(res.body).toMatchObject({
      error: { code: 'PERMISSION_OR_SCOPE_DENIED' },
    });
  });

  it('maps idempotency conflicts to 409', () => {
    const res = runFilter(new Error('IDEMPOTENCY_CONFLICT'));
    expect(res.statusCode).toBe(409);
    expect(res.body).toMatchObject({
      error: { code: 'IDEMPOTENCY_CONFLICT' },
    });
  });

  it('hides unknown internal error details behind a generic 500', () => {
    const res = runFilter(new Error('db detail secret xyz from pg'));
    expect(res.statusCode).toBe(500);
    expect(res.body).toMatchObject({
      error: { code: 'INTERNAL_ERROR', retryable: true },
    });
    expect(JSON.stringify(res.body)).not.toContain('xyz');
  });
});
