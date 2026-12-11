import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { fetchPagesInBatches } from '../common/async-batch.util.js';
import { getAppConfig } from '../config/app.config.js';
import type { IndexedEntityType } from '../database/schema.js';
import { buildPadSlug, slugify } from '../domain/slugify.js';
import { RocketLaunchClient } from '../upstream/rocket-launch.client.js';
import type {
  UpstreamCompany,
  UpstreamEndpoint,
  UpstreamLaunch,
  UpstreamLocation,
  UpstreamMission,
  UpstreamPad,
  UpstreamTag,
  UpstreamVehicle,
} from '../upstream/upstream.types.js';
import {
  IndexRepository,
  type EntitySlugUpsert,
  type LaunchIndexUpsert,
} from './index.repository.js';

const ENTITY_TO_ENDPOINT: Record<IndexedEntityType, UpstreamEndpoint> = {
  company: 'companies',
  vehicle: 'vehicles',
  location: 'locations',
  pad: 'pads',
  tag: 'tags',
};

const REFERENCE_BATCH_SIZE = 3;
const LAUNCH_BACKFILL_BATCH_SIZE = 4;

function buildPageRange(startPage: number, endPage: number): number[] {
  if (endPage < startPage) {
    return [];
  }
  return Array.from(
    { length: endPage - startPage + 1 },
    (_, offset) => startPage + offset,
  );
}

/**
 * Solves upstream identifier blind spots (missing slug filters, missing launch ID lookups)
 * via passive indexing of live responses and lazy single-flight index syncing.
 */
@Injectable()
export class EntityIndexService {
  private readonly inflightSyncs = new Map<string, Promise<void>>();

  constructor(
    private readonly repository: IndexRepository,
    private readonly upstreamClient: RocketLaunchClient,
    private readonly configService: ConfigService,
  ) {}

  async recordLaunches(launches: readonly UpstreamLaunch[]): Promise<void> {
    if (launches.length === 0) {
      return;
    }

    const launchEntries: LaunchIndexUpsert[] = [];
    const slugEntries: EntitySlugUpsert[] = [];

    for (const launch of launches) {
      const sortNum = Number(launch.sort_date);
      launchEntries.push({
        id: launch.id,
        slug: launch.slug,
        cosparId:
          typeof launch.cospar_id === 'string' && launch.cospar_id.trim()
            ? launch.cospar_id.trim()
            : null,
        sortTimestamp: Number.isFinite(sortNum) ? Math.trunc(sortNum) : null,
      });

      if (launch.provider?.id && launch.provider.slug) {
        slugEntries.push({
          entityType: 'company',
          entityId: launch.provider.id,
          slug: launch.provider.slug,
          canonicalName: launch.provider.name,
          slugSource: 'upstream',
        });
      }

      if (launch.vehicle?.id && launch.vehicle.slug) {
        slugEntries.push({
          entityType: 'vehicle',
          entityId: launch.vehicle.id,
          slug: launch.vehicle.slug,
          canonicalName: launch.vehicle.name,
          slugSource: 'upstream',
        });
      }

      if (launch.pad?.location?.id && launch.pad.location.slug) {
        slugEntries.push({
          entityType: 'location',
          entityId: launch.pad.location.id,
          slug: launch.pad.location.slug,
          canonicalName: launch.pad.location.name,
          slugSource: 'upstream',
        });
      }

      if (launch.pad?.id && launch.pad.location) {
        const padFullName = `${launch.pad.name}, ${launch.pad.location.name}`;
        slugEntries.push({
          entityType: 'pad',
          entityId: launch.pad.id,
          slug: buildPadSlug(launch.pad.name, launch.pad.location.name),
          canonicalName: padFullName,
          slugSource: 'generated',
        });
      }

      for (const tag of launch.tags ?? []) {
        slugEntries.push({
          entityType: 'tag',
          entityId: tag.id,
          slug: slugify(tag.text),
          canonicalName: tag.text,
          slugSource: 'generated',
        });
      }
    }

    await this.repository.upsertLaunchIndex(launchEntries);
    await this.repository.upsertEntitySlugs(slugEntries);
  }

