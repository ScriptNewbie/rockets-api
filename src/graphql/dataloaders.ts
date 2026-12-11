import {
  BadRequestException,
  HttpStatus,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import DataLoader from 'dataloader';
import type { AuthenticatedRequest } from '../auth/api-key.guard.js';
import { extractApiKeyFromHeaders } from '../auth/api-key.util.js';
import { mapWithConcurrency } from '../common/async-batch.util.js';
import { getAppConfig } from '../config/app.config.js';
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

const LOADER_CONCURRENCY = 4;

/**
 * Runs a DataLoader batch where each key settles independently: a failing key resolves to its
 * own Error (which DataLoader rejects for that key only) instead of rejecting the whole batch.
 */
function loadEach<K, V>(
  keys: readonly K[],
  budget: LookupBudget,
  worker: (key: K) => Promise<V>,
): Promise<(V | Error)[]> {
  return mapWithConcurrency(keys, LOADER_CONCURRENCY, async (key) => {
    try {
      budget.consume();
      return await worker(key);
    } catch (error) {
      return error instanceof Error ? error : new Error(String(error));
    }
  });
}

/**
 * Caps how many distinct per-entity upstream lookups one GraphQL request may trigger.
 * Static complexity analysis cannot know how long embedded lists (e.g. Launch.missions)
 * really are, so this runtime cap bounds upstream fan-out regardless of payload shape.
 */
class LookupBudget {
  private used = 0;

  constructor(private readonly max: number) {}

  consume(): void {
    if (this.used >= this.max) {
      throw new BadRequestException({
        statusCode: HttpStatus.BAD_REQUEST,
        code: 'NESTED_LOOKUP_LIMIT_EXCEEDED',
        message: `This query needs more than ${this.max} nested lookups (e.g. Mission.company or Mission.launch across many items). Request fewer items or fewer nested fields.`,
      });
    }
    this.used += 1;
  }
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
    private readonly configService: ConfigService,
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
    const budget = new LookupBudget(
      getAppConfig(this.configService).graphqlMaxNestedLookups,
    );

    return {
      companyById: new DataLoader<number, Company | null>((ids) =>
        loadEach(ids, budget, (id) =>
          this.companiesService.findById(id, requireKey()),
        ),
      ),
      vehicleById: new DataLoader<number, Vehicle | null>((ids) =>
        loadEach(ids, budget, (id) =>
          this.vehiclesService.findById(id, requireKey()),
        ),
      ),
      locationById: new DataLoader<number, Location | null>((ids) =>
        loadEach(ids, budget, (id) =>
          this.locationsService.findById(id, requireKey()),
        ),
      ),
      padById: new DataLoader<number, Pad | null>((ids) =>
        loadEach(ids, budget, (id) =>
          this.padsService.findById(id, requireKey()),
        ),
      ),
      missionById: new DataLoader<number, Mission | null>((ids) =>
        loadEach(ids, budget, (id) =>
          this.missionsService.findById(id, requireKey()),
        ),
      ),
      tagById: new DataLoader<number, Tag | null>((ids) =>
        loadEach(ids, budget, (id) =>
          this.tagsService.findById(id, requireKey()),
        ),
      ),
      launchById: new DataLoader<LaunchLoaderKey, Launch | null, number>(
        (keys) =>
          loadEach(keys, budget, (key) =>
            this.launchesService.findById(key.id, requireKey(), {
              hintName: key.hintName,
            }),
          ),
        { cacheKeyFn: (key) => key.id },
      ),
    };
  }
}
