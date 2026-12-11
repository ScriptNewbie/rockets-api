import { NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { vi } from 'vitest';
import { getEntityByIdOrSlugOrThrow } from './entity-lookup.util.js';

describe('getEntityByIdOrSlugOrThrow', () => {
  it('falls back to slug lookup when an all-digit identifier is not found by numeric id', async () => {
    const findById = vi.fn().mockResolvedValue(null);
    const findBySlug = vi.fn().mockResolvedValue({ id: 99, slug: '747' });

    const entity = await getEntityByIdOrSlugOrThrow({
      idOrSlug: '747',
      entityLabel: 'Vehicle',
      apiKey: 'key',
      findById,
      findBySlug,
    });

    expect(entity).toEqual({ id: 99, slug: '747' });
    expect(findById).toHaveBeenCalledWith(747, 'key');
    expect(findBySlug).toHaveBeenCalledWith('747', 'key');
  });

  it('throws NotFoundException when neither numeric id nor all-digit slug matches', async () => {
    const findById = vi.fn().mockResolvedValue(null);
    const findBySlug = vi.fn().mockResolvedValue(null);

    await expect(
      getEntityByIdOrSlugOrThrow({
        idOrSlug: '747',
        entityLabel: 'Vehicle',
        apiKey: 'key',
        findById,
        findBySlug,
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('propagates 503 INDEX_WARMING_UP from findById without masking via slug fallback', async () => {
    const findById = vi
      .fn()
      .mockRejectedValue(
        new ServiceUnavailableException({ code: 'INDEX_WARMING_UP' }),
      );
    const findBySlug = vi.fn();

    await expect(
      getEntityByIdOrSlugOrThrow({
        idOrSlug: '6338',
        entityLabel: 'Launch',
        apiKey: 'key',
        findById,
        findBySlug,
      }),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(findBySlug).not.toHaveBeenCalled();
  });

  it('treats zero-padded all-digit identifiers as slugs, not numeric ids', async () => {
    const findById = vi.fn();
    const findBySlug = vi.fn().mockResolvedValue({ id: 12, slug: '007' });

    const entity = await getEntityByIdOrSlugOrThrow({
      idOrSlug: '007',
      entityLabel: 'Tag',
      apiKey: 'key',
      findById,
      findBySlug,
    });

    expect(entity).toEqual({ id: 12, slug: '007' });
    expect(findById).not.toHaveBeenCalled();
    expect(findBySlug).toHaveBeenCalledWith('007', 'key');
  });
});