  async recordCompanies(companies: readonly UpstreamCompany[]): Promise<void> {
    await this.repository.upsertEntitySlugs(
      companies.map((company) => ({
        entityType: 'company',
        entityId: company.id,
        slug: company.slug,
        canonicalName: company.name,
        slugSource: 'upstream',
      })),
    );
  }

  async recordVehicles(vehicles: readonly UpstreamVehicle[]): Promise<void> {
    const entries: EntitySlugUpsert[] = [];
    for (const vehicle of vehicles) {
      entries.push({
        entityType: 'vehicle',
        entityId: vehicle.id,
        slug: slugify(vehicle.name),
        canonicalName: vehicle.name,
        slugSource: 'generated',
      });
      if (vehicle.company?.id) {
        entries.push({
          entityType: 'company',
          entityId: vehicle.company.id,
          slug: slugify(vehicle.company.name),
          canonicalName: vehicle.company.name,
          slugSource: 'generated',
        });
      }
    }
    await this.repository.upsertEntitySlugs(entries);
  }

  async recordLocations(locations: readonly UpstreamLocation[]): Promise<void> {
    await this.repository.upsertEntitySlugs(
      locations.map((location) => ({
        entityType: 'location',
        entityId: location.id,
        slug: slugify(location.name),
        canonicalName: location.name,
        slugSource: 'generated',
      })),
    );
  }

  async recordPads(pads: readonly UpstreamPad[]): Promise<void> {
    const entries: EntitySlugUpsert[] = [];
    for (const pad of pads) {
      const fullName = pad.full_name?.trim() || `${pad.name}, ${pad.location.name}`;
      entries.push({
        entityType: 'pad',
        entityId: pad.id,
        slug: buildPadSlug(pad.name, pad.location.name),
        canonicalName: fullName,
        slugSource: 'generated',
      });
      if (pad.location?.id) {
        entries.push({
          entityType: 'location',
          entityId: pad.location.id,
          slug: slugify(pad.location.name),
          canonicalName: pad.location.name,
          slugSource: 'generated',
        });
      }
    }
    await this.repository.upsertEntitySlugs(entries);
  }

  async recordTags(tags: readonly UpstreamTag[]): Promise<void> {
    await this.repository.upsertEntitySlugs(
      tags.map((tag) => ({
        entityType: 'tag',
        entityId: tag.id,
        slug: tag.slug?.trim() || slugify(tag.text),
        canonicalName: tag.text,
        slugSource: tag.slug?.trim() ? 'upstream' : 'generated',
      })),
    );
  }

  async recordMissions(missions: readonly UpstreamMission[]): Promise<void> {
    const entries: EntitySlugUpsert[] = [];
    for (const mission of missions) {
      if (mission.company?.id) {
        entries.push({
          entityType: 'company',
          entityId: mission.company.id,
          slug: slugify(mission.company.name),
          canonicalName: mission.company.name,
          slugSource: 'generated',
        });
      }
    }
    await this.repository.upsertEntitySlugs(entries);
  }

  async getEntitySlugsByIds(
    entityType: IndexedEntityType,
    ids: readonly number[],
  ): Promise<Map<number, string>> {
    return this.repository.findEntitySlugsByIds(entityType, ids);
  }

  async getEntitySlugById(
    entityType: IndexedEntityType,
    id: number,
  ): Promise<string | null> {
    return this.repository.findEntitySlugById(entityType, id);
  }

