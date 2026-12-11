import { NotFoundException } from '@nestjs/common';
import { vi } from 'vitest';
import type { EntityIndexService } from '../../index-store/entity-index.service.js';
import type { RocketLaunchClient } from '../../upstream/rocket-launch.client.js';
import { LocationsService } from './locations.service.js';

describe('LocationsService', () => {
  let fetchEntityMock: ReturnType<typeof vi.fn>;
  let resolveEntityIdBySlugMock: ReturnType<typeof vi.fn>;
  let invalidateEntityMock: ReturnType<typeof vi.fn>;
  let service: LocationsService;

  beforeEach(() => {
    fetchEntityMock = vi.fn();
    resolveEntityIdBySlugMock = vi.fn();
    invalidateEntityMock = vi.fn().mockResolvedValue(undefined);

    const upstreamClient = {
      fetchEntity: fetchEntityMock,
    } as unknown as RocketLaunchClient;

    const entityIndex = {
      resolveEntityIdBySlug: resolveEntityIdBySlugMock,
      invalidateEntity: invalidateEntityMock,
      recordLocations: vi.fn().mockResolvedValue(undefined),
      getEntitySlugsByIds: vi
        .fn()
        .mockResolvedValue(new Map([[60, 'vandenberg-sfb']])),
    } as unknown as EntityIndexService;

    service = new LocationsService(upstreamClient, entityIndex);
  });

  it('forwards location filters to upstream using state_abbr and country_code', async () => {
    fetchEntityMock.mockResolvedValueOnce({
      valid_auth: true,
      count: 1,
      limit: 10,
      total: 1,
      last_page: 1,
      result: [
        {
          id: 60,
          name: 'Vandenberg SFB',
          latitute: '34.632706',
          longitude: '-120.613393',
          state: { name: 'California' },
          country: { code: 'US', name: 'United States' },
          pads: [{ id: 1, name: 'SLC-4E' }],
          utc_offset: '-8.00',
        },
      ],
    });

    const result = await service.findAll(
      { page: 1, limit: 10, name: 'Vandenberg', state: 'CA', country: 'US' },
      'key',
    );

    expect(fetchEntityMock).toHaveBeenCalledWith(
      'locations',
      {
        page: 1,
        limit: 10,
        name: 'Vandenberg',
        state_abbr: 'CA',
        country_code: 'US',
      },
      'key',
    );
    expect(result.items[0]).toMatchObject({
      id: 60,
      slug: 'vandenberg-sfb',
      state: { code: 'CA', name: 'California' },
      coordinates: { latitude: 34.632706, longitude: -120.613393 },
    });
  });

  it('resolves location by slug via entity index and fetches upstream by id', async () => {
    resolveEntityIdBySlugMock.mockResolvedValueOnce(60);
    fetchEntityMock.mockResolvedValueOnce({
      valid_auth: true,
      count: 1,
      limit: 1,
      total: 1,
      last_page: 1,
      result: [
        {
          id: 60,
          name: 'Vandenberg SFB',
          country: { code: 'US', name: 'United States' },
        },
      ],
    });

    const location = await service.getByIdOrSlugOrThrow('vandenberg-sfb', 'key');
    expect(location.id).toBe(60);
    expect(fetchEntityMock).toHaveBeenCalledWith(
      'locations',
      { id: 60, limit: 1 },
      'key',
    );
  });

  it('invalidates stale slug mapping and throws NotFoundException on unknown id or slug', async () => {
    resolveEntityIdBySlugMock.mockResolvedValueOnce(404);
    fetchEntityMock.mockResolvedValueOnce({
      valid_auth: true,
      count: 0,
      limit: 1,
      total: 0,
      last_page: 1,
      result: [],
    });

    await expect(
      service.getByIdOrSlugOrThrow('missing-site', 'key'),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(invalidateEntityMock).toHaveBeenCalledWith('location', 404);

    resolveEntityIdBySlugMock.mockResolvedValueOnce(null);
    await expect(
      service.getByIdOrSlugOrThrow('unknown-site', 'key'),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});
