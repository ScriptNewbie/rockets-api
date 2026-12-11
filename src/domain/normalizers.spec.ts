import { LaunchResult, MediaPlatform } from './models.js';
import {
  normalizeCompany,
  normalizeLaunch,
  normalizeLocation,
  normalizeMission,
  normalizePad,
  normalizePagination,
  normalizeTag,
  normalizeVehicle,
} from './normalizers.js';

describe('domain normalizers', () => {
  it('normalizes Explorer I historical launch with negative sort_date', () => {
    const launch = normalizeLaunch(
      {
        id: 6137,
        cospar_id: '1958-001',
        sort_date: '-375999124',
        name: 'Explorer I',
        provider: { id: 165, name: 'U.S. Army', slug: 'us-army' },
        vehicle: {
          id: 186,
          name: 'Jupiter-C',
          company_id: 163,
          slug: 'jupiter-c',
        },
        pad: {
          id: 159,
          name: 'LC-26A',
          location: {
            id: 62,
            name: 'Cape Canaveral SFS',
            state: 'FL',
            statename: 'Florida',
            country: 'United States',
            slug: 'cape-canaveral-sfs',
          },
        },
        missions: [{ id: 8910, name: 'Explorer I', description: null }],
        mission_description: null,
        launch_description: 'Explorer I launch.',
        win_open: null,
        t0: '1958-02-01T03:47Z',
        win_close: null,
        est_date: { month: null, day: null, year: null, quarter: null },
        date_str: 'Feb 01 1958',
        tags: [],
        slug: 'explorer-i',
        weather_summary: null,
        weather_temp: null,
        weather_condition: null,
        weather_wind_mph: null,
        weather_icon: null,
        weather_updated: null,
        quicktext: null,
        media: [],
        result: 1,
        suborbital: false,
        modified: '2026-08-07T02:06:58+00:00',
      },
      Date.UTC(2026, 11, 11),
    );

    expect(launch.cosparId).toBe('1958-001');
    expect(launch.result).toBe(LaunchResult.SUCCESS);
    expect(launch.hasLaunched).toBe(true);
    expect(launch.timing.sortTimestamp).toBe(-375999124);
    expect(launch.timing.sortDate).toBe('1958-02-01T03:47:56.000Z');
    expect(launch.timing.t0).toBe('1958-02-01T03:47:00.000Z');
    expect(launch.timing.estimatedDate).toBeNull();
    expect(launch.weather).toBeNull();
    expect(launch.pad.location.country).toEqual({
      code: 'US',
      name: 'United States',
    });
    expect(launch.pad.location.state).toEqual({
      code: 'FL',
      name: 'Florida',
    });
  });

  it('normalizes NROL-53 weather, X/YouTube media fallbacks, and empty strings', () => {
    const launch = normalizeLaunch(
      {
        id: 6338,
        cospar_id: '',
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
        launch_description: 'Falcon 9 NROL-53.',
        win_open: '2026-12-11T14:01Z',
        t0: '2026-12-11T14:00Z',
        win_close: '2026-12-11T15:21Z',
        est_date: { month: null, day: null, year: 2026, quarter: null },
        date_str: 'Dec 11',
        tags: [{ id: 152, text: 'B1097' }],
        slug: 'nrol-53',
        weather_summary: 'Overcast\nTemp: 55\nWind: 17\n',
        weather_temp: '54.60',
        weather_condition: 'Overcast',
        weather_wind_mph: '17.10',
        weather_icon: 'wi-cloudy',
        weather_updated: '2026-12-11T10:00:42+00:00',
        quicktext: 'Falcon 9 - NROL-53',
        media: [
          {
            id: 3035,
            media_url: 'https://x.com/i/broadcasts/2rJRYjqaenZgAn',
            youtube_vidid: '',
            x_postid: null,
            x_accountid: null,
            bilibili_roomid: null,
            featured: true,
            ldfeatured: true,
            approved: true,
            live_status: false,
          },
          {
            id: 99,
            media_url: null,
            youtube_vidid: '44_tRwbohgQ',
            x_postid: null,
            x_accountid: null,
            bilibili_roomid: null,
            featured: true,
            ldfeatured: false,
            approved: true,
            live_status: null,
          },
          {
            id: 100,
            media_url: null,
            youtube_vidid: null,
            x_postid: null,
            x_accountid: null,
            bilibili_roomid: '21686237',
            featured: false,
            ldfeatured: false,
            approved: true,
            live_status: null,
          },
        ],
        result: -1,
        suborbital: false,
        modified: '2026-12-11T13:49:04+00:00',
      },
      Date.UTC(2026, 11, 11, 12, 0, 0),
    );

    expect(launch.cosparId).toBeNull();
    expect(launch.result).toBe(LaunchResult.NOT_SET);
    expect(launch.hasLaunched).toBe(false);
    expect(launch.timing.estimatedDate).toEqual({
      year: 2026,
      month: null,
      day: null,
      quarter: null,
    });
    expect(launch.weather).toEqual({
      condition: 'Overcast',
      summary: 'Overcast\nTemp: 55\nWind: 17',
      temperatureF: 54.6,
      temperatureC: 12.6,
      windSpeedMph: 17.1,
      windSpeedKph: 27.5,
      icon: 'wi-cloudy',
      updatedAt: '2026-12-11T10:00:42.000Z',
    });
    expect(launch.media[0]).toMatchObject({
      platform: MediaPlatform.X,
      launchDayFeatured: true,
      youtubeVideoId: null,
    });
    expect(launch.media[1]).toMatchObject({
      platform: MediaPlatform.YOUTUBE,
      url: 'https://www.youtube.com/watch?v=44_tRwbohgQ',
      youtubeVideoId: '44_tRwbohgQ',
    });
    expect(launch.media[2]).toMatchObject({
      platform: MediaPlatform.BILIBILI,
      url: 'https://live.bilibili.com/21686237',
      bilibiliRoomId: '21686237',
    });
  });

  it('normalizes locations with latitute typo, empty coords, and missing US state abbr', () => {
    const alcantara = normalizeLocation({
      id: 101,
      name: 'Alcântara Space Center',
      latitute: '',
      latitude: '',
      longitude: '',
      state: null,
      country: { name: 'Brazil', code: 'BR' },
      pads: [{ id: 151, name: 'Launch Pad' }],
      utc_offset: '-3.00',
    });

    expect(alcantara.slug).toBe('alcantara-space-center');
    expect(alcantara.coordinates).toBeNull();
    expect(alcantara.utcOffset).toBe(-3);

    const vandenberg = normalizeLocation({
      id: 60,
      name: 'Vandenberg SFB',
      latitute: '34.632706',
      latitude: undefined,
      longitude: '-120.613393',
      state: { name: 'California' },
      country: { name: 'United States', code: 'US' },
      pads: [{ id: 1, name: 'SLC-4E' }],
      utc_offset: '-8.00',
    });

    expect(vandenberg.coordinates).toEqual({
      latitude: 34.632706,
      longitude: -120.613393,
    });
    expect(vandenberg.state).toEqual({ code: 'CA', name: 'California' });
  });

  it('normalizes companies, vehicles, pads, missions, tags, and pagination', () => {
    expect(
      normalizeCompany({
        id: 32,
        name: 'Boeing',
        slug: 'boeing',
        inactive: true,
        country: { name: 'United States', code: 'US' },
      }),
    ).toEqual({
      id: 32,
      name: 'Boeing',
      slug: 'boeing',
      active: false,
      country: { code: 'US', name: 'United States' },
    });

    expect(
      normalizeVehicle({
        id: 1,
        name: 'Falcon 9',
        company: { id: 1, name: 'SpaceX' },
      }),
    ).toEqual({
      id: 1,
      name: 'Falcon 9',
      slug: 'falcon-9',
      companyId: 1,
      company: { id: 1, name: 'SpaceX', slug: 'spacex' },
    });

    const tbdPad = normalizePad({
      id: 46,
      name: 'Cosmic Girl, 747-400',
      location: {
        name: 'Location TBD',
        id: 46,
        latitude: '',
        longitude: '',
        state: null,
        country: { code: '', name: 'Country TBD' },
      },
      full_name: 'Cosmic Girl, 747-400, Location TBD',
    });

    expect(tbdPad.slug).toBe('cosmic-girl-747-400-location-tbd');
    expect(tbdPad.location.country).toEqual({
      code: null,
      name: 'Country TBD',
    });

    expect(
      normalizeMission({
        id: 10075,
        name: 'NROL-53',
        description: null,
        launch_id: 6338,
        company: { id: 79, name: 'TBD' },
      }),
    ).toEqual({
      id: 10075,
      name: 'NROL-53',
      description: null,
      launchId: 6338,
      company: { id: 79, name: 'TBD', slug: 'tbd' },
    });

    expect(
      normalizeTag({ id: 19, text: 'Air Launch', slug: 'air-launch' }),
    ).toEqual({
      id: 19,
      text: 'Air Launch',
      slug: 'air-launch',
    });

    expect(
      normalizePagination(
        { count: 25, limit: 25, total: 113, last_page: 5 },
        2,
      ),
    ).toEqual({
      page: 2,
      limit: 25,
      count: 25,
      total: 113,
      totalPages: 5,
      hasNextPage: true,
      hasPreviousPage: true,
    });
  });

  it('keeps sortTimestamp and sortDate null with hasLaunched=false when sort_date is missing', () => {
    const launch = normalizeLaunch({
      id: 7000,
      cospar_id: null,
      sort_date: '',
      name: 'TBD Mission',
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
      missions: [],
      mission_description: null,
      launch_description: null,
      win_open: null,
      t0: null,
      win_close: null,
      est_date: null,
      date_str: null,
      tags: [],
      slug: 'tbd-mission',
      weather_summary: null,
      weather_temp: null,
      weather_icon: null,
      weather_updated: null,
      quicktext: null,
      media: [],
      result: null,
      suborbital: false,
      modified: null,
    });

    expect(launch.timing.sortTimestamp).toBeNull();
    expect(launch.timing.sortDate).toBeNull();
    expect(launch.hasLaunched).toBe(false);
  });

  it('marks hasLaunched=true when upstream recorded a result even without a sort_date', () => {
    const launch = normalizeLaunch({
      id: 7000,
      cospar_id: null,
      sort_date: '',
      name: 'TBD Mission',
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
      missions: [],
      mission_description: null,
      launch_description: null,
      win_open: null,
      t0: null,
      win_close: null,
      est_date: null,
      date_str: null,
      tags: [],
      slug: 'tbd-mission',
      weather_summary: null,
      weather_temp: null,
      weather_icon: null,
      weather_updated: null,
      quicktext: null,
      media: [],
      result: 1,
      suborbital: false,
      modified: null,
    });

    expect(launch.result).toBe(LaunchResult.SUCCESS);
    expect(launch.hasLaunched).toBe(true);
  });
});
