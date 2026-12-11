import { Injectable, NotFoundException } from '@nestjs/common';
import { parseIdOrSlug } from '../../common/query.schemas.js';
import type { PaginatedResult, Tag } from '../../domain/models.js';
import { normalizeTag, paginateResult } from '../../domain/normalizers.js';
import { EntityIndexService } from '../../index-store/entity-index.service.js';
import { RocketLaunchClient } from '../../upstream/rocket-launch.client.js';
import type { UpstreamTag } from '../../upstream/upstream.types.js';

export interface TagsFilter {
  page?: number;
  limit?: number;
  search?: string;
}

@Injectable()
export class TagsService {
  constructor(
    private readonly upstreamClient: RocketLaunchClient,
    private readonly entityIndex: EntityIndexService,
  ) {}

  async findAll(
    filter: TagsFilter,
    apiKey: string,
  ): Promise<PaginatedResult<Tag>> {
    const page = filter.page ?? 1;
    const limit = filter.limit ?? 25;

    const envelope = await this.upstreamClient.fetchEntity<UpstreamTag>(
      'tags',
      {
        page,
        limit,
        text: filter.search,
      },
      apiKey,
    );

    await this.entityIndex.recordTags(envelope.result);
    const items = envelope.result.map(normalizeTag);
    return paginateResult(items, envelope, page);
  }

  async findById(id: number, apiKey: string): Promise<Tag | null> {
    if (!Number.isSafeInteger(id) || id <= 0) {
      return null;
    }

    const envelope = await this.upstreamClient.fetchEntity<UpstreamTag>(
      'tags',
      { id, limit: 1 },
      apiKey,
    );

    await this.entityIndex.recordTags(envelope.result);
    const matched = envelope.result.find((tag) => tag.id === id);
    return matched ? normalizeTag(matched) : null;
  }

  async findBySlug(slug: string, apiKey: string): Promise<Tag | null> {
    const normalizedSlug = slug.trim().toLowerCase();
    if (!normalizedSlug) {
      return null;
    }

    const id = await this.entityIndex.resolveEntityIdBySlug(
      'tag',
      normalizedSlug,
      apiKey,
    );
    if (id === null) {
      return null;
    }

    const tag = await this.findById(id, apiKey);
    if (!tag) {
      await this.entityIndex.invalidateEntity('tag', id);
      return null;
    }

    return tag;
  }

  async getByIdOrSlugOrThrow(idOrSlug: string, apiKey: string): Promise<Tag> {
    const parsed = parseIdOrSlug(idOrSlug);
    const tag =
      parsed.kind === 'id'
        ? await this.findById(parsed.id, apiKey)
        : await this.findBySlug(parsed.slug, apiKey);

    if (!tag) {
      throw new NotFoundException(`Tag "${idOrSlug}" was not found.`);
    }
    return tag;
  }
}
