import { BadRequestException, NotFoundException } from '@nestjs/common';
import { vi } from 'vitest';
import type { EntityIndexService } from '../../index-store/entity-index.service.js';
import type { RocketLaunchClient } from '../../upstream/rocket-launch.client.js';
import type { UpstreamLaunch } from '../../upstream/upstream.types.js';
import { LaunchesService } from './launches.service.js';

function makeRawLaunch(overrides: Partial<UpstreamLaunch> = {}): UpstreamLaunch {
  return {
    id: 6338,
    cospar_id: null,
    sort_date: '1796997600',
    name: 'NROL-53',
    provider: { id: 1, name: 'SpaceX', slug: 'spacex' },
    vehicle: { id: 1, name: 'Falcon 9', company_id: 1, slug: 'falcon-9' },
    pad: {
      id: 1,
      name: 'SLC-4E',
      location: {
        id: 60,
        name: 'Vandenberg SFB',
        state: 'CA',
        statename: 'California',
        country: 'United States',
        slug: 'vandenberg-sfb',
      },
    },
    missions: [{ id: 10075, name: 'NROL-53', description: null }],
    mission_description: null,
    launch_description: 'NROL-53 launch.',
    win_open: '2026-12-11T14:01Z',
    t0: '2026-12-11T14:00Z',
    win_close: '2026-12-11T15:21Z',
    est_date: { month: null, day: null, year: null, quarter: null },
    date_str: 'Dec 11',
    tags: [{ id: 152, text: 'B1097' }],
    slug: 'nrol-53',
    weather_summary: null,
    weather_temp: null,
    weather_condition: null,
    weather_wind_mph: null,
    weather_icon: null,
    weather_updated: null,
    quicktext: null,
    media: [],
    result: -1,
    suborbital: false,
    modified: '2026-12-11T13:49:04+00:00',
    ...overrides,
  };
}

