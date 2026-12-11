import { HealthIndicatorService } from '@nestjs/terminus';
import { vi } from 'vitest';
import type { IndexRepository } from '../../index-store/index.repository.js';
import { IndexDbHealthIndicator } from './index-db.health.js';

describe('IndexDbHealthIndicator', () => {
  it('returns up when ping succeeds and masks raw SQLite errors when ping fails', async () => {
    const pingMock = vi.fn().mockResolvedValueOnce(true);
    const indicator = new IndexDbHealthIndicator(
      new HealthIndicatorService(),
      { ping: pingMock } as unknown as IndexRepository,
    );

    const healthy = await indicator.isHealthy('database');
    expect(healthy).toEqual({ database: { status: 'up' } });

    pingMock.mockResolvedValueOnce(false);
    const falsePing = await indicator.isHealthy('database');
    expect(falsePing).toEqual({
      database: { status: 'down', message: 'Index database unavailable' },
    });

    pingMock.mockRejectedValueOnce(
      new Error('SQLITE_CANTOPEN: unable to open /secret/path/index.sqlite'),
    );
    const errored = await indicator.isHealthy('database');
    expect(errored).toEqual({
      database: { status: 'down', message: 'Index database unavailable' },
    });
  });
});
