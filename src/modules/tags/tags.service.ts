import { Injectable } from '@nestjs/common';
import {
  findIndexedEntityBySlug,
  getEntityByIdOrSlugOrThrow,
} from '../../common/entity-lookup.util.js';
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

    const items = await this.indexAndNormalizeTags(envelope.result);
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

    const items = await this.indexAndNormalizeTags(envelope.result);
    return items.find((tag) => tag.id === id) ?? null;
  }

  async findBySlug(slug: string, apiKey: string): Promise<Tag | null> {
    return findIndexedEntityBySlug({
      entityType: 'tag',
      slug,
      apiKey,
      entityIndex: this.entityIndex,
      findById: (id, key) => this.findById(id, key),
    });
  }

  async getByIdOrSlugOrThrow(idOrSlug: string, apiKey: string): Promise<Tag> {
    return getEntityByIdOrSlugOrThrow({
      idOrSlug,
      entityLabel: 'Tag',
      apiKey,
      findById: (id, key) => this.findById(id, key),
      findBySlug: (slug, key) => this.findBySlug(slug, key),
    });
  }

  private async indexAndNormalizeTags(
    rawTags: readonly UpstreamTag[],
  ): Promise<Tag[]> {
    if (rawTags.length === 0) {
      return [];
    }

    await this.entityIndex.recordTags(rawTags);
    const slugs = await this.entityIndex.getEntitySlugsByIds(
      'tag',
      rawTags.map((tag) => tag.id),
    );

    return rawTags.map((raw) => normalizeTag(raw, slugs.get(raw.id)));
  }
}