  async resolveEntityIdBySlug(
    entityType: IndexedEntityType,
    slug: string,
    apiKey: string,
  ): Promise<number | null> {
    const normalizedSlug = slug.trim().toLowerCase();
    if (!normalizedSlug) {
      return null;
    }

    const existingId = await this.repository.findEntityIdBySlug(
      entityType,
      normalizedSlug,
    );
    if (existingId !== null) {
      return existingId;
    }

    // Companies support direct upstream `?slug=` lookup in a single request.
    if (entityType === 'company') {
      const direct = await this.upstreamClient.fetchEntity<UpstreamCompany>(
        'companies',
        { slug: normalizedSlug },
        apiKey,
      );
      await this.recordCompanies(direct.result);
      const exact = direct.result.find(
        (company) => company.slug.toLowerCase() === normalizedSlug,
      );
      return exact?.id ?? null;
    }

    const { entityIndexTtlMs } = getAppConfig(this.configService);
    const syncState = await this.repository.getSyncState(entityType);
    const isFresh =
      syncState !== null &&
      syncState.complete &&
      Date.now() - syncState.lastSyncedAt <= entityIndexTtlMs;

    if (!isFresh) {
      await this.runSingleFlight(`entity:${entityType}`, () =>
        this.syncEntityIndex(entityType, apiKey),
      );
      return this.repository.findEntityIdBySlug(entityType, normalizedSlug);
    }

    return null;
  }

  async invalidateEntity(
    entityType: IndexedEntityType,
    entityId: number,
  ): Promise<void> {
    await this.repository.deleteEntitySlug(entityType, entityId);
  }

  async resolveLaunchSlugById(
    id: number,
    apiKey: string,
    options?: { hintName?: string },
  ): Promise<string | null> {
    if (!Number.isSafeInteger(id) || id <= 0) {
      return null;
    }

    const cached = await this.repository.findLaunchSlugById(id);
    if (cached) {
      return cached;
    }

    // Fast path for mission -> launch lookups: 1 upstream search usually yields the launch immediately.
    if (options?.hintName?.trim()) {
      const searchResult =
        await this.upstreamClient.fetchEntity<UpstreamLaunch>(
          'launches',
          {
            after_date: '1900-01-01',
            search: options.hintName.trim(),
            limit: 25,
          },
          apiKey,
        );
      await this.recordLaunches(searchResult.result);
      const hit = searchResult.result.find((launch) => launch.id === id);
      if (hit) {
        return hit.slug;
      }
      const afterSearch = await this.repository.findLaunchSlugById(id);
      if (afterSearch) {
        return afterSearch;
      }
    }

    const {
      launchUpcomingIndexTtlMs,
      launchBackfillTtlMs,
      launchBackfillMaxPagesPerRequest,
    } = getAppConfig(this.configService);

    const upcomingState = await this.repository.getSyncState('launch_upcoming');
    const isUpcomingFresh =
      upcomingState !== null &&
      upcomingState.complete &&
      Date.now() - upcomingState.lastSyncedAt <= launchUpcomingIndexTtlMs;

    if (!isUpcomingFresh) {
      await this.runSingleFlight('launch_upcoming', () =>
        this.syncUpcomingLaunches(apiKey),
      );
      const fromUpcoming = await this.repository.findLaunchSlugById(id);
      if (fromUpcoming) {
        return fromUpcoming;
      }
    }

    let pagesScanned = 0;

    while (pagesScanned < launchBackfillMaxPagesPerRequest) {
      const backfillState =
        await this.repository.getSyncState('launch_backfill');

      if (backfillState?.complete) {
        if (Date.now() - backfillState.lastSyncedAt <= launchBackfillTtlMs) {
          return null;
        }

        await this.runSingleFlight('launch_backfill_refresh', () =>
          this.refreshModifiedLaunches(
            backfillState.lastSyncedAt,
            backfillState.nextPage,
            backfillState.totalPages,
            launchBackfillMaxPagesPerRequest,
            apiKey,
          ),
        );
        return this.repository.findLaunchSlugById(id);
      }

      const remainingBudget = launchBackfillMaxPagesPerRequest - pagesScanned;
      const batchSize = Math.min(LAUNCH_BACKFILL_BATCH_SIZE, remainingBudget);
      const beforeNextPage = backfillState?.nextPage ?? 1;

      await this.runSingleFlight('launch_backfill', () =>
        this.advanceLaunchBackfillBatch(batchSize, apiKey),
      );

      const resolved = await this.repository.findLaunchSlugById(id);
      if (resolved) {
        return resolved;
      }

      const updatedState =
        await this.repository.getSyncState('launch_backfill');
      if (updatedState?.complete) {
        return null;
      }

      pagesScanned += Math.max(
        1,
        (updatedState?.nextPage ?? beforeNextPage + 1) - beforeNextPage,
      );
    }

    return null;
  }

