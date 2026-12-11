import { createClient, type Client } from '@libsql/client';
import { ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { drizzle } from 'drizzle-orm/libsql';
import { vi } from 'vitest';
import { APP_CONFIG_KEY } from '../config/app.config.js';
import { initializeIndexSchema } from '../database/database.module.js';
import * as schema from '../database/schema.js';
import type { RocketLaunchClient } from '../upstream/rocket-launch.client.js';
import type { UpstreamEndpoint } from '../upstream/upstream.types.js';
import { EntityIndexService } from './entity-index.service.js';
import { IndexRepository } from './index.repository.js';

describe('EntityIndexService', () => {
  let client: Client;
  let repository: IndexRepository;
  let fetchEntityMock: ReturnType<typeof vi.fn>;
  let service: EntityIndexService;

  beforeEach(async () => {
    client = createClient({ url: ':memory:' });
    await initializeIndexSchema(client);
    const db = drizzle(client, { schema });
    repository = new IndexRepository(db);

    fetchEntityMock = vi.fn();
    const upstreamClient = {
      fetchEntity: fetchEntityMock,
    } as unknown as RocketLaunchClient;

    const appConfig = {
      entityIndexTtlMs: 60_000,
      launchUpcomingIndexTtlMs: 60_000,
      launchBackfillTtlMs: 60_000,
      launchBackfillMaxPagesPerRequest: 12,
    };
    const configService = {
      getOrThrow: vi.fn().mockImplementation((key: string) => {
        if (key === APP_CONFIG_KEY) {
          return appConfig;
        }
        throw new Error(`Unexpected config key ${key}`);
      }),
    } as unknown as ConfigService;

    service = new EntityIndexService(
      repository,
      upstreamClient,
      configService,
    );
  });

  afterEach(() => {
    vi.useRealTimers();
    client.close();
  });

  it('syncs vehicle slug index on cold miss and caches subsequent lookups', async () => {
    fetchEntityMock.mockImplementation(
      async (endpoint: UpstreamEndpoint, params: { page?: number }) => {
        expect(endpoint).toBe('vehicles');
        if (params.page === 1) {
          return {
            valid_auth: true,
            count: 1,
            limit: 25,
            total: 2,
            last_page: 2,
            result: [{ id: 18, name: 'Electron', company: { id: 26, name: 'Rocket Lab' } }],
          };
        }
        return {
          valid_auth: true,
          count: 1,
          limit: 25,
          total: 2,
          last_page: 2,
          result: [{ id: 1, name: 'Falcon 9', company: { id: 1, name: 'SpaceX' } }],
        };
      },
    );

    const id = await service.resolveEntityIdBySlug(
      'vehicle',
      'falcon-9',
      'test-key',
    );
    expect(id).toBe(1);
    expect(fetchEntityMock).toHaveBeenCalledTimes(2);

    // Subsequent lookup hits SQLite index directly without upstream requests
    expect(
      await service.resolveEntityIdBySlug('vehicle', 'electron', 'test-key'),
    ).toBe(18);
    expect(fetchEntityMock).toHaveBeenCalledTimes(2);

    // Unknown slug after fresh complete sync returns null with 0 additional upstream calls
    expect(
      await service.resolveEntityIdBySlug('vehicle', 'nonexistent', 'test-key'),
    ).toBeNull();
    expect(fetchEntityMock).toHaveBeenCalledTimes(2);
  });

  it('deduplicates concurrent cold slug syncs via single-flight', async () => {
    let calls = 0;
    fetchEntityMock.mockImplementation(async () => {
      calls++;
      await new Promise((resolve) => setTimeout(resolve, 15));
      return {
        valid_auth: true,
        count: 1,
        limit: 25,
        total: 1,
        last_page: 1,
        result: [{ id: 60, name: 'Vandenberg SFB', country: { code: 'US', name: 'United States' }, state: null, pads: [] }],
      };
    });

    const [a, b] = await Promise.all([
      service.resolveEntityIdBySlug('location', 'vandenberg-sfb', 'k'),
      service.resolveEntityIdBySlug('location', 'vandenberg-sfb', 'k'),
    ]);

    expect(a).toBe(60);
    expect(b).toBe(60);
    expect(calls).toBe(1);
  });

  it('resolves launch ID via mission hintName in a single search request', async () => {
    fetchEntityMock.mockResolvedValueOnce({
      valid_auth: true,
      count: 1,
      limit: 25,
      total: 1,
      last_page: 1,
      result: [
        {
          id: 6338,
          slug: 'nrol-53',
          cospar_id: null,
          sort_date: '1796997600',
          name: 'NROL-53',
          provider: { id: 1, name: 'SpaceX', slug: 'spacex' },
          vehicle: { id: 1, name: 'Falcon 9', company_id: 1, slug: 'falcon-9' },
          pad: {
            id: 1,
            name: 'SLC-4E',
            location: {
              id: 60,
              name: 'Vandenberg SFB',
              state: 'CA',
              statename: 'California',
              country: 'United States',
              slug: 'vandenberg-sfb',
            },
          },
          tags: [],
        },
      ],
    });

    const slug = await service.resolveLaunchSlugById(6338, 'k', {
      hintName: 'NROL-53',
    });

    expect(slug).toBe('nrol-53');
    expect(fetchEntityMock).toHaveBeenCalledTimes(1);
    expect(fetchEntityMock).toHaveBeenCalledWith(
      'launches',
      { after_date: '1900-01-01', search: 'NROL-53', limit: 25 },
      'k',
    );
  });

  it('resolves historical launch ID across resumable backfill batches and marks completion', async () => {
    fetchEntityMock.mockImplementation(
      async (
        _endpoint: UpstreamEndpoint,
        params: { after_date?: string; direction?: string; page?: number },
      ) => {
        if (!params.after_date) {
          // upcoming launches page
          return {
            valid_auth: true,
            count: 1,
            limit: 25,
            total: 1,
            last_page: 1,
            result: [
              {
                id: 9000,
                slug: 'upcoming-launch',
                cospar_id: null,
                sort_date: '1800000000',
                name: 'Upcoming',
                provider: { id: 1, name: 'SpaceX', slug: 'spacex' },
                vehicle: { id: 1, name: 'Falcon 9', company_id: 1, slug: 'falcon-9' },
                pad: {
                  id: 1,
                  name: 'SLC-4E',
                  location: {
                    id: 60,
                    name: 'Vandenberg SFB',
                    state: 'CA',
                    statename: 'California',
                    country: 'United States',
                    slug: 'vandenberg-sfb',
                  },
                },
                tags: [],
              },
            ],
          };
        }

        // Backfill across 6 total pages (batch size is 4, so batch 1 = pages 1..4, batch 2 = pages 5..6)
        const page = params.page ?? 1;
        const launchId = page === 5 ? 6137 : 7000 + page;
        const launchSlug = page === 5 ? 'explorer-i' : `launch-${page}`;
        return {
          valid_auth: true,
          count: 1,
          limit: 25,
          total: 6,
          last_page: 6,
          result: [
            {
              id: launchId,
              slug: launchSlug,
              cospar_id: null,
              sort_date: String(page),
              name: launchSlug,
              provider: { id: 1, name: 'SpaceX', slug: 'spacex' },
              vehicle: { id: 1, name: 'Falcon 9', company_id: 1, slug: 'falcon-9' },
              pad: {
                id: 1,
                name: 'SLC-4E',
                location: {
                  id: 60,
                  name: 'Vandenberg SFB',
                  state: 'CA',
                  statename: 'California',
                  country: 'United States',
                  slug: 'vandenberg-sfb',
                },
              },
              tags: [],
            },
          ],
        };
      },
    );

    const slug = await service.resolveLaunchSlugById(6137, 'k');
    expect(slug).toBe('explorer-i');

    const stateAfterFind = await repository.getSyncState('launch_backfill');
    expect(stateAfterFind).toMatchObject({
      nextPage: 7,
      totalPages: 6,
      complete: true,
    });

    const callCountAfterFind = fetchEntityMock.mock.calls.length;
    expect(await service.resolveLaunchSlugById(9999999, 'k')).toBeNull();
    // Should not hit upstream again since both upcoming & backfill are fresh and complete
    expect(fetchEntityMock).toHaveBeenCalledTimes(callCountAfterFind);
  });

  it('caps launch backfill pages per request and resumes from nextPage on subsequent lookups', async () => {
    const configService = (
      service as unknown as { configService: ConfigService }
    ).configService;
    const appConfig = configService.getOrThrow<{
      entityIndexTtlMs: number;
      launchUpcomingIndexTtlMs: number;
      launchBackfillTtlMs: number;
      launchBackfillMaxPagesPerRequest: number;
    }>(APP_CONFIG_KEY);
    appConfig.launchBackfillMaxPagesPerRequest = 4;

    fetchEntityMock.mockImplementation(
      async (
        _endpoint: string,
        query: Record<string, unknown>,
      ): Promise<Record<string, unknown>> => {
        if (!('after_date' in query)) {
          return {
            count: 0,
            limit: 25,
            last_page: 1,
            total: 0,
            result: [],
          };
        }

        const page = Number(query.page ?? 1);
        const launchId = page === 7 ? 6137 : 5000 + page;
        return {
          count: 1,
          limit: 25,
          last_page: 20,
          total: 500,
          result: [
            {
              id: launchId,
              name: `Launch ${launchId}`,
              slug: `launch-${launchId}`,
              sort_date: '1700000000',
              date_str: '2023-11-14',
              provider: { id: 1, name: 'SpaceX', slug: 'spacex' },
              vehicle: { id: 1, name: 'Falcon 9', slug: 'falcon-9' },
              pad: {
                id: 1,
                name: 'SLC-40',
                location: {
                  id: 1,
                  name: 'Cape Canaveral',
                  slug: 'cape-canaveral',
                },
              },
              tags: [],
            },
          ],
        };
      },
    );

    await expect(service.resolveLaunchSlugById(6137, 'k')).rejects.toMatchObject({
      response: {
        statusCode: 503,
        code: 'INDEX_WARMING_UP',
        retryAfter: 2,
      },
    });

    const stateAfterFirst = await repository.getSyncState('launch_backfill');
    expect(stateAfterFirst).toMatchObject({
      nextPage: 5,
      totalPages: 20,
      complete: false,
    });

    const secondAttempt = await service.resolveLaunchSlugById(6137, 'k');
    expect(secondAttempt).toBe('launch-6137');

    const stateAfterSecond = await repository.getSyncState('launch_backfill');
    expect(stateAfterSecond).toMatchObject({
      nextPage: 9,
      totalPages: 20,
      complete: false,
    });
  });

  it('uses the backfill run start (not finish) time as the modified_since watermark', async () => {
    const configService = (
      service as unknown as { configService: ConfigService }
    ).configService;
    configService.getOrThrow<{ launchBackfillMaxPagesPerRequest: number }>(
      APP_CONFIG_KEY,
    ).launchBackfillMaxPagesPerRequest = 4;

    fetchEntityMock.mockImplementation(
      async (_endpoint: string, query: Record<string, unknown>) => {
        if (!('after_date' in query)) {
          return { count: 0, limit: 25, last_page: 1, total: 0, result: [] };
        }
        const page = Number(query.page ?? 1);
        return {
          count: 1,
          limit: 25,
          last_page: 8,
          total: 200,
          result: [
            {
              id: 5000 + page,
              name: `Launch ${page}`,
              slug: `launch-${page}`,
              sort_date: '1700000000',
              provider: { id: 1, name: 'SpaceX', slug: 'spacex' },
              vehicle: { id: 1, name: 'Falcon 9', slug: 'falcon-9' },
              pad: {
                id: 1,
                name: 'SLC-40',
                location: { id: 1, name: 'Cape Canaveral', slug: 'cape-canaveral' },
              },
              tags: [],
            },
          ],
        };
      },
    );

    vi.useFakeTimers({ toFake: ['Date'] });
    const backfillStartedAt = Date.parse('2026-12-01T10:00:00Z');
    vi.setSystemTime(backfillStartedAt);
    await expect(service.resolveLaunchSlugById(999_999, 'k')).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );

    vi.setSystemTime(backfillStartedAt + 3 * 60 * 60 * 1000);
    await expect(service.resolveLaunchSlugById(999_999, 'k')).resolves.toBeNull();

    const state = await repository.getSyncState('launch_backfill');
    expect(state).toMatchObject({
      complete: true,
      lastSyncedAt: backfillStartedAt,
    });
  });

  it('resumes multi-page modified_since refresh across requests without advancing backfill watermark prematurely', async () => {
    const configService = (
      service as unknown as { configService: ConfigService }
    ).configService;
    const appConfig = configService.getOrThrow<{
      entityIndexTtlMs: number;
      launchUpcomingIndexTtlMs: number;
      launchBackfillTtlMs: number;
      launchBackfillMaxPagesPerRequest: number;
    }>(APP_CONFIG_KEY);
    appConfig.launchBackfillMaxPagesPerRequest = 2;

    vi.useFakeTimers({ toFake: ['Date'] });
    const refreshStartedAt = Date.parse('2026-12-01T10:00:00Z');
    vi.setSystemTime(refreshStartedAt);

    const expiredTimestamp = Date.now() - 120_000;
    const expectedModifiedSince = new Date(expiredTimestamp).toISOString();

    await repository.upsertSyncState({
      scope: 'launch_upcoming',
      lastSyncedAt: Date.now(),
      nextPage: 2,
      totalPages: 1,
      complete: true,
    });
    await repository.upsertSyncState({
      scope: 'launch_backfill',
      lastSyncedAt: expiredTimestamp,
      nextPage: 5,
      totalPages: 4,
      complete: true,
    });

    fetchEntityMock.mockImplementation(
      async (
        _endpoint: string,
        query: Record<string, unknown>,
      ): Promise<Record<string, unknown>> => {
        const page = Number(query.page ?? 1);
        const launchId = page === 3 ? 8888 : 8800 + page;
        return {
          count: 1,
          limit: 25,
          last_page: 3,
          total: 3,
          result: [
            {
              id: launchId,
              name: `Modified Launch ${launchId}`,
              slug: `modified-launch-${launchId}`,
              sort_date: '1700000000',
              date_str: '2023-11-14',
              provider: { id: 1, name: 'SpaceX', slug: 'spacex' },
              vehicle: { id: 1, name: 'Falcon 9', slug: 'falcon-9' },
              pad: {
                id: 1,
                name: 'SLC-40',
                location: {
                  id: 1,
                  name: 'Cape Canaveral',
                  slug: 'cape-canaveral',
                },
              },
              tags: [],
            },
          ],
        };
      },
    );

    await expect(service.resolveLaunchSlugById(8888, 'k')).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );

    const backfillMid = await repository.getSyncState('launch_backfill');
    expect(backfillMid?.lastSyncedAt).toBe(expiredTimestamp);

    const refreshMid = await repository.getSyncState('launch_backfill_refresh');
    expect(refreshMid).toMatchObject({
      lastSyncedAt: expiredTimestamp,
      nextPage: 3,
      totalPages: 3,
      complete: false,
    });

    // The refresh resumes hours later; launches modified in between must be re-scanned next time.
    vi.setSystemTime(refreshStartedAt + 3 * 60 * 60 * 1000);
    await repository.upsertSyncState({
      scope: 'launch_upcoming',
      lastSyncedAt: Date.now(),
      nextPage: 2,
      totalPages: 1,
      complete: true,
    });
    const slug = await service.resolveLaunchSlugById(8888, 'k');
    expect(slug).toBe('modified-launch-8888');
    expect(fetchEntityMock).toHaveBeenLastCalledWith(
      'launches',
      expect.objectContaining({
        modified_since: expectedModifiedSince,
        page: 3,
      }),
      'k',
    );

    const refreshEnd = await repository.getSyncState('launch_backfill_refresh');
    expect(refreshEnd).toMatchObject({
      complete: true,
      nextPage: 4,
      totalPages: 3,
    });

    const backfillEnd = await repository.getSyncState('launch_backfill');
    expect(backfillEnd!.lastSyncedAt).toBe(refreshStartedAt);
    vi.useRealTimers();
    expect(backfillEnd).toMatchObject({
      nextPage: 5,
      totalPages: 4,
      complete: true,
    });
  });

  it('refreshes expired completed backfill with modified_since without resetting nextPage', async () => {
    fetchEntityMock.mockImplementation(
      async (
        _endpoint: string,
        query: Record<string, unknown>,
      ): Promise<Record<string, unknown>> => {
        if (!('after_date' in query) && !('modified_since' in query)) {
          return {
            count: 0,
            limit: 25,
            last_page: 1,
            total: 0,
            result: [],
          };
        }

        if ('modified_since' in query) {
          return {
            count: 1,
            limit: 25,
            last_page: 1,
            total: 1,
            result: [
              {
                id: 8888,
                name: 'Modified Launch 8888',
                slug: 'modified-launch-8888',
                sort_date: '1700000000',
                date_str: '2023-11-14',
                provider: { id: 1, name: 'SpaceX', slug: 'spacex' },
                vehicle: { id: 1, name: 'Falcon 9', slug: 'falcon-9' },
                pad: {
                  id: 1,
                  name: 'SLC-40',
                  location: {
                    id: 1,
                    name: 'Cape Canaveral',
                    slug: 'cape-canaveral',
                  },
                },
                tags: [],
              },
            ],
          };
        }

        const page = Number(query.page ?? 1);
        const launchId = 6100 + page;
        return {
          count: 1,
          limit: 25,
          last_page: 2,
          total: 2,
          result: [
            {
              id: launchId,
              name: `Launch ${launchId}`,
              slug: `launch-${launchId}`,
              sort_date: '1700000000',
              date_str: '2023-11-14',
              provider: { id: 1, name: 'SpaceX', slug: 'spacex' },
              vehicle: { id: 1, name: 'Falcon 9', slug: 'falcon-9' },
              pad: {
                id: 1,
                name: 'SLC-40',
                location: {
                  id: 1,
                  name: 'Cape Canaveral',
                  slug: 'cape-canaveral',
                },
              },
              tags: [],
            },
          ],
        };
      },
    );

    expect(await service.resolveLaunchSlugById(6102, 'k')).toBe('launch-6102');
    const completedState = await repository.getSyncState('launch_backfill');
    expect(completedState).toMatchObject({
      nextPage: 3,
      totalPages: 2,
      complete: true,
    });

    await repository.upsertSyncState({
      scope: 'launch_backfill',
      nextPage: completedState!.nextPage,
      totalPages: completedState!.totalPages,
      complete: true,
      lastSyncedAt: Date.now() - 120_000,
    });

    fetchEntityMock.mockClear();

    expect(await service.resolveLaunchSlugById(8888, 'k')).toBe(
      'modified-launch-8888',
    );
    expect(fetchEntityMock).toHaveBeenCalledWith(
      'launches',
      expect.objectContaining({
        modified_since: expect.any(String),
        page: 1,
      }),
      'k',
    );
    const refreshedState = await repository.getSyncState('launch_backfill');
    expect(refreshedState).toMatchObject({
      nextPage: 3,
      totalPages: 2,
      complete: true,
    });
  });

  it('isolates single-flight upstream failures across three or more concurrent callers', async () => {
    let markBadStarted!: () => void;
    const badStarted = new Promise<void>((resolve) => {
      markBadStarted = resolve;
    });
    let releaseBadRequest!: () => void;
    const badGate = new Promise<void>((resolve) => {
      releaseBadRequest = resolve;
    });

    fetchEntityMock.mockImplementation(
      async (
        _endpoint: string,
        query: Record<string, unknown>,
        apiKey: string,
      ): Promise<Record<string, unknown>> => {
        if (apiKey === 'bad-key-1') {
          markBadStarted();
          await badGate;
          throw new Error('Upstream rejected bad-key-1');
        }
        if (apiKey.startsWith('bad-key-')) {
          await new Promise((resolve) => setTimeout(resolve, 5));
          throw new Error(`Upstream rejected ${apiKey}`);
        }

        if (!('after_date' in query)) {
          return {
            count: 1,
            limit: 25,
            last_page: 1,
            total: 1,
            result: [
              {
                id: 7001,
                name: 'Recovered Launch',
                slug: 'recovered-launch',
                sort_date: '1900000000',
                date_str: '2030-03-16',
                provider: { id: 1, name: 'SpaceX', slug: 'spacex' },
                vehicle: { id: 1, name: 'Falcon 9', slug: 'falcon-9' },
                pad: {
                  id: 1,
                  name: 'SLC-40',
                  location: {
                    id: 1,
                    name: 'Cape Canaveral',
                    slug: 'cape-canaveral',
                  },
                },
                tags: [],
              },
            ],
          };
        }

        return { count: 0, limit: 25, last_page: 1, total: 0, result: [] };
      },
    );

    const caller1 = service.resolveLaunchSlugById(7001, 'bad-key-1');
    await badStarted;

    const caller2 = service.resolveLaunchSlugById(7001, 'bad-key-2');
    const caller3 = service.resolveLaunchSlugById(7001, 'bad-key-3');
    const caller4 = service.resolveLaunchSlugById(7001, 'good-key-1');
    const caller5 = service.resolveLaunchSlugById(7001, 'good-key-2');

    await new Promise((resolve) => setTimeout(resolve, 10));
    releaseBadRequest();

    await expect(caller1).rejects.toThrow('Upstream rejected bad-key-1');
    await expect(caller2).rejects.toThrow('Upstream rejected bad-key-2');
    await expect(caller3).rejects.toThrow('Upstream rejected bad-key-3');
    await expect(caller4).resolves.toBe('recovered-launch');
    await expect(caller5).resolves.toBe('recovered-launch');
  });
});
