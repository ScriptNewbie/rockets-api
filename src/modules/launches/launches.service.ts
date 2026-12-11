import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { parseIdOrSlug } from '../../common/query.schemas.js';
import { emptyPaginatedResult } from '../../common/rest.response.js';
import type { IndexedEntityType } from '../../database/schema.js';
import type { Launch, PaginatedResult } from '../../domain/models.js';
import { normalizeLaunch, paginateResult } from '../../domain/normalizers.js';
import { EntityIndexService } from '../../index-store/entity-index.service.js';
import { RocketLaunchClient } from '../../upstream/rocket-launch.client.js';
import type { UpstreamLaunch } from '../../upstream/upstream.types.js';

export interface LaunchesFilter {
  page?: number;
  limit?: number;
  scope?: 'upcoming' | 'past' | 'all';
  direction?: 'asc' | 'desc';
  afterDate?: string;
  beforeDate?: string;
  modifiedSince?: string;
  cosparId?: string;
  providerId?: number;
  providerSlug?: string;
  vehicleId?: number;
  vehicleSlug?: string;
  locationId?: number;
  locationSlug?: string;
  padId?: number;
  padSlug?: string;
  tagId?: number;
  tagSlug?: string;
  state?: string;
  country?: string;
  search?: string;
}

@Injectable()
export class LaunchesService {
  constructor(
    private readonly upstreamClient: RocketLaunchClient,
    private readonly entityIndex: EntityIndexService,
  ) {}

  async findAll(
    filter: LaunchesFilter,
    apiKey: string,
  ): Promise<PaginatedResult<Launch>> {
    const page = filter.page ?? 1;
    const limit = filter.limit ?? 25;

    if (
      filter.afterDate &&
      filter.beforeDate &&
      filter.afterDate > filter.beforeDate
    ) {
      throw new BadRequestException(
        'afterDate must be on or before beforeDate.',
      );
    }

    const [providerId, vehicleId, locationId, padId, tagId] = await Promise.all(
      [
        this.resolveFilterId(
          'company',
          filter.providerId,
          filter.providerSlug,
          apiKey,
        ),
        this.resolveFilterId(
          'vehicle',
          filter.vehicleId,
          filter.vehicleSlug,
          apiKey,
        ),
        this.resolveFilterId(
          'location',
          filter.locationId,
          filter.locationSlug,
          apiKey,
        ),
        this.resolveFilterId('pad', filter.padId, filter.padSlug, apiKey),
        this.resolveFilterId('tag', filter.tagId, filter.tagSlug, apiKey),
      ],
    );

    if (
      providerId === 'NOMATCH' ||
      vehicleId === 'NOMATCH' ||
      locationId === 'NOMATCH' ||
      padId === 'NOMATCH' ||
      tagId === 'NOMATCH'
    ) {
      return emptyPaginatedResult(page, limit);
    }

    const effectiveScope =
      filter.scope ??
      (filter.afterDate ||
      filter.beforeDate ||
      filter.cosparId ||
      filter.modifiedSince
        ? 'all'
        : 'upcoming');

    const todayUtc = new Date().toISOString().slice(0, 10);
    let afterDate = filter.afterDate;
    let beforeDate = filter.beforeDate;
    let direction = filter.direction;

    if (effectiveScope === 'past') {
      direction ??= 'desc';
      if (afterDate && afterDate > todayUtc) {
        return emptyPaginatedResult(page, limit);
      }
      beforeDate =
        beforeDate && beforeDate <= todayUtc ? beforeDate : todayUtc;
    } else if (effectiveScope === 'all') {
      if (
        !afterDate &&
        !beforeDate &&
        !filter.cosparId &&
        !filter.modifiedSince
      ) {
        afterDate = '1900-01-01';
      }
    } else if (effectiveScope === 'upcoming') {
      if (beforeDate && beforeDate < todayUtc) {
        return emptyPaginatedResult(page, limit);
      }
      if (afterDate && afterDate < todayUtc) {
        afterDate = beforeDate ? todayUtc : undefined;
      } else if (beforeDate && !afterDate) {
        afterDate = todayUtc;
      }
    }

    const envelope = await this.upstreamClient.fetchEntity<UpstreamLaunch>(
      'launches',
      {
        page,
        limit,
        direction,
        after_date: afterDate,
        before_date: beforeDate,
        modified_since: filter.modifiedSince,
        cospar_id: filter.cosparId,
        provider_id: providerId,
        vehicle_id: vehicleId,
        location_id: locationId,
        pad_id: padId,
        tag_id: tagId,
        state_abbr: filter.state,
        country_code: filter.country,
        search: filter.search,
      },
      apiKey,
    );

    const items = await this.indexAndNormalizeLaunches(envelope.result);
    return paginateResult(items, envelope, page);
  }

