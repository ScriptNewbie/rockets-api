import { NotFoundException } from '@nestjs/common';
import { vi } from 'vitest';
import type { EntityIndexService } from '../../index-store/entity-index.service.js';
import type { RocketLaunchClient } from '../../upstream/rocket-launch.client.js';
import { TagsService } from './tags.service.js';

describe('TagsService', () => {
  let fetchEntityMock: ReturnType<typeof vi.fn>;
  let resolveEntityIdBySlugMock: ReturnType<typeof vi.fn>;
  let invalidateEntityMock: ReturnType<typeof vi.fn>;
  let getEntitySlugsByIdsMock: ReturnType<typeof vi.fn>;
  let service: TagsService;

  beforeEach(() => {
    fetchEntityMock = vi.fn();
    resolveEntityIdBySlugMock = vi.fn();
    invalidateEntityMock = vi.fn().mockResolvedValue(undefined);
    getEntitySlugsByIdsMock = vi
      .fn()
      .mockResolvedValue(new Map([[19, 'air-launch']]));

    const upstreamClient = {
      fetchEntity: fetchEntityMock,
    } as unknown as RocketLaunchClient;

    const entityIndex = {
      resolveEntityIdBySlug: resolveEntityIdBySlugMock,
      invalidateEntity: invalidateEntityMock,
      recordTags: vi.fn().mockResolvedValue(undefined),
      getEntitySlugsByIds: getEntitySlugsByIdsMock,
    } as unknown as EntityIndexService;

    service = new TagsService(upstreamClient, entityIndex);
  });

  it('forwards search as upstream text query and applies indexed tag slugs', async () => {
    getEntitySlugsByIdsMock.mockResolvedValueOnce(
      new Map([[19, 'air-launch-canonical']]),
    );
    fetchEntityMock.mockResolvedValueOnce({
      valid_auth: true,
      count: 1,
      limit: 10,
      total: 1,
      last_page: 1,
      result: [{ id: 19, text: 'Air Launch', slug: 'air-launch' }],
    });

    const result = await service.findAll(
      { page: 1, limit: 10, search: 'Air' },
      'key',
    );

    expect(fetchEntityMock).toHaveBeenCalledWith(
      'tags',
      { page: 1, limit: 10, text: 'Air' },
      'key',
    );
    expect(result.items[0].slug).toBe('air-launch-canonical');
  });

  it('resolves tag by slug via entity index and fetches upstream by id', async () => {
    resolveEntityIdBySlugMock.mockResolvedValueOnce(19);
    fetchEntityMock.mockResolvedValueOnce({
      valid_auth: true,
      count: 1,
      limit: 1,
      total: 1,
      last_page: 1,
      result: [{ id: 19, text: 'Air Launch', slug: 'air-launch' }],
    });

    const tag = await service.getByIdOrSlugOrThrow('air-launch', 'key');
    expect(tag).toEqual({
      id: 19,
      text: 'Air Launch',
      slug: 'air-launch',
    });
    expect(fetchEntityMock).toHaveBeenCalledWith(
      'tags',
      { id: 19, limit: 1 },
      'key',
    );
  });

  it('invalidates stale slug mapping and throws NotFoundException if missing', async () => {
    resolveEntityIdBySlugMock.mockResolvedValueOnce(555);
    fetchEntityMock.mockResolvedValueOnce({
      valid_auth: true,
      count: 0,
      limit: 1,
      total: 0,
      last_page: 1,
      result: [],
    });

    await expect(
      service.getByIdOrSlugOrThrow('ghost-tag', 'key'),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(invalidateEntityMock).toHaveBeenCalledWith('tag', 555);
  });
});
