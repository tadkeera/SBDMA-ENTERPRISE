import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PermissionGuard } from './permission.guard';

function makeContext(actor: unknown): ExecutionContext {
  const request = { actor };
  return {
    getHandler: jest.fn(),
    getClass: jest.fn(),
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;
}

function makeGuard(required: string | undefined): PermissionGuard {
  const reflector = {
    getAllAndOverride: jest.fn().mockReturnValue(required),
  } as unknown as Reflector;
  return new PermissionGuard(reflector);
}

describe('PermissionGuard', () => {
  it('allows when no permission is required', () => {
    expect(makeGuard(undefined).canActivate(makeContext(undefined))).toBe(true);
  });

  it('allows an actor holding the required permission', () => {
    const actor = { userId: 'user-1', permissions: ['inventory.receive'] };
    expect(makeGuard('inventory.receive').canActivate(makeContext(actor))).toBe(true);
  });

  it('denies an actor missing the required permission (fail-closed)', () => {
    const actor = { userId: 'user-1', permissions: ['inventory.hold'] };
    let caught: unknown;
    try {
      makeGuard('inventory.receive').canActivate(makeContext(actor));
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeInstanceOf(ForbiddenException);
    expect((caught as ForbiddenException).getResponse()).toEqual({
      code: 'PERMISSION_DENIED',
    });
  });

  it('denies when there is no authenticated actor (fail-closed)', () => {
    expect(() =>
      makeGuard('inventory.receive').canActivate(makeContext(undefined)),
    ).toThrow(ForbiddenException);
  });
});
