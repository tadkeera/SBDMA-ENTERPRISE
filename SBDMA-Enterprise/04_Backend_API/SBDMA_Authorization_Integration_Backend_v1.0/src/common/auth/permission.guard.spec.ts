import { ExecutionContext, ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { REQUIRED_PERMISSION } from './permission.decorator';
import { PermissionGuard } from './permission.guard';
import { IS_AUTHENTICATED_ONLY_KEY, IS_PUBLIC_KEY } from './public.decorator';

function makeContext(actor: unknown): ExecutionContext {
  const request = { actor };
  return {
    getHandler: jest.fn(),
    getClass: jest.fn(),
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;
}

function makeGuard(options: {
  isPublic?: boolean;
  required?: string;
  authenticatedOnly?: boolean;
}): PermissionGuard {
  const reflector = {
    getAllAndOverride: jest.fn((key: string) => {
      if (key === IS_PUBLIC_KEY) return options.isPublic ?? false;
      if (key === IS_AUTHENTICATED_ONLY_KEY)
        return options.authenticatedOnly ?? false;
      if (key === REQUIRED_PERMISSION) return options.required;
      return undefined;
    }),
  } as unknown as Reflector;
  return new PermissionGuard(reflector);
}

const actorWith = (permissions: string[]) => ({
  userId: 'user-1',
  staffId: 'staff-1',
  requestId: 'req-1',
  permissions,
});

describe('PermissionGuard (deny-by-default)', () => {
  it('allows a public route without an actor', () => {
    expect(
      makeGuard({ isPublic: true }).canActivate(makeContext(undefined)),
    ).toBe(true);
  });

  it('allows an authenticated actor holding the required permission', () => {
    expect(
      makeGuard({ required: 'inventory.receive' }).canActivate(
        makeContext(actorWith(['inventory.receive'])),
      ),
    ).toBe(true);
  });

  it('denies an actor missing the required permission', () => {
    let caught: unknown;
    try {
      makeGuard({ required: 'inventory.receive' }).canActivate(
        makeContext(actorWith(['inventory.hold'])),
      );
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeInstanceOf(ForbiddenException);
    expect((caught as ForbiddenException).getResponse()).toEqual({
      code: 'PERMISSION_DENIED',
    });
  });

  it('rejects a non-public route without an authenticated actor', () => {
    let caught: unknown;
    try {
      makeGuard({ required: 'inventory.receive' }).canActivate(
        makeContext(undefined),
      );
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeInstanceOf(UnauthorizedException);
    expect((caught as UnauthorizedException).getResponse()).toEqual({
      code: 'AUTHENTICATION_REQUIRED',
    });
  });

  it('rejects an actor without a linked staff record', () => {
    expect(() =>
      makeGuard({ required: 'inventory.receive' }).canActivate(
        makeContext({ userId: 'user-1', permissions: ['inventory.receive'] }),
      ),
    ).toThrow(UnauthorizedException);
  });

  it('allows an authenticated-only route for any verified actor', () => {
    expect(
      makeGuard({ authenticatedOnly: true }).canActivate(
        makeContext(actorWith([])),
      ),
    ).toBe(true);
  });

  it('denies an authenticated non-public route without permission metadata', () => {
    let caught: unknown;
    try {
      makeGuard({}).canActivate(makeContext(actorWith([])));
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeInstanceOf(ForbiddenException);
    expect((caught as ForbiddenException).getResponse()).toEqual({
      code: 'PERMISSION_METADATA_REQUIRED',
    });
  });
});
