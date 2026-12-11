import { Injectable } from '@nestjs/common';
import {
  findIndexedEntityBySlug,
  getEntityByIdOrSlugOrThrow,
} from '../../common/entity-lookup.util.js';
import { emptyPaginatedResult } from '../../common/rest.response.js';
import type { PaginatedResult, Vehicle } from '../../domain/models.js';
import { normalizeVehicle, paginateResult } from '../../domain/normalizers.js';
import { EntityIndexService } from '../../index-store/entity-index.service.js';
import { RocketLaunchClient } from '../../upstream/rocket-launch.client.js';
import type { UpstreamVehicle } from '../../upstream/upstream.types.js';

export interface VehiclesFilter {
  page?: number;
  limit?: number;
  name?: string;
  companyId?: number;
  companySlug?: string;
}

@Injectable()
export class VehiclesService {
  constructor(
    private readonly upstreamClient: RocketLaunchClient,
    private readonly entityIndex: EntityIndexService,
  ) {}

  async findAll(
    filter: VehiclesFilter,
    apiKey: string,
  ): Promise<PaginatedResult<Vehicle>> {
    const page = filter.page ?? 1;
    const limit = filter.limit ?? 25;

    let companyId = filter.companyId;
    if (filter.companySlug) {
      const resolvedCompanyId = await this.entityIndex.resolveEntityIdBySlug(
        'company',
        filter.companySlug,
        apiKey,
      );
      if (
        resolvedCompanyId === null ||
        (companyId !== undefined && companyId !== resolvedCompanyId)
      ) {
        return emptyPaginatedResult(page, limit);
      }
      companyId = resolvedCompanyId;
    }

    const envelope = await this.upstreamClient.fetchEntity<UpstreamVehicle>(
      'vehicles',
      {
        page,
        limit,
        name: filter.name,
        company_id: companyId,
      },
      apiKey,
    );

    const items = await this.indexAndNormalizeVehicles(envelope.result);
    return paginateResult(items, envelope, page);
  }

  async findById(id: number, apiKey: string): Promise<Vehicle | null> {
    if (!Number.isSafeInteger(id) || id <= 0) {
      return null;
    }

    const envelope = await this.upstreamClient.fetchEntity<UpstreamVehicle>(
      'vehicles',
      { id, limit: 1 },
      apiKey,
    );

    const items = await this.indexAndNormalizeVehicles(envelope.result);
    return items.find((vehicle) => vehicle.id === id) ?? null;
  }

  async findBySlug(slug: string, apiKey: string): Promise<Vehicle | null> {
    return findIndexedEntityBySlug({
      entityType: 'vehicle',
      slug,
      apiKey,
      entityIndex: this.entityIndex,
      findById: (id, key) => this.findById(id, key),
    });
  }

  async getByIdOrSlugOrThrow(
    idOrSlug: string,
    apiKey: string,
  ): Promise<Vehicle> {
    return getEntityByIdOrSlugOrThrow({
      idOrSlug,
      entityLabel: 'Vehicle',
      apiKey,
      findById: (id, key) => this.findById(id, key),
      findBySlug: (slug, key) => this.findBySlug(slug, key),
    });
  }

  private async indexAndNormalizeVehicles(
    rawVehicles: readonly UpstreamVehicle[],
  ): Promise<Vehicle[]> {
    if (rawVehicles.length === 0) {
      return [];
    }

    await this.entityIndex.recordVehicles(rawVehicles);

    const vehicleIds = rawVehicles.map((vehicle) => vehicle.id);
    const companyIds = rawVehicles
      .map((vehicle) => vehicle.company?.id)
      .filter((id): id is number => typeof id === 'number');

    const [vehicleSlugs, companySlugs] = await Promise.all([
      this.entityIndex.getEntitySlugsByIds('vehicle', vehicleIds),
      this.entityIndex.getEntitySlugsByIds('company', companyIds),
    ]);

    return rawVehicles.map((raw) =>
      normalizeVehicle(
        raw,
        vehicleSlugs.get(raw.id),
        raw.company ? companySlugs.get(raw.company.id) : undefined,
      ),
    );
  }
}