describe('LaunchesService', () => {
  let fetchEntityMock: ReturnType<typeof vi.fn>;
  let resolveEntityIdBySlugMock: ReturnType<typeof vi.fn>;
  let resolveLaunchSlugByIdMock: ReturnType<typeof vi.fn>;
  let invalidateLaunchMock: ReturnType<typeof vi.fn>;
  let service: LaunchesService;

  beforeEach(() => {
    fetchEntityMock = vi.fn().mockResolvedValue({
      valid_auth: true,
      count: 1,
      limit: 25,
      total: 1,
      last_page: 1,
      result: [makeRawLaunch()],
    });
    resolveEntityIdBySlugMock = vi.fn();
    resolveLaunchSlugByIdMock = vi.fn();
    invalidateLaunchMock = vi.fn().mockResolvedValue(undefined);

    const upstreamClient = {
      fetchEntity: fetchEntityMock,
    } as unknown as RocketLaunchClient;

    const entityIndex = {
      resolveEntityIdBySlug: resolveEntityIdBySlugMock,
      resolveLaunchSlugById: resolveLaunchSlugByIdMock,
      invalidateLaunch: invalidateLaunchMock,
      recordLaunches: vi.fn().mockResolvedValue(undefined),
      getEntitySlugsByIds: vi.fn().mockResolvedValue(new Map()),
    } as unknown as EntityIndexService;

    service = new LaunchesService(upstreamClient, entityIndex);
  });

  it('defaults to upcoming launches when no scope or date bounds are given', async () => {
    await service.findAll({}, 'key');

    expect(fetchEntityMock).toHaveBeenCalledWith(
      'launches',
      expect.objectContaining({
        page: 1,
        limit: 25,
        after_date: undefined,
        before_date: undefined,
      }),
      'key',
    );
  });

  it('sets after_date=1900-01-01 when scope=all has no date bounds', async () => {
    await service.findAll({ scope: 'all' }, 'key');

    expect(fetchEntityMock).toHaveBeenCalledWith(
      'launches',
      expect.objectContaining({ after_date: '1900-01-01' }),
      'key',
    );
  });

  it('applies before_date and direction=desc when scope=past', async () => {
    await service.findAll({ scope: 'past' }, 'key');

    const [, params] = fetchEntityMock.mock.calls[0] as [
      string,
      Record<string, unknown>,
    ];
    expect(params.direction).toBe('desc');
    expect(typeof params.before_date).toBe('string');
  });

  it('rejects afterDate > beforeDate with BadRequestException', async () => {
    await expect(
      service.findAll(
        { afterDate: '2026-12-10', beforeDate: '2026-12-01' },
        'key',
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('enforces upcoming and past scope boundaries when caller passes conflicting dates', async () => {
    const todayUtc = new Date().toISOString().slice(0, 10);

    // upcoming + past afterDate clears after_date so upstream returns future launches only
    await service.findAll(
      { scope: 'upcoming', afterDate: '2000-01-01' },
      'key',
    );
    expect(fetchEntityMock).toHaveBeenLastCalledWith(
      'launches',
      expect.objectContaining({ after_date: undefined, before_date: undefined }),
      'key',
    );

    // upcoming + past beforeDate short-circuits with empty page and 0 upstream calls
    fetchEntityMock.mockClear();
    const emptyUpcoming = await service.findAll(
      { scope: 'upcoming', beforeDate: '2000-01-01' },
      'key',
    );
    expect(emptyUpcoming.items).toEqual([]);
    expect(fetchEntityMock).not.toHaveBeenCalled();

    // past + future beforeDate clamps before_date to todayUtc
    await service.findAll({ scope: 'past', beforeDate: '2099-01-01' }, 'key');
    expect(fetchEntityMock).toHaveBeenLastCalledWith(
      'launches',
      expect.objectContaining({ before_date: todayUtc, direction: 'desc' }),
      'key',
    );

    // past + future afterDate short-circuits with empty page and 0 upstream calls
    fetchEntityMock.mockClear();
    const emptyPast = await service.findAll(
      { scope: 'past', afterDate: '2099-01-01' },
      'key',
    );
    expect(emptyPast.items).toEqual([]);
    expect(fetchEntityMock).not.toHaveBeenCalled();
  });

  it('requires exact matches for findBySlug and findByCosparId', async () => {
    fetchEntityMock.mockResolvedValueOnce({
      valid_auth: true,
      count: 1,
      limit: 5,
      total: 1,
      last_page: 1,
      result: [makeRawLaunch({ slug: 'other-launch' })],
    });
    expect(await service.findBySlug('nrol-53', 'key')).toBeNull();

    fetchEntityMock.mockResolvedValueOnce({
      valid_auth: true,
      count: 1,
      limit: 5,
      total: 1,
      last_page: 1,
      result: [makeRawLaunch({ cospar_id: '1958-002' })],
    });
    expect(await service.findByCosparId('1958-001', 'key')).toBeNull();
  });

  it('resolves vehicleSlug and returns empty result without hitting launches if slug misses', async () => {
    resolveEntityIdBySlugMock.mockResolvedValueOnce(1);
    await service.findAll({ vehicleSlug: 'falcon-9' }, 'key');
    expect(fetchEntityMock).toHaveBeenCalledWith(
      'launches',
      expect.objectContaining({ vehicle_id: 1 }),
      'key',
    );

    fetchEntityMock.mockClear();
    resolveEntityIdBySlugMock.mockResolvedValueOnce(null);
    const empty = await service.findAll({ vehicleSlug: 'does-not-exist' }, 'key');
    expect(empty.items).toEqual([]);
    expect(empty.pagination.total).toBe(0);
    expect(fetchEntityMock).not.toHaveBeenCalled();
  });

  it('dispatches numeric ID vs slug in getByIdOrSlugOrThrow and invalidates stale launch slug', async () => {
    resolveLaunchSlugByIdMock
      .mockResolvedValueOnce('stale-slug')
      .mockResolvedValueOnce('nrol-53');

    fetchEntityMock
      .mockResolvedValueOnce({
        valid_auth: true,
        count: 0,
        limit: 1,
        total: 0,
        last_page: 1,
        result: [],
      })
      .mockResolvedValueOnce({
        valid_auth: true,
        count: 1,
        limit: 1,
        total: 1,
        last_page: 1,
        result: [makeRawLaunch()],
      });

    const launch = await service.getByIdOrSlugOrThrow('6338', 'key');
    expect(launch.id).toBe(6338);
    expect(invalidateLaunchMock).toHaveBeenCalledWith(6338);

    resolveLaunchSlugByIdMock.mockResolvedValueOnce(null);
    await expect(
      service.getByIdOrSlugOrThrow('999999', 'key'),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});
