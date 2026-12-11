import { Injectable, NotFoundException } from '@nestjs/common';
import { parseIdOrSlug } from '../../common/query.schemas.js';
import type { Location, PaginatedResult } from '../../domain/models.js';
import { normalizeLocation, paginateResult } from '../../domain/normalizers.js';
import { EntityIndexService } from '../../index-store/entity-index.service.js';
import { RocketLaunchClient } from '../../upstream/rocket-launch.client.js';
import type { UpstreamLocation } from '../../upstream/upstream.types.js';

export interface LocationsFilter {
  page?: number;
  limit?: number;
  name?: string;
  state?: string;
  country?: string;
}

@Injectable()
export class LocationsService {
  constructor(
    private readonly upstreamClient: RocketLaunchClient,
    private readonly entityIndex: EntityIndexService,
  ) {}

  async findAll(
    filter: LocationsFilter,
    apiKey: string,
  ): Promise<PaginatedResult<Location>> {
    const page = filter.page ?? 1;
    const limit = filter.limit ?? 25;

    const envelope = await this.upstreamClient.fetchEntity<UpstreamLocation>(
      'locations',
      {
        page,
        limit,
        name: filter.name,
        state_abbr: filter.state,
        country_code: filter.country,
      },
      apiKey,
    );

    const items = await this.indexAndNormalizeLocations(envelope.result);
    return paginateResult(items, envelope, page);
  }

  async findById(id: number, apiKey: string): Promise<Location | null> {
    if (!Number.isSafeInteger(id) || id <= 0) {
      return null;
    }

    const envelope = await this.upstreamClient.fetchEntity<UpstreamLocation>(
      'locations',
      { id, limit: 1 },
      apiKey,
    );

    const items = await this.indexAndNormalizeLocations(envelope.result);
    return items.find((location) => location.id === id) ?? null;
  }

  async findBySlug(slug: string, apiKey: string): Promise<Location | null> {
    const normalizedSlug = slug.trim().toLowerCase();
    if (!normalizedSlug) {
      return null;
    }

    const id = await this.entityIndex.resolveEntityIdBySlug(
      'location',
      normalizedSlug,
      apiKey,
    );
    if (id === null) {
      return null;
    }

    const location = await this.findById(id, apiKey);
    if (!location) {
      await this.entityIndex.invalidateEntity('location', id);
      return null;
    }

    return location;
  }

  async getByIdOrSlugOrThrow(
    idOrSlug: string,
    apiKey: string,
  ): Promise<Location> {
    const parsed = parseIdOrSlug(idOrSlug);
    const location =
      parsed.kind === 'id'
        ? await this.findById(parsed.id, apiKey)
        : await this.findBySlug(parsed.slug, apiKey);

    if (!location) {
      throw new NotFoundException(`Location "${idOrSlug}" was not found.`);
    }
    return location;
  }

  private async indexAndNormalizeLocations(
    rawLocations: readonly UpstreamLocation[],
  ): Promise<Location[]> {
    if (rawLocations.length === 0) {
      return [];
    }

    await this.entityIndex.recordLocations(rawLocations);
    const slugs = await this.entityIndex.getEntitySlugsByIds(
      'location',
      rawLocations.map((location) => location.id),
    );

    return rawLocations.map((raw) => normalizeLocation(raw, slugs.get(raw.id)));
  }
}
