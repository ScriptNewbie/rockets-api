import { Injectable, UnauthorizedException } from '@nestjs/common';
import DataLoader from 'dataloader';
import type { AuthenticatedRequest } from '../auth/api-key.guard.js';
import { extractApiKeyFromHeaders } from '../auth/api-key.util.js';
import type {
  Company,
  Launch,
  Location,
  Mission,
  Pad,
  Tag,
  Vehicle,
} from '../domain/models.js';
import { CompaniesService } from '../modules/companies/companies.service.js';
import { LaunchesService } from '../modules/launches/launches.service.js';
import { LocationsService } from '../modules/locations/locations.service.js';
import { MissionsService } from '../modules/missions/missions.service.js';
import { PadsService } from '../modules/pads/pads.service.js';
import { TagsService } from '../modules/tags/tags.service.js';
import { VehiclesService } from '../modules/vehicles/vehicles.service.js';

export interface LaunchLoaderKey {
  id: number;
  hintName?: string;
}

export interface RequestDataLoaders {
  companyById: DataLoader<number, Company | null>;
  vehicleById: DataLoader<number, Vehicle | null>;
  locationById: DataLoader<number, Location | null>;
  padById: DataLoader<number, Pad | null>;
  missionById: DataLoader<number, Mission | null>;
  tagById: DataLoader<number, Tag | null>;
  launchById: DataLoader<LaunchLoaderKey, Launch | null, number>;
}

async function mapWithConcurrency<TInput, TOutput>(
  items: readonly TInput[],
  concurrency: number,
  worker: (item: TInput) => Promise<TOutput>,
): Promise<TOutput[]> {
  const results = Array.from<TOutput>({ length: items.length });
  let cursor = 0;

  async function runWorker(): Promise<void> {
    while (cursor < items.length) {
      const index = cursor++;
      results[index] = await worker(items[index]);
    }
  }

  const workerCount = Math.min(concurrency, items.length);
  await Promise.all(Array.from({ length: workerCount }, () => runWorker()));
  return results;
}

/**
 * Creates per-request DataLoader instances bound to the caller's passthrough API key.
 */
@Injectable()
export class DataLoaderFactory {
  constructor(
    private readonly companiesService: CompaniesService,
    private readonly vehiclesService: VehiclesService,
    private readonly locationsService: LocationsService,
    private readonly padsService: PadsService,
    private readonly missionsService: MissionsService,
    private readonly tagsService: TagsService,
    private readonly launchesService: LaunchesService,
  ) {}

  createForRequest(req?: AuthenticatedRequest): RequestDataLoaders {
    const requireKey = (): string => {
      const key =
        req?.rocketApiKey ?? extractApiKeyFromHeaders(req?.headers ?? {});
      if (!key) {
        throw new UnauthorizedException(
          'Missing RocketLaunch.Live API key. Pass Authorization: Bearer <key> or X-API-Key: <key>.',
        );
      }
      return key;
    };

    return {
      companyById: new DataLoader<number, Company | null>((ids) =>
        mapWithConcurrency(ids, 4, (id) =>
          this.companiesService.findById(id, requireKey()),
        ),
      ),
      vehicleById: new DataLoader<number, Vehicle | null>((ids) =>
        mapWithConcurrency(ids, 4, (id) =>
          this.vehiclesService.findById(id, requireKey()),
        ),
      ),
      locationById: new DataLoader<number, Location | null>((ids) =>
        mapWithConcurrency(ids, 4, (id) =>
          this.locationsService.findById(id, requireKey()),
        ),
      ),
      padById: new DataLoader<number, Pad | null>((ids) =>
        mapWithConcurrency(ids, 4, (id) =>
          this.padsService.findById(id, requireKey()),
        ),
      ),
      missionById: new DataLoader<number, Mission | null>((ids) =>
        mapWithConcurrency(ids, 4, (id) =>
          this.missionsService.findById(id, requireKey()),
        ),
      ),
      tagById: new DataLoader<number, Tag | null>((ids) =>
        mapWithConcurrency(ids, 4, (id) =>
          this.tagsService.findById(id, requireKey()),
        ),
      ),
      launchById: new DataLoader<LaunchLoaderKey, Launch | null, number>(
        (keys) =>
          mapWithConcurrency(keys, 4, (key) =>
            this.launchesService.findById(key.id, requireKey(), {
              hintName: key.hintName,
            }),
          ),
        { cacheKeyFn: (key) => key.id },
      ),
    };
  }
}
