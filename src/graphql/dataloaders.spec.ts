import { ServiceUnavailableException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedRequest } from '../auth/api-key.guard.js';
import type { CompaniesService } from '../modules/companies/companies.service.js';
import type { LaunchesService } from '../modules/launches/launches.service.js';
import type { LocationsService } from '../modules/locations/locations.service.js';
import type { MissionsService } from '../modules/missions/missions.service.js';
import type { PadsService } from '../modules/pads/pads.service.js';
import type { TagsService } from '../modules/tags/tags.service.js';
import type { VehiclesService } from '../modules/vehicles/vehicles.service.js';
import { DataLoaderFactory } from './dataloaders.js';

function createFactory(overrides: {
  launchFindById?: ReturnType<typeof vi.fn>;
  missionFindById?: ReturnType<typeof vi.fn>;
}) {
  const stub = { findById: vi.fn().mockResolvedValue(null) };
  return new DataLoaderFactory(
    stub as unknown as CompaniesService,
    stub as unknown as VehiclesService,
    stub as unknown as LocationsService,
    stub as unknown as PadsService,
    {
      findById: overrides.missionFindById ?? vi.fn().mockResolvedValue(null),
    } as unknown as MissionsService,
    stub as unknown as TagsService,
    {
      findById: overrides.launchFindById ?? vi.fn().mockResolvedValue(null),
    } as unknown as LaunchesService,
  );
}

const req = {
  headers: { authorization: 'Bearer test-key' },
} as unknown as AuthenticatedRequest;

describe('DataLoaderFactory', () => {
  it('fails only the key whose lookup failed, not the whole batch', async () => {
    const launchFindById = vi.fn(async (id: number) => {
      if (id === 2) {
        throw new ServiceUnavailableException('warming up');
      }
      return { id };
    });
    const loaders = createFactory({ launchFindById }).createForRequest(req);

    const results = await Promise.allSettled(
      [1, 2, 3].map((id) => loaders.launchById.load({ id })),
    );

    expect(results[0]).toEqual({ status: 'fulfilled', value: { id: 1 } });
    expect(results[1].status).toBe('rejected');
    expect((results[1] as PromiseRejectedResult).reason).toBeInstanceOf(
      ServiceUnavailableException,
    );
    expect(results[2]).toEqual({ status: 'fulfilled', value: { id: 3 } });
    expect(launchFindById).toHaveBeenCalledTimes(3);
  });
});
