import { describe, expect, it } from 'vitest';
import { hasPermission, visibleNavItems } from './permissions';

describe('visibleNavItems (screen visibility by permission)', () => {
  it('shows only authenticated surfaces without an actor', () => {
    const keys = visibleNavItems(null).map((i) => i.key);
    expect(keys).toEqual(['dashboard', 'notifications']);
  });

  it('shows inventory to a warehouse actor but not transport', () => {
    const keys = visibleNavItems({ permissions: ['inventory.receive'] }).map(
      (i) => i.key,
    );
    expect(keys).toContain('inventory');
    expect(keys).not.toContain('transport');
    expect(keys).not.toContain('security');
  });

  it('shows every section to a full administrator actor', () => {
    const all = [
      'inventory.view',
      'transport.approve',
      'laboratory.create',
      'workflow.approve',
      'inspection.view',
      'masterdata.view',
      'complaints.view',
      'documents.view',
      'security.users.manage',
      'integration.view',
    ];
    const keys = visibleNavItems({ permissions: all }).map((i) => i.key);
    expect(keys.length).toBeGreaterThanOrEqual(10);
  });

  it('hasPermission checks membership exactly', () => {
    expect(hasPermission({ permissions: ['a.b'] }, 'a.b')).toBe(true);
    expect(hasPermission({ permissions: ['a.b'] }, 'a.c')).toBe(false);
    expect(hasPermission(null, 'a.b')).toBe(false);
    expect(hasPermission({}, 'a.b')).toBe(false);
  });
});