  async findBySlug(slug: string, apiKey: string): Promise<Launch | null> {
    const normalizedSlug = slug.trim().toLowerCase();
    if (!normalizedSlug) {
      return null;
    }

    const envelope = await this.upstreamClient.fetchEntity<UpstreamLaunch>(
      'launches',
      { slug: normalizedSlug, limit: 5 },
      apiKey,
    );

    const items = await this.indexAndNormalizeLaunches(envelope.result);
    return (
      items.find((launch) => launch.slug.toLowerCase() === normalizedSlug) ??
      null
    );
  }

  async findByCosparId(
    cosparId: string,
    apiKey: string,
  ): Promise<Launch | null> {
    const trimmed = cosparId.trim();
    if (!trimmed) {
      return null;
    }

    const envelope = await this.upstreamClient.fetchEntity<UpstreamLaunch>(
      'launches',
      { cospar_id: trimmed, limit: 5 },
      apiKey,
    );

    const items = await this.indexAndNormalizeLaunches(envelope.result);
    const normalizedCospar = trimmed.toLowerCase();
    return (
      items.find(
        (launch) => launch.cosparId?.toLowerCase() === normalizedCospar,
      ) ?? null
    );
  }

  async getByCosparIdOrThrow(
    cosparId: string,
    apiKey: string,
  ): Promise<Launch> {
    const launch = await this.findByCosparId(cosparId, apiKey);
    if (!launch) {
      throw new NotFoundException(
        `Launch with COSPAR ID "${cosparId}" was not found.`,
      );
    }
    return launch;
  }

  async findById(
    id: number,
    apiKey: string,
    options?: { hintName?: string },
  ): Promise<Launch | null> {
    if (!Number.isSafeInteger(id) || id <= 0) {
      return null;
    }

    const slug = await this.entityIndex.resolveLaunchSlugById(
      id,
      apiKey,
      options,
    );
    if (!slug) {
      return null;
    }

    const launch = await this.findBySlug(slug, apiKey);
    if (launch && launch.id === id) {
      return launch;
    }

    // Cached slug may have drifted upstream; invalidate and resolve once more.
    await this.entityIndex.invalidateLaunch(id);
    const refreshedSlug = await this.entityIndex.resolveLaunchSlugById(
      id,
      apiKey,
      options,
    );
    if (!refreshedSlug) {
      return null;
    }

    const refreshedLaunch = await this.findBySlug(refreshedSlug, apiKey);
    return refreshedLaunch && refreshedLaunch.id === id
      ? refreshedLaunch
      : null;
  }

  async getByIdOrSlugOrThrow(
    idOrSlug: string,
    apiKey: string,
  ): Promise<Launch> {
    const parsed = parseIdOrSlug(idOrSlug);
    const launch =
      parsed.kind === 'id'
        ? await this.findById(parsed.id, apiKey)
        : await this.findBySlug(parsed.slug, apiKey);

    if (!launch) {
      throw new NotFoundException(`Launch "${idOrSlug}" was not found.`);
    }
    return launch;
  }

  private async resolveFilterId(
    entityType: IndexedEntityType,
    explicitId: number | undefined,
    slug: string | undefined,
    apiKey: string,
  ): Promise<number | undefined | 'NOMATCH'> {
    if (!slug) {
      return explicitId;
    }

    const resolvedId = await this.entityIndex.resolveEntityIdBySlug(
      entityType,
      slug,
      apiKey,
    );
    if (resolvedId === null) {
      return 'NOMATCH';
    }
    if (explicitId !== undefined && explicitId !== resolvedId) {
      return 'NOMATCH';
    }
    return resolvedId;
  }

  private async indexAndNormalizeLaunches(
    rawLaunches: readonly UpstreamLaunch[],
  ): Promise<Launch[]> {
    if (rawLaunches.length === 0) {
      return [];
    }

    await this.entityIndex.recordLaunches(rawLaunches);

    const padIds = rawLaunches.map((launch) => launch.pad.id);
    const tagIds = rawLaunches.flatMap((launch) =>
      (launch.tags ?? []).map((tag) => tag.id),
    );
    const [padSlugs, tagSlugs] = await Promise.all([
      this.entityIndex.getEntitySlugsByIds('pad', padIds),
      this.entityIndex.getEntitySlugsByIds('tag', tagIds),
    ]);

    const nowMs = Date.now();
    return rawLaunches.map((raw) => {
      const normalized = normalizeLaunch(raw, nowMs, padSlugs.get(raw.pad.id));
      if (normalized.tags.length === 0) {
        return normalized;
      }
      return {
        ...normalized,
        tags: normalized.tags.map((tag) => ({
          ...tag,
          slug: tagSlugs.get(tag.id) ?? tag.slug,
        })),
      };
    });
  }
}
