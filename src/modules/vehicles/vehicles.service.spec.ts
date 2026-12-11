import { NotFoundException } from '@nestjs/common';
import { vi } from 'vitest';
import type { EntityIndexService } from '../../index-store/entity-index.service.js';
import type { RocketLaunchClient } from '../../upstream/rocket-launch.client.js';
import { VehiclesService } from './vehicles.service.js';

describe('VehiclesService', () => {
  let fetchEntityMock: ReturnType<typeof vi.fn>;
  let resolveEntityIdBySlugMock: ReturnType<typeof vi.fn>;
  let invalidateEntityMock: ReturnType<typeof vi.fn>;
  let service: VehiclesService;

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
      recordVehicles: vi.fn().mockResolvedValue(undefined),
      getEntitySlugsByIds: vi
        .fn()
        .mockResolvedValue(new Map([[1, 'falcon-9']])),
    } as unknown as EntityIndexService;

    service = new VehiclesService(upstreamClient, entityIndex);
  });

  it('resolves vehicle by slug via entity index and fetches upstream by id', async () => {
    resolveEntityIdBySlugMock.mockResolvedValueOnce(1);
    fetchEntityMock.mockResolvedValueOnce({
      valid_auth: true,
      count: 1,
      limit: 1,
      total: 1,
      last_page: 1,
      result: [{ id: 1, name: 'Falcon 9', company: { id: 1, name: 'SpaceX' } }],
    });

    const vehicle = await service.getByIdOrSlugOrThrow('falcon-9', 'key');
    expect(vehicle.id).toBe(1);
    expect(vehicle.slug).toBe('falcon-9');
    expect(fetchEntityMock).toHaveBeenCalledWith(
      'vehicles',
      { id: 1, limit: 1 },
      'key',
    );
  });

  it('resolves companySlug filter and skips upstream if companySlug does not exist', async () => {
    resolveEntityIdBySlugMock.mockResolvedValueOnce(null);
    const empty = await service.findAll({ companySlug: 'missing' }, 'key');
    expect(empty.items).toEqual([]);
    expect(fetchEntityMock).not.toHaveBeenCalled();

    resolveEntityIdBySlugMock.mockResolvedValueOnce(1);
    fetchEntityMock.mockResolvedValueOnce({
      valid_auth: true,
      count: 1,
      limit: 25,
      total: 1,
      last_page: 1,
      result: [{ id: 1, name: 'Falcon 9', company: { id: 1, name: 'SpaceX' } }],
    });
    const res = await service.findAll({ companySlug: 'spacex' }, 'key');
    expect(fetchEntityMock).toHaveBeenCalledWith(
      'vehicles',
      expect.objectContaining({ company_id: 1 }),
      'key',
    );
    expect(res.items[0].id).toBe(1);
  });

  it('invalidates stale slug mapping and throws NotFoundException if upstream returns empty', async () => {
    resolveEntityIdBySlugMock.mockResolvedValueOnce(777);
    fetchEntityMock.mockResolvedValueOnce({
      valid_auth: true,
      count: 0,
      limit: 1,
      total: 0,
      last_page: 1,
      result: [],
    });

    await expect(
      service.getByIdOrSlugOrThrow('ghost-rocket', 'key'),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(invalidateEntityMock).toHaveBeenCalledWith('vehicle', 777);
  });
});
