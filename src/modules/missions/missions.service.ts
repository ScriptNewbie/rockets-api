import { Injectable, NotFoundException } from '@nestjs/common';
import type { Mission, PaginatedResult } from '../../domain/models.js';
import { normalizeMission, paginateResult } from '../../domain/normalizers.js';
import { EntityIndexService } from '../../index-store/entity-index.service.js';
import { RocketLaunchClient } from '../../upstream/rocket-launch.client.js';
import type { UpstreamMission } from '../../upstream/upstream.types.js';

export interface MissionsFilter {
  page?: number;
  limit?: number;
  name?: string;
}

@Injectable()
export class MissionsService {
  constructor(
    private readonly upstreamClient: RocketLaunchClient,
    private readonly entityIndex: EntityIndexService,
  ) {}

  async findAll(
    filter: MissionsFilter,
    apiKey: string,
  ): Promise<PaginatedResult<Mission>> {
    const page = filter.page ?? 1;
    const limit = filter.limit ?? 25;

    const envelope = await this.upstreamClient.fetchEntity<UpstreamMission>(
      'missions',
      {
        page,
        limit,
        name: filter.name,
      },
      apiKey,
    );

    const items = await this.indexAndNormalizeMissions(envelope.result);
    return paginateResult(items, envelope, page);
  }

  async findById(id: number, apiKey: string): Promise<Mission | null> {
    if (!Number.isSafeInteger(id) || id <= 0) {
      return null;
    }

    const envelope = await this.upstreamClient.fetchEntity<UpstreamMission>(
      'missions',
      { id, limit: 1 },
      apiKey,
    );

    const items = await this.indexAndNormalizeMissions(envelope.result);
    return items.find((mission) => mission.id === id) ?? null;
  }

  async getByIdOrThrow(id: number, apiKey: string): Promise<Mission> {
    const mission = await this.findById(id, apiKey);
    if (!mission) {
      throw new NotFoundException(`Mission ${id} was not found.`);
    }
    return mission;
  }

  private async indexAndNormalizeMissions(
    rawMissions: readonly UpstreamMission[],
  ): Promise<Mission[]> {
    if (rawMissions.length === 0) {
      return [];
    }

    await this.entityIndex.recordMissions(rawMissions);

    const companyIds = rawMissions
      .map((mission) => mission.company?.id)
      .filter((id): id is number => typeof id === 'number');
    const companySlugs = await this.entityIndex.getEntitySlugsByIds(
      'company',
      companyIds,
    );

    return rawMissions.map((raw) =>
      normalizeMission(
        raw,
        raw.company ? companySlugs.get(raw.company.id) : undefined,
      ),
    );
  }
}
