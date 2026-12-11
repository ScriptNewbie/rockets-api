import { NotFoundException } from '@nestjs/common';
import { vi } from 'vitest';
import type { EntityIndexService } from '../../index-store/entity-index.service.js';
import type { RocketLaunchClient } from '../../upstream/rocket-launch.client.js';
import { PadsService } from './pads.service.js';

describe('PadsService', () => {
  let fetchEntityMock: ReturnType<typeof vi.fn>;
  let resolveEntityIdBySlugMock: ReturnType<typeof vi.fn>;
  let invalidateEntityMock: ReturnType<typeof vi.fn>;
  let service: PadsService;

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
      recordPads: vi.fn().mockResolvedValue(undefined),
      getEntitySlugsByIds: vi
        .fn()
        .mockImplementation((entityType: string) =>
          Promise.resolve(
            entityType === 'pad'
              ? new Map([[1, 'slc-4e-vandenberg-sfb']])
              : new Map([[60, 'vandenberg-sfb']]),
          ),
        ),
    } as unknown as EntityIndexService;

    service = new PadsService(upstreamClient, entityIndex);
  });

  it('resolves locationSlug filter and skips upstream on unknown or conflicting locationSlug', async () => {
    resolveEntityIdBySlugMock.mockResolvedValueOnce(null);
    const missing = await service.findAll({ locationSlug: 'nowhere' }, 'key');
    expect(missing.items).toEqual([]);
    expect(fetchEntityMock).not.toHaveBeenCalled();

    resolveEntityIdBySlugMock.mockResolvedValueOnce(60);
    const conflict = await service.findAll(
      { locationId: 99, locationSlug: 'vandenberg-sfb' },
      'key',
    );
    expect(conflict.items).toEqual([]);
    expect(fetchEntityMock).not.toHaveBeenCalled();

    resolveEntityIdBySlugMock.mockResolvedValueOnce(60);
    fetchEntityMock.mockResolvedValueOnce({
      valid_auth: true,
      count: 1,
      limit: 25,
      total: 1,
      last_page: 1,
      result: [
        {
          id: 1,
          name: 'SLC-4E',
          full_name: 'SLC-4E, Vandenberg SFB',
          location: {
            id: 60,
            name: 'Vandenberg SFB',
            country: { code: 'US', name: 'United States' },
            state: { abbr: 'CA', name: 'California' },
          },
        },
      ],
    });

    const matched = await service.findAll(
      { locationSlug: 'vandenberg-sfb' },
      'key',
    );
    expect(fetchEntityMock).toHaveBeenCalledWith(
      'pads',
      expect.objectContaining({ location_id: 60 }),
      'key',
    );
    expect(matched.items[0].slug).toBe('slc-4e-vandenberg-sfb');
  });

  it('resolves pad by slug and invalidates stale index mappings when upstream omits it', async () => {
    resolveEntityIdBySlugMock.mockResolvedValueOnce(1);
    fetchEntityMock.mockResolvedValueOnce({
      valid_auth: true,
      count: 1,
      limit: 1,
      total: 1,
      last_page: 1,
      result: [
        {
          id: 1,
          name: 'SLC-4E',
          location: { id: 60, name: 'Vandenberg SFB' },
        },
      ],
    });

    const pad = await service.getByIdOrSlugOrThrow(
      'slc-4e-vandenberg-sfb',
      'key',
    );
    expect(pad.id).toBe(1);

    resolveEntityIdBySlugMock.mockResolvedValueOnce(999);
    fetchEntityMock.mockResolvedValueOnce({
      valid_auth: true,
      count: 0,
      limit: 1,
      total: 0,
      last_page: 1,
      result: [],
    });

    await expect(
      service.getByIdOrSlugOrThrow('stale-pad', 'key'),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(invalidateEntityMock).toHaveBeenCalledWith('pad', 999);
  });
});
