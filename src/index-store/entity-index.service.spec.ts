import { createClient, type Client } from '@libsql/client';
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

    const configService = {
      getOrThrow: vi.fn().mockImplementation((key: string) => {
        if (key === APP_CONFIG_KEY) {
          return {
            entityIndexTtlMs: 60_000,
            launchUpcomingIndexTtlMs: 60_000,
            launchBackfillTtlMs: 60_000,
          };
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
});
