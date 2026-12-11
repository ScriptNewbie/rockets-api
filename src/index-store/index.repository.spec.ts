import { createClient, type Client } from '@libsql/client';
import { drizzle } from 'drizzle-orm/libsql';
import { initializeIndexSchema, type DrizzleDb } from '../database/database.module.js';
import * as schema from '../database/schema.js';
import { IndexRepository } from './index.repository.js';

describe('IndexRepository', () => {
  let client: Client;
  let db: DrizzleDb;
  let repository: IndexRepository;

  beforeEach(async () => {
    client = createClient({ url: ':memory:' });
    await initializeIndexSchema(client);
    db = drizzle(client, { schema });
    repository = new IndexRepository(db);
  });

  afterEach(() => {
    client.close();
  });

  it('upserts and resolves entity slugs case-insensitively', async () => {
    await repository.upsertEntitySlugs([
      {
        entityType: 'vehicle',
        entityId: 1,
        slug: 'Falcon-9',
        canonicalName: 'Falcon 9',
        slugSource: 'upstream',
      },
      {
        entityType: 'vehicle',
        entityId: 18,
        slug: 'electron',
        canonicalName: 'Electron',
        slugSource: 'generated',
      },
    ]);

    expect(await repository.findEntityIdBySlug('vehicle', 'falcon-9')).toBe(1);
    expect(await repository.findEntityIdBySlug('vehicle', 'FALCON-9')).toBe(1);
    expect(await repository.findEntitySlugById('vehicle', 18)).toBe('electron');

    const map = await repository.findEntitySlugsByIds('vehicle', [1, 18, 999]);
    expect(map.get(1)).toBe('falcon-9');
    expect(map.get(18)).toBe('electron');
    expect(map.has(999)).toBe(false);
  });

  it('preserves authoritative upstream slugs over generated slugs', async () => {
    await repository.upsertEntitySlugs([
      {
        entityType: 'vehicle',
        entityId: 59,
        slug: 'long-march-4b-official',
        canonicalName: 'Long March 4B',
        slugSource: 'upstream',
      },
    ]);

    await repository.upsertEntitySlugs([
      {
        entityType: 'vehicle',
        entityId: 59,
        slug: 'long-march-4b',
        canonicalName: 'Long March 4B',
        slugSource: 'generated',
      },
    ]);

    expect(await repository.findEntitySlugById('vehicle', 59)).toBe(
      'long-march-4b-official',
    );
  });

  it('disambiguates colliding generated slugs by appending entityId', async () => {
    await repository.upsertEntitySlugs([
      {
        entityType: 'pad',
        entityId: 54,
        slug: 'pad-tbd',
        canonicalName: 'Pad TBD',
        slugSource: 'generated',
      },
      {
        entityType: 'pad',
        entityId: 88,
        slug: 'pad-tbd',
        canonicalName: 'Pad TBD',
        slugSource: 'generated',
      },
    ]);

    expect(await repository.findEntityIdBySlug('pad', 'pad-tbd')).toBe(54);
    expect(await repository.findEntityIdBySlug('pad', 'pad-tbd-88')).toBe(88);
  });

  it('relocates a conflicting generated slug when an upstream slug claims it', async () => {
    await repository.upsertEntitySlugs([
      {
        entityType: 'location',
        entityId: 99,
        slug: 'vandenberg-sfb',
        canonicalName: 'Generated Site',
        slugSource: 'generated',
      },
    ]);

    await repository.upsertEntitySlugs([
      {
        entityType: 'location',
        entityId: 60,
        slug: 'vandenberg-sfb',
        canonicalName: 'Vandenberg SFB',
        slugSource: 'upstream',
      },
    ]);

    expect(await repository.findEntityIdBySlug('location', 'vandenberg-sfb')).toBe(
      60,
    );
    expect(
      await repository.findEntityIdBySlug('location', 'vandenberg-sfb-99'),
    ).toBe(99);
  });

  it('disambiguates multi-way slug collisions when the fallback slug is also taken', async () => {
    await repository.upsertEntitySlugs([
      {
        entityType: 'pad',
        entityId: 54,
        slug: 'pad-tbd',
        canonicalName: 'Pad TBD 1',
        slugSource: 'generated',
      },
      {
        entityType: 'pad',
        entityId: 100,
        slug: 'pad-tbd-88',
        canonicalName: 'Existing Suffixed Pad',
        slugSource: 'generated',
      },
      {
        entityType: 'pad',
        entityId: 88,
        slug: 'pad-tbd',
        canonicalName: 'Pad TBD 2',
        slugSource: 'generated',
      },
    ]);

    expect(await repository.findEntityIdBySlug('pad', 'pad-tbd')).toBe(54);
    expect(await repository.findEntityIdBySlug('pad', 'pad-tbd-88')).toBe(100);
    expect(await repository.findEntityIdBySlug('pad', 'pad-tbd-88-2')).toBe(88);
  });

  it('stores, updates, and deletes launch index mappings', async () => {
    await repository.upsertLaunchIndex([
      {
        id: 6338,
        slug: 'nrol-53',
        cosparId: null,
        sortTimestamp: 1796997600,
      },
      {
        id: 6137,
        slug: 'explorer-i',
        cosparId: '1958-001',
        sortTimestamp: -375999124,
      },
    ]);

    expect(await repository.findLaunchSlugById(6338)).toBe('nrol-53');
    expect(await repository.findLaunchSlugById(6137)).toBe('explorer-i');

    await repository.deleteLaunchIndex(6338);
    expect(await repository.findLaunchSlugById(6338)).toBeNull();
  });

  it('persists sync state and responds to ping', async () => {
    expect(await repository.getSyncState('launch_backfill')).toBeNull();

    await repository.upsertSyncState({
      scope: 'launch_backfill',
      lastSyncedAt: 1700000000000,
      nextPage: 4,
      totalPages: 206,
      complete: false,
      startedAt: null,
    });

    expect(await repository.getSyncState('launch_backfill')).toEqual({
      scope: 'launch_backfill',
      lastSyncedAt: 1700000000000,
      nextPage: 4,
      totalPages: 206,
      complete: false,
      startedAt: null,
    });

    expect(await repository.ping()).toBe(true);
  });

  it('adds started_at to an index_sync_state table created by an older schema', async () => {
    const legacy = createClient({ url: ':memory:' });
    try {
      await legacy.execute(`CREATE TABLE index_sync_state (
        scope TEXT PRIMARY KEY,
        last_synced_at INTEGER NOT NULL,
        next_page INTEGER NOT NULL DEFAULT 1,
        total_pages INTEGER,
        complete INTEGER NOT NULL DEFAULT 0
      )`);
      await legacy.execute(
        "INSERT INTO index_sync_state (scope, last_synced_at) VALUES ('launch_backfill', 42)",
      );

      await initializeIndexSchema(legacy);
      await initializeIndexSchema(legacy);

      const legacyRepo = new IndexRepository(drizzle(legacy, { schema }));
      expect(await legacyRepo.getSyncState('launch_backfill')).toMatchObject({
        lastSyncedAt: 42,
        startedAt: null,
      });
    } finally {
      legacy.close();
    }
  });
});
