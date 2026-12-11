import { describe, expect, it } from 'vitest';
import { demoRequest } from './demo';

describe('demo data layer (GitHub Pages build only)', () => {
  it('accepts only the documented demo credentials', async () => {
    await expect(
      demoRequest('POST', '/auth/login', { username: 'x', password: 'y' }),
    ).rejects.toThrow(/demo \/ demo/);
    const login = await demoRequest<{ status: string; accessToken: string }>(
      'POST',
      '/auth/login',
      { username: 'demo', password: 'demo' },
    );
    expect(login.status).toBe('SUCCESS');
    expect(login.accessToken).toBe('demo-token');
  });

  it('returns an actor with a navigable permission set', async () => {
    const me = await demoRequest<{ userId: string; permissions: string[] }>(
      'GET',
      '/me',
    );
    expect(me.userId).toMatch(/^[0-9a-f-]{36}$/);
    expect(me.permissions).toContain('integration.view');
    expect(me.permissions.length).toBeGreaterThan(10);
  });

  it('walks a batch through the controlled import states', async () => {
    const batch = await demoRequest<{ batchId: string }>(
      'POST',
      '/integration/siamed/batches',
      { entityType: 'PRODUCTS', sourceFileName: 'demo.csv' },
    );
    const id = batch.batchId;
    const validated = await demoRequest<{ status: string }>(
      'POST',
      `/integration/siamed/batches/${id}/validate`,
    );
    expect(validated.status).toBe('VALIDATED');
    const committed = await demoRequest<{ status: string; committedRows: number }>(
      'POST',
      `/integration/siamed/batches/${id}/commit`,
    );
    expect(committed.status).toBe('COMMITTED');
    expect(committed.committedRows).toBeGreaterThan(0);
  });
});