  async invalidateLaunch(id: number): Promise<void> {
    await this.repository.deleteLaunchIndex(id);
  }

  private async syncEntityIndex(
    entityType: IndexedEntityType,
    apiKey: string,
  ): Promise<void> {
    const endpoint = ENTITY_TO_ENDPOINT[entityType];
    const firstPage = await this.fetchAndRecordReferencePage(
      entityType,
      endpoint,
      1,
      apiKey,
    );
    const totalPages = Math.max(1, firstPage.last_page);

    await fetchPagesInBatches(
      buildPageRange(2, totalPages),
      REFERENCE_BATCH_SIZE,
      (targetPage) =>
        this.fetchAndRecordReferencePage(
          entityType,
          endpoint,
          targetPage,
          apiKey,
        ),
    );

    await this.repository.upsertSyncState({
      scope: entityType,
      lastSyncedAt: Date.now(),
      nextPage: totalPages + 1,
      totalPages,
      complete: true,
    });
  }

  private async fetchAndRecordReferencePage(
    entityType: IndexedEntityType,
    endpoint: UpstreamEndpoint,
    page: number,
    apiKey: string,
  ) {
    const envelope = await this.upstreamClient.fetchEntity<unknown>(
      endpoint,
      { page, limit: 25 },
      apiKey,
    );

    switch (entityType) {
      case 'company':
        await this.recordCompanies(envelope.result as UpstreamCompany[]);
        break;
      case 'vehicle':
        await this.recordVehicles(envelope.result as UpstreamVehicle[]);
        break;
      case 'location':
        await this.recordLocations(envelope.result as UpstreamLocation[]);
        break;
      case 'pad':
        await this.recordPads(envelope.result as UpstreamPad[]);
        break;
      case 'tag':
        await this.recordTags(envelope.result as UpstreamTag[]);
        break;
    }

    return envelope;
  }

  private async syncUpcomingLaunches(apiKey: string): Promise<void> {
    const firstPage = await this.upstreamClient.fetchEntity<UpstreamLaunch>(
      'launches',
      { page: 1, limit: 25 },
      apiKey,
    );
    await this.recordLaunches(firstPage.result);

    const totalPages = Math.max(1, firstPage.last_page);
    const restPages = await fetchPagesInBatches(
      buildPageRange(2, totalPages),
      REFERENCE_BATCH_SIZE,
      (targetPage) =>
        this.upstreamClient.fetchEntity<UpstreamLaunch>(
          'launches',
          { page: targetPage, limit: 25 },
          apiKey,
        ),
    );
    await this.recordLaunches(restPages.flatMap((res) => res.result));

    await this.repository.upsertSyncState({
      scope: 'launch_upcoming',
      lastSyncedAt: Date.now(),
      nextPage: totalPages + 1,
      totalPages,
      complete: true,
    });
  }

  private async refreshModifiedLaunches(
    lastSyncedAt: number,
    preservedNextPage: number,
    preservedTotalPages: number | null,
    maxPages: number,
    apiKey: string,
  ): Promise<void> {
    const modifiedSince = new Date(lastSyncedAt).toISOString();
    const firstPage = await this.upstreamClient.fetchEntity<UpstreamLaunch>(
      'launches',
      {
        after_date: '1900-01-01',
        modified_since: modifiedSince,
        direction: 'desc',
        page: 1,
        limit: 25,
      },
      apiKey,
    );
    await this.recordLaunches(firstPage.result);

    const endPage = Math.min(Math.max(1, firstPage.last_page), maxPages);
    const restPages = await fetchPagesInBatches(
      buildPageRange(2, endPage),
      LAUNCH_BACKFILL_BATCH_SIZE,
      (page) =>
        this.upstreamClient.fetchEntity<UpstreamLaunch>(
          'launches',
          {
            after_date: '1900-01-01',
            modified_since: modifiedSince,
            direction: 'desc',
            page,
            limit: 25,
          },
          apiKey,
        ),
    );
    await this.recordLaunches(restPages.flatMap((res) => res.result));

    await this.repository.upsertSyncState({
      scope: 'launch_backfill',
      lastSyncedAt: Date.now(),
      nextPage: preservedNextPage,
      totalPages: preservedTotalPages,
      complete: true,
    });
  }

