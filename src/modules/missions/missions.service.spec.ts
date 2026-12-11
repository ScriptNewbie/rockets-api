import { NotFoundException } from '@nestjs/common';
import { vi } from 'vitest';
import type { EntityIndexService } from '../../index-store/entity-index.service.js';
import type { RocketLaunchClient } from '../../upstream/rocket-launch.client.js';
import { MissionsService } from './missions.service.js';

describe('MissionsService', () => {
  let fetchEntityMock: ReturnType<typeof vi.fn>;
  let recordMissionsMock: ReturnType<typeof vi.fn>;
  let service: MissionsService;

  beforeEach(() => {
    fetchEntityMock = vi.fn();
    recordMissionsMock = vi.fn().mockResolvedValue(undefined);

    const upstreamClient = {
      fetchEntity: fetchEntityMock,
    } as unknown as RocketLaunchClient;

    const entityIndex = {
      recordMissions: recordMissionsMock,
      getEntitySlugsByIds: vi
        .fn()
        .mockResolvedValue(new Map([[1, 'spacex-official']])),
    } as unknown as EntityIndexService;

    service = new MissionsService(upstreamClient, entityIndex);
  });

  it('records missions and hydrates company slugs during list normalization', async () => {
    fetchEntityMock.mockResolvedValueOnce({
      valid_auth: true,
      count: 1,
      limit: 10,
      total: 1,
      last_page: 1,
      result: [
        {
          id: 10075,
          name: 'Starlink-99',
          description: 'Broadband deployment',
          launch_id: 6338,
          company: { id: 1, name: 'SpaceX' },
        },
      ],
    });

    const result = await service.findAll(
      { page: 1, limit: 10, name: 'Starlink' },
      'key',
    );

    expect(fetchEntityMock).toHaveBeenCalledWith(
      'missions',
      { page: 1, limit: 10, name: 'Starlink' },
      'key',
    );
    expect(recordMissionsMock).toHaveBeenCalledTimes(1);
    expect(result.items[0]).toEqual({
      id: 10075,
      name: 'Starlink-99',
      description: 'Broadband deployment',
      launchId: 6338,
      company: { id: 1, name: 'SpaceX', slug: 'spacex-official' },
    });
  });

  it('looks up mission by numeric id and throws NotFoundException if missing', async () => {
    fetchEntityMock.mockResolvedValueOnce({
      valid_auth: true,
      count: 1,
      limit: 1,
      total: 1,
      last_page: 1,
      result: [
        {
          id: 8910,
          name: 'Explorer I',
          description: null,
          launch_id: 6137,
          company: null,
        },
      ],
    });

    const mission = await service.getByIdOrThrow(8910, 'key');
    expect(mission.launchId).toBe(6137);
    expect(mission.company).toBeNull();

    fetchEntityMock.mockResolvedValueOnce({
      valid_auth: true,
      count: 0,
      limit: 1,
      total: 0,
      last_page: 1,
      result: [],
    });

    await expect(service.getByIdOrThrow(999999, 'key')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});
