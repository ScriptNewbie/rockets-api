import { Injectable, NotFoundException } from '@nestjs/common';
import { parseIdOrSlug } from '../../common/query.schemas.js';
import type { Company, PaginatedResult } from '../../domain/models.js';
import { normalizeCompany, paginateResult } from '../../domain/normalizers.js';
import { EntityIndexService } from '../../index-store/entity-index.service.js';
import { RocketLaunchClient } from '../../upstream/rocket-launch.client.js';
import type { UpstreamCompany } from '../../upstream/upstream.types.js';

export interface CompaniesFilter {
  page?: number;
  limit?: number;
  name?: string;
  country?: string;
  active?: boolean;
}

@Injectable()
export class CompaniesService {
  constructor(
    private readonly upstreamClient: RocketLaunchClient,
    private readonly entityIndex: EntityIndexService,
  ) {}

  async findAll(
    filter: CompaniesFilter,
    apiKey: string,
  ): Promise<PaginatedResult<Company>> {
    const page = filter.page ?? 1;
    const limit = filter.limit ?? 25;

    const inactiveParam =
      filter.active === undefined ? undefined : filter.active ? 0 : 1;

    const envelope = await this.upstreamClient.fetchEntity<UpstreamCompany>(
      'companies',
      {
        page,
        limit,
        name: filter.name,
        country_code: filter.country,
        inactive: inactiveParam,
      },
      apiKey,
    );

    await this.entityIndex.recordCompanies(envelope.result);
    const items = envelope.result.map(normalizeCompany);
    return paginateResult(items, envelope, page);
  }

  async findById(id: number, apiKey: string): Promise<Company | null> {
    if (!Number.isSafeInteger(id) || id <= 0) {
      return null;
    }

    const envelope = await this.upstreamClient.fetchEntity<UpstreamCompany>(
      'companies',
      { id, limit: 1 },
      apiKey,
    );

    await this.entityIndex.recordCompanies(envelope.result);
    const matched = envelope.result.find((company) => company.id === id);
    return matched ? normalizeCompany(matched) : null;
  }

  async findBySlug(slug: string, apiKey: string): Promise<Company | null> {
    const normalizedSlug = slug.trim().toLowerCase();
    if (!normalizedSlug) {
      return null;
    }

    const envelope = await this.upstreamClient.fetchEntity<UpstreamCompany>(
      'companies',
      { slug: normalizedSlug, limit: 1 },
      apiKey,
    );

    await this.entityIndex.recordCompanies(envelope.result);
    const matched =
      envelope.result.find(
        (company) => company.slug.toLowerCase() === normalizedSlug,
      ) ?? envelope.result[0];
    return matched ? normalizeCompany(matched) : null;
  }

  async getByIdOrSlugOrThrow(
    idOrSlug: string,
    apiKey: string,
  ): Promise<Company> {
    const parsed = parseIdOrSlug(idOrSlug);
    const company =
      parsed.kind === 'id'
        ? await this.findById(parsed.id, apiKey)
        : await this.findBySlug(parsed.slug, apiKey);

    if (!company) {
      throw new NotFoundException(`Company "${idOrSlug}" was not found.`);
    }
    return company;
  }
}