  private async advanceLaunchBackfillBatch(
    batchSize: number,
    apiKey: string,
  ): Promise<void> {
    const current = await this.repository.getSyncState('launch_backfill');
    if (current?.complete) {
      return;
    }

    const startPage = Math.max(1, current?.nextPage ?? 1);
    let knownTotalPages = current?.totalPages ?? null;
    const launchesToRecord: UpstreamLaunch[] = [];
    let highestPageFetched = startPage;

    if (knownTotalPages === null) {
      const first = await this.upstreamClient.fetchEntity<UpstreamLaunch>(
        'launches',
        {
          after_date: '1900-01-01',
          direction: 'desc',
          page: startPage,
          limit: 25,
        },
        apiKey,
      );
      launchesToRecord.push(...first.result);
      knownTotalPages = Math.max(1, first.last_page);
      highestPageFetched = startPage;

      const endPage = Math.min(knownTotalPages, startPage + batchSize - 1);
      const remainingPages = buildPageRange(startPage + 1, endPage);
      if (remainingPages.length > 0) {
        const rest = await fetchPagesInBatches(
          remainingPages,
          LAUNCH_BACKFILL_BATCH_SIZE,
          (page) =>
            this.upstreamClient.fetchEntity<UpstreamLaunch>(
              'launches',
              {
                after_date: '1900-01-01',
                direction: 'desc',
                page,
                limit: 25,
              },
              apiKey,
            ),
        );
        for (const pageResult of rest) {
          launchesToRecord.push(...pageResult.result);
          knownTotalPages = Math.max(knownTotalPages, pageResult.last_page);
        }
        highestPageFetched = remainingPages[remainingPages.length - 1];
      }
    } else {
      const endPage = Math.min(knownTotalPages, startPage + batchSize - 1);
      const batchPages = buildPageRange(startPage, endPage);

      if (batchPages.length === 0) {
        await this.repository.upsertSyncState({
          scope: 'launch_backfill',
          lastSyncedAt: Date.now(),
          nextPage: knownTotalPages + 1,
          totalPages: knownTotalPages,
          complete: true,
        });
        return;
      }

      const results = await fetchPagesInBatches(
        batchPages,
        LAUNCH_BACKFILL_BATCH_SIZE,
        (page) =>
          this.upstreamClient.fetchEntity<UpstreamLaunch>(
            'launches',
            {
              after_date: '1900-01-01',
              direction: 'desc',
              page,
              limit: 25,
            },
            apiKey,
          ),
      );
      for (const pageResult of results) {
        launchesToRecord.push(...pageResult.result);
        knownTotalPages = Math.max(knownTotalPages, pageResult.last_page);
      }
      highestPageFetched = batchPages[batchPages.length - 1];
    }

    await this.recordLaunches(launchesToRecord);

    const complete = highestPageFetched >= knownTotalPages;
    await this.repository.upsertSyncState({
      scope: 'launch_backfill',
      lastSyncedAt: Date.now(),
      nextPage: highestPageFetched + 1,
      totalPages: knownTotalPages,
      complete,
    });
  }

  private async runSingleFlight(
    key: string,
    work: () => Promise<void>,
    allowRetry = true,
  ): Promise<void> {
    const existing = this.inflightSyncs.get(key);
    if (existing) {
      try {
        await existing;
        return;
      } catch (error) {
        if (!allowRetry) {
          throw error;
        }
        return this.runSingleFlight(key, work, false);
      }
    }

    const promise = work().finally(() => {
      if (this.inflightSyncs.get(key) === promise) {
        this.inflightSyncs.delete(key);
      }
    });
    this.inflightSyncs.set(key, promise);
    return promise;
  }
}
