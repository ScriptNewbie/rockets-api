import { NotFoundException } from '@nestjs/common';
import { vi } from 'vitest';
import type { EntityIndexService } from '../../index-store/entity-index.service.js';
import type { RocketLaunchClient } from '../../upstream/rocket-launch.client.js';
import { CompaniesService } from './companies.service.js';

describe('CompaniesService', () => {
  let fetchEntityMock: ReturnType<typeof vi.fn>;
  let service: CompaniesService;

  beforeEach(() => {
    fetchEntityMock = vi.fn();
    const upstreamClient = {
      fetchEntity: fetchEntityMock,
    } as unknown as RocketLaunchClient;

    const entityIndex = {
      recordCompanies: vi.fn().mockResolvedValue(undefined),
    } as unknown as EntityIndexService;

    service = new CompaniesService(upstreamClient, entityIndex);
  });

  it('maps active boolean filter to inverted upstream inactive parameter', async () => {
    fetchEntityMock.mockResolvedValueOnce({
      valid_auth: true,
      count: 1,
      limit: 25,
      total: 1,
      last_page: 1,
      result: [
        {
          id: 1,
          name: 'SpaceX',
          slug: 'spacex',
          inactive: false,
          country: { code: 'US', name: 'United States' },
        },
      ],
    });

    const res = await service.findAll({ active: true }, 'key');
    expect(fetchEntityMock).toHaveBeenCalledWith(
      'companies',
      expect.objectContaining({ inactive: 0 }),
      'key',
    );
    expect(res.items[0].active).toBe(true);

    fetchEntityMock.mockResolvedValueOnce({
      valid_auth: true,
      count: 1,
      limit: 25,
      total: 1,
      last_page: 1,
      result: [
        {
          id: 32,
          name: 'Boeing',
          slug: 'boeing',
          inactive: true,
          country: { code: 'US', name: 'United States' },
        },
      ],
    });

    const inactiveRes = await service.findAll({ active: false }, 'key');
    expect(fetchEntityMock).toHaveBeenLastCalledWith(
      'companies',
      expect.objectContaining({ inactive: 1 }),
      'key',
    );
    expect(inactiveRes.items[0].active).toBe(false);
  });

  it('requires exact slug match in findBySlug', async () => {
    fetchEntityMock.mockResolvedValueOnce({
      valid_auth: true,
      count: 1,
      limit: 5,
      total: 1,
      last_page: 1,
      result: [
        {
          id: 99,
          name: 'SpaceX Variant',
          slug: 'spacex-variant',
          inactive: false,
          country: { code: 'US', name: 'United States' },
        },
      ],
    });

    expect(await service.findBySlug('spacex', 'key')).toBeNull();
  });

  it('throws NotFoundException when company ID or slug is missing', async () => {
    fetchEntityMock.mockResolvedValue({
      valid_auth: true,
      count: 0,
      limit: 1,
      total: 0,
      last_page: 1,
      result: [],
    });

    await expect(
      service.getByIdOrSlugOrThrow('does-not-exist', 'key'),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.getByIdOrSlugOrThrow('999999', 'key')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});
