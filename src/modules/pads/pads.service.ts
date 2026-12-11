import { Injectable, NotFoundException } from '@nestjs/common';
import { parseIdOrSlug } from '../../common/query.schemas.js';
import { emptyPaginatedResult } from '../../common/rest.response.js';
import type { Pad, PaginatedResult } from '../../domain/models.js';
import { normalizePad, paginateResult } from '../../domain/normalizers.js';
import { EntityIndexService } from '../../index-store/entity-index.service.js';
import { RocketLaunchClient } from '../../upstream/rocket-launch.client.js';
import type { UpstreamPad } from '../../upstream/upstream.types.js';

export interface PadsFilter {
  page?: number;
  limit?: number;
  name?: string;
  state?: string;
  country?: string;
  locationId?: number;
  locationSlug?: string;
}

@Injectable()
export class PadsService {
  constructor(
    private readonly upstreamClient: RocketLaunchClient,
    private readonly entityIndex: EntityIndexService,
  ) {}

  async findAll(
    filter: PadsFilter,
    apiKey: string,
  ): Promise<PaginatedResult<Pad>> {
    const page = filter.page ?? 1;
    const limit = filter.limit ?? 25;

    let locationId = filter.locationId;
    if (filter.locationSlug) {
      const resolvedLocationId = await this.entityIndex.resolveEntityIdBySlug(
        'location',
        filter.locationSlug,
        apiKey,
      );
      if (
        resolvedLocationId === null ||
        (locationId !== undefined && locationId !== resolvedLocationId)
      ) {
        return emptyPaginatedResult(page, limit);
      }
      locationId = resolvedLocationId;
    }

    const envelope = await this.upstreamClient.fetchEntity<UpstreamPad>(
      'pads',
      {
        page,
        limit,
        name: filter.name,
        state_abbr: filter.state,
        country_code: filter.country,
        location_id: locationId,
      },
      apiKey,
    );

    const items = await this.indexAndNormalizePads(envelope.result);
    return paginateResult(items, envelope, page);
  }

  async findById(id: number, apiKey: string): Promise<Pad | null> {
    if (!Number.isSafeInteger(id) || id <= 0) {
      return null;
    }

    const envelope = await this.upstreamClient.fetchEntity<UpstreamPad>(
      'pads',
      { id, limit: 1 },
      apiKey,
    );

    const items = await this.indexAndNormalizePads(envelope.result);
    return items.find((pad) => pad.id === id) ?? null;
  }

  async findBySlug(slug: string, apiKey: string): Promise<Pad | null> {
    const normalizedSlug = slug.trim().toLowerCase();
    if (!normalizedSlug) {
      return null;
    }

    const id = await this.entityIndex.resolveEntityIdBySlug(
      'pad',
      normalizedSlug,
      apiKey,
    );
    if (id === null) {
      return null;
    }

    const pad = await this.findById(id, apiKey);
    if (!pad) {
      await this.entityIndex.invalidateEntity('pad', id);
      return null;
    }

    return pad;
  }

  async getByIdOrSlugOrThrow(idOrSlug: string, apiKey: string): Promise<Pad> {
    const parsed = parseIdOrSlug(idOrSlug);
    const pad =
      parsed.kind === 'id'
        ? await this.findById(parsed.id, apiKey)
        : await this.findBySlug(parsed.slug, apiKey);

    if (!pad) {
      throw new NotFoundException(`Pad "${idOrSlug}" was not found.`);
    }
    return pad;
  }

  private async indexAndNormalizePads(
    rawPads: readonly UpstreamPad[],
  ): Promise<Pad[]> {
    if (rawPads.length === 0) {
      return [];
    }

    await this.entityIndex.recordPads(rawPads);

    const padIds = rawPads.map((pad) => pad.id);
    const locationIds = rawPads.map((pad) => pad.location.id);
    const [padSlugs, locationSlugs] = await Promise.all([
      this.entityIndex.getEntitySlugsByIds('pad', padIds),
      this.entityIndex.getEntitySlugsByIds('location', locationIds),
    ]);

    return rawPads.map((raw) =>
      normalizePad(
        raw,
        padSlugs.get(raw.id),
        locationSlugs.get(raw.location.id),
      ),
    );
  }
}
