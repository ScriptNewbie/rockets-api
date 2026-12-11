import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from 'node:http';
import type { AddressInfo } from 'node:net';
import type {
  UpstreamCompany,
  UpstreamLaunch,
  UpstreamLocation,
  UpstreamMission,
  UpstreamPad,
  UpstreamTag,
  UpstreamVehicle,
} from '../../src/upstream/upstream.types.js';

export interface RecordedUpstreamRequest {
  endpoint: string;
  query: Record<string, string>;
  authorization: string | undefined;
  accept: string | undefined;
}

export type MockEndpointOverride = (
  query: Record<string, string>,
  req: IncomingMessage,
  res: ServerResponse,
) => boolean | Promise<boolean>;

export const VALID_TEST_API_KEY = 'valid-test-key';

const COMPANIES: UpstreamCompany[] = [
  {
    id: 1,
    name: 'SpaceX',
    slug: 'spacex',
    inactive: false,
    country: { name: 'United States', code: 'US' },
  },
  {
    id: 26,
    name: 'Rocket Lab',
    slug: 'rocket-lab',
    inactive: false,
    country: { name: 'New Zealand', code: 'NZ' },
  },
  {
    id: 32,
    name: 'Boeing',
    slug: 'boeing',
    inactive: true,
    country: { name: 'United States', code: 'US' },
  },
  {
    id: 79,
    name: 'TBD',
    slug: 'tbd',
    inactive: false,
    country: { name: 'Country TBD', code: '' },
  },
  {
    id: 165,
    name: 'U.S. Army',
    slug: 'us-army',
    inactive: true,
    country: { name: 'United States', code: 'US' },
  },
];

const VEHICLES: UpstreamVehicle[] = [
  { id: 1, name: 'Falcon 9', company: { id: 1, name: 'SpaceX' } },
  { id: 18, name: 'Electron', company: { id: 26, name: 'Rocket Lab' } },
  { id: 186, name: 'Jupiter-C', company: { id: 165, name: 'U.S. Army' } },
];

const LOCATIONS: UpstreamLocation[] = [
  {
    id: 60,
    name: 'Vandenberg SFB',
    latitute: '34.632706',
    longitude: '-120.613393',
    state: { name: 'California' },
    country: { name: 'United States', code: 'US' },
    pads: [{ id: 1, name: 'SLC-4E' }],
    utc_offset: '-8.00',
  },
  {
    id: 20,
    name: 'Rocket Lab Launch Complex, Mahia Peninsula',
    latitute: '-39.2615',
    longitude: '177.8649',
    state: null,
    country: { name: 'New Zealand', code: 'NZ' },
    pads: [{ id: 88, name: 'Pad TBD' }],
    utc_offset: '12.00',
  },
  {
    id: 62,
    name: 'Cape Canaveral SFS',
    latitute: '28.4889',
    longitude: '-80.5778',
    state: { name: 'Florida' },
    country: { name: 'United States', code: 'US' },
    pads: [{ id: 159, name: 'LC-26A' }],
    utc_offset: '-5.00',
  },
  {
    id: 101,
    name: 'Alcântara Space Center',
    latitute: '',
    latitude: '',
    longitude: '',
    state: null,
    country: { name: 'Brazil', code: 'BR' },
    pads: [{ id: 151, name: 'Launch Pad' }],
    utc_offset: '-3.00',
  },
];

const PADS: UpstreamPad[] = [
  {
    id: 1,
    name: 'SLC-4E',
    location: {
      id: 60,
      name: 'Vandenberg SFB',
      latitude: '34.632706',
      longitude: '-120.613393',
      state: { abbr: 'CA', name: 'California' },
      country: { code: 'US', name: 'United States' },
    },
    full_name: 'SLC-4E, Vandenberg SFB',
  },
  {
    id: 88,
    name: 'Pad TBD',
    location: {
      id: 20,
      name: 'Rocket Lab Launch Complex, Mahia Peninsula',
      latitude: '-39.2615',
      longitude: '177.8649',
      state: null,
      country: { code: 'NZ', name: 'New Zealand' },
    },
    full_name: 'Pad TBD, Rocket Lab Launch Complex, Mahia Peninsula',
  },
  {
    id: 46,
    name: 'Cosmic Girl, 747-400',
    location: {
      id: 46,
      name: 'Location TBD',
      latitude: '',
      longitude: '',
      state: null,
      country: { code: '', name: 'Country TBD' },
    },
    full_name: 'Cosmic Girl, 747-400, Location TBD',
  },
  {
    id: 159,
    name: 'LC-26A',
    location: {
      id: 62,
      name: 'Cape Canaveral SFS',
      latitude: '28.4889',
      longitude: '-80.5778',
      state: { abbr: 'FL', name: 'Florida' },
      country: { code: 'US', name: 'United States' },
    },
    full_name: 'LC-26A, Cape Canaveral SFS',
  },
];

const TAGS: UpstreamTag[] = [
  { id: 19, text: 'Air Launch', slug: 'air-launch' },
  { id: 25, text: 'Earth Observation Satellite', slug: 'earth-observation-satellite' },
  { id: 152, text: 'B1097', slug: 'b1097' },
];

const MISSIONS: UpstreamMission[] = [
  {
    id: 10075,
    name: 'NROL-53',
    description: 'Classified NRO payload.',
    launch_id: 6338,
    company: { id: 79, name: 'TBD' },
  },
  {
    id: 8910,
    name: 'Explorer I',
    description: 'First US orbital satellite.',
    launch_id: 6137,
    company: { id: 165, name: 'U.S. Army' },
  },
];

export const MOCK_LAUNCHES: UpstreamLaunch[] = [
  {
    id: 6137,
    cospar_id: '1958-001',
    sort_date: '-375999124',
    name: 'Explorer I',
    provider: { id: 165, name: 'U.S. Army', slug: 'us-army' },
    vehicle: { id: 186, name: 'Jupiter-C', company_id: 165, slug: 'jupiter-c' },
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
    missions: [
      { id: 8910, name: 'Explorer I', description: 'First US orbital satellite.' },
    ],
    mission_description: 'First US orbital satellite.',
    launch_description: 'A U.S. Army Jupiter-C rocket launched Explorer I.',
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
    quicktext: 'Jupiter-C - Explorer I',
    media: [],
    result: 1,
    suborbital: false,
    modified: '2026-08-07T02:06:58+00:00',
  },
  {
    id: 6338,
    cospar_id: null,
    sort_date: '1924905600',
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
    launch_description: 'A SpaceX Falcon 9 rocket will launch NROL-53.',
    win_open: '2030-12-31T00:01Z',
    t0: '2030-12-31T00:00Z',
    win_close: '2030-12-31T01:21Z',
    est_date: { month: null, day: null, year: null, quarter: null },
    date_str: 'Dec 31',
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
        media_url: null,
        youtube_vidid: '44_tRwbohgQ',
        x_postid: null,
        x_accountid: null,
        bilibili_roomid: null,
        featured: true,
        ldfeatured: true,
        approved: true,
        live_status: false,
      },
    ],
    result: -1,
    suborbital: false,
    modified: '2026-12-11T13:49:04+00:00',
  },
  {
    id: 6339,
    cospar_id: '',
    sort_date: '1924992000',
    name: 'USSF-321',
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
    missions: [{ id: 10076, name: 'USSF-321', description: 'SBST mission.' }],
    mission_description: 'SBST mission.',
    launch_description: 'A SpaceX Falcon 9 rocket will launch USSF-321.',
    win_open: null,
    t0: '2031-01-01T00:00Z',
    win_close: null,
    est_date: { month: null, day: null, year: 2031, quarter: null },
    date_str: 'Jan 01',
    tags: [{ id: 19, text: 'Air Launch' }],
    slug: 'ussf-321',
    weather_summary: null,
    weather_temp: null,
    weather_condition: null,
    weather_wind_mph: null,
    weather_icon: null,
    weather_updated: null,
    quicktext: 'Falcon 9 - USSF-321',
    media: [],
    result: -1,
    suborbital: false,
    modified: '2026-12-10T19:58:04+00:00',
  },
  {
    id: 6208,
    cospar_id: '',
    sort_date: '1925078400',
    name: 'BlackSky Gen-3',
    provider: { id: 26, name: 'Rocket Lab', slug: 'rocket-lab' },
    vehicle: { id: 18, name: 'Electron', company_id: 26, slug: 'electron' },
    pad: {
      id: 88,
      name: 'Pad TBD',
      location: {
        id: 20,
        name: 'Rocket Lab Launch Complex, Mahia Peninsula',
        state: null,
        statename: null,
        country: 'New Zealand',
        slug: 'rocket-lab-launch-complex-mahia-peninsula',
      },
    },
    missions: [
      { id: 9553, name: 'BlackSky Gen-3', description: 'Earth observation.' },
    ],
    mission_description: 'Earth observation.',
    launch_description: 'A Rocket Lab Electron rocket will launch BlackSky Gen-3.',
    win_open: null,
    t0: '2031-01-02T00:00Z',
    win_close: null,
    est_date: { month: null, day: null, year: 2031, quarter: null },
    date_str: 'Jan 02',
    tags: [{ id: 25, text: 'Earth Observation Satellite' }],
    slug: 'blacksky-gen-3',
    weather_summary: null,
    weather_temp: null,
    weather_condition: null,
    weather_wind_mph: null,
    weather_icon: null,
    weather_updated: null,
    quicktext: 'Electron - BlackSky Gen-3',
    media: [],
    result: -1,
    suborbital: false,
    modified: '2026-12-10T22:08:58+00:00',
  },
];

function paginate<T>(items: T[], query: Record<string, string>) {
  const limit = Math.min(25, Math.max(1, Number(query.limit ?? 25) || 25));
  const page = Math.max(1, Number(query.page ?? 1) || 1);
  const total = items.length;
  const lastPage = Math.max(1, Math.ceil(total / limit));
  const start = (page - 1) * limit;
  const sliced = items.slice(start, start + limit);
  return {
    valid_auth: true,
    count: sliced.length,
    limit,
    total,
    last_page: lastPage,
    result: sliced,
  };
}

export class MockRocketLaunchServer {
  private server: Server | null = null;
  private readonly endpointOverrides = new Map<string, MockEndpointOverride>();
  readonly requests: RecordedUpstreamRequest[] = [];
  url = '';

  resetRequests(): void {
    this.requests.length = 0;
  }

  setEndpointOverride(endpoint: string, handler: MockEndpointOverride): void {
    this.endpointOverrides.set(endpoint, handler);
  }

  resetOverrides(): void {
    this.endpointOverrides.clear();
  }

  async start(): Promise<void> {
    this.server = createServer((req, res) => {
      void this.handleRequest(req, res);
    });
    await new Promise<void>((resolve) => {
      this.server!.listen(0, '127.0.0.1', () => {
        const address = this.server!.address() as AddressInfo;
        this.url = `http://127.0.0.1:${address.port}/json`;
        resolve();
      });
    });
  }

  async stop(): Promise<void> {
    if (!this.server) {
      return;
    }
    await new Promise<void>((resolve, reject) => {
      this.server!.close((err) => (err ? reject(err) : resolve()));
    });
    this.server = null;
  }

  private async handleRequest(
    req: IncomingMessage,
    res: ServerResponse,
  ): Promise<void> {
    const parsedUrl = new URL(req.url ?? '/', 'http://127.0.0.1');
    const endpoint = parsedUrl.pathname.replace(/^\/json\//, '');
    const query: Record<string, string> = {};
    for (const [k, v] of parsedUrl.searchParams.entries()) {
      query[k] = v;
    }
    const authorization = req.headers.authorization;
    const accept = req.headers.accept;
    this.requests.push({ endpoint, query, authorization, accept });

    const bearer = authorization?.replace(/^Bearer\s+/i, '').trim() ?? '';
    const isLaunches = endpoint === 'launches';

    if (!bearer) {
      if (isLaunches) {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ errors: ['Unauthorized'] }));
      } else {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=UTF-8' });
        res.end(JSON.stringify({ errors: ['Valid API key is required.'] }));
      }
      return;
    }

    if (bearer !== VALID_TEST_API_KEY) {
      if (isLaunches) {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ errors: ['Invalid API key'] }));
      } else {
        res.writeHead(404, { 'Content-Type': 'text/html; charset=UTF-8' });
        res.end('<!DOCTYPE html><html><body>Not Found</body></html>');
      }
      return;
    }

    const override = this.endpointOverrides.get(endpoint);
    if (override && (await override(query, req, res))) {
      return;
    }

    if (endpoint === 'launches') {
      this.handleLaunches(query, req.headers.accept, res);
      return;
    }
    if (endpoint === 'companies') {
      this.handleCompanies(query, res);
      return;
    }
    if (endpoint === 'vehicles') {
      this.handleVehicles(query, res);
      return;
    }
    if (endpoint === 'locations') {
      this.handleLocations(query, res);
      return;
    }
    if (endpoint === 'pads') {
      this.handlePads(query, res);
      return;
    }
    if (endpoint === 'missions') {
      this.handleMissions(query, res);
      return;
    }
    if (endpoint === 'tags') {
      this.handleTags(query, res);
      return;
    }

    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ errors: ['Unknown endpoint'] }));
  }

  private handleLaunches(
    query: Record<string, string>,
    acceptHeader: string | undefined,
    res: ServerResponse,
  ): void {
    // Deliberately mimic broken upstream ?id= when no slug/date params narrow it down.
    let list = [...MOCK_LAUNCHES];

    if (query.slug) {
      list = list.filter((l) => l.slug === query.slug);
    } else if (query.cospar_id) {
      list = list.filter((l) => l.cospar_id === query.cospar_id);
    } else {
      const hasDateBounds = Boolean(
        query.after_date || query.before_date || query.modified_since || query.id,
      );
      if (!hasDateBounds) {
        // Default future launches only
        list = list.filter((l) => Number(l.sort_date) >= 1800000000);
      }
      if (query.after_date) {
        const afterTs = Date.parse(`${query.after_date}T00:00:00Z`) / 1000;
        list = list.filter((l) => Number(l.sort_date) >= afterTs);
      }
      if (query.before_date) {
        const beforeTs = Date.parse(`${query.before_date}T23:59:59Z`) / 1000;
        list = list.filter((l) => Number(l.sort_date) <= beforeTs);
      }
    }

    if (query.provider_id) {
      list = list.filter((l) => l.provider.id === Number(query.provider_id));
    }
    if (query.vehicle_id) {
      list = list.filter((l) => l.vehicle.id === Number(query.vehicle_id));
    }
    if (query.location_id) {
      list = list.filter((l) => l.pad.location.id === Number(query.location_id));
    }
    if (query.pad_id) {
      list = list.filter((l) => l.pad.id === Number(query.pad_id));
    }
    if (query.tag_id) {
      list = list.filter((l) =>
        l.tags.some((t) => t.id === Number(query.tag_id)),
      );
    }
    if (query.state_abbr) {
      list = list.filter((l) => l.pad.location.state === query.state_abbr);
    }
    if (query.search) {
      const q = query.search.toLowerCase();
      list = list.filter(
        (l) =>
          l.name.toLowerCase().includes(q) ||
          l.vehicle.name.toLowerCase().includes(q) ||
          l.provider.name.toLowerCase().includes(q),
      );
    }

    list.sort((a, b) =>
      query.direction === 'desc'
        ? Number(b.sort_date) - Number(a.sort_date)
        : Number(a.sort_date) - Number(b.sort_date),
    );

    const payload = paginate(list, query);
    const body = acceptHeader?.includes('application/json')
      ? { response: payload }
      : payload;

    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(body));
  }

  private handleCompanies(query: Record<string, string>, res: ServerResponse): void {
    let list = [...COMPANIES];
    if (query.id) {
      list = list.filter((c) => c.id === Number(query.id));
    }
    if (query.slug) {
      list = list.filter((c) => c.slug === query.slug);
    }
    if (query.name) {
      const q = query.name.toLowerCase();
      list = list.filter((c) => c.name.toLowerCase().includes(q));
    }
    if (query.country_code) {
      list = list.filter((c) => c.country?.code === query.country_code);
    }
    if (query.inactive !== undefined) {
      const wantInactive = query.inactive === '1';
      list = list.filter((c) => c.inactive === wantInactive);
    }

    res.writeHead(200, { 'Content-Type': 'text/html; charset=UTF-8' });
    res.end(JSON.stringify(paginate(list, query)));
  }

  private handleVehicles(query: Record<string, string>, res: ServerResponse): void {
    if (query.slug) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=UTF-8' });
      res.end(
        JSON.stringify({
          errors: ['Invalid parameter: slug'],
          ...paginate(VEHICLES, query),
        }),
      );
      return;
    }
    let list = [...VEHICLES];
    if (query.id) {
      list = list.filter((v) => v.id === Number(query.id));
    }
    if (query.name) {
      const q = query.name.toLowerCase();
      list = list.filter((v) => v.name.toLowerCase().includes(q));
    }
    if (query.company_id) {
      list = list.filter((v) => v.company?.id === Number(query.company_id));
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=UTF-8' });
    res.end(JSON.stringify(paginate(list, query)));
  }

  private handleLocations(query: Record<string, string>, res: ServerResponse): void {
    if (query.slug) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=UTF-8' });
      res.end(
        JSON.stringify({
          errors: ['Invalid parameter: slug'],
          ...paginate(LOCATIONS, query),
        }),
      );
      return;
    }
    let list = [...LOCATIONS];
    if (query.id) {
      list = list.filter((l) => l.id === Number(query.id));
    }
    if (query.name) {
      const q = query.name.toLowerCase();
      list = list.filter((l) => l.name.toLowerCase().includes(q));
    }
    if (query.country_code) {
      list = list.filter((l) => l.country?.code === query.country_code);
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=UTF-8' });
    res.end(JSON.stringify(paginate(list, query)));
  }

  private handlePads(query: Record<string, string>, res: ServerResponse): void {
    let list = [...PADS];
    if (query.id) {
      list = list.filter((p) => p.id === Number(query.id));
    }
    if (query.name) {
      const q = query.name.toLowerCase();
      list = list.filter((p) => p.name.toLowerCase().includes(q));
    }
    if (query.location_id) {
      list = list.filter((p) => p.location.id === Number(query.location_id));
    }
    if (query.country_code) {
      list = list.filter((p) => p.location.country?.code === query.country_code);
    }
    if (query.state_abbr) {
      list = list.filter((p) => p.location.state?.abbr === query.state_abbr);
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=UTF-8' });
    res.end(JSON.stringify(paginate(list, query)));
  }

  private handleMissions(query: Record<string, string>, res: ServerResponse): void {
    let list = [...MISSIONS];
    if (query.id) {
      list = list.filter((m) => m.id === Number(query.id));
    }
    if (query.name) {
      const q = query.name.toLowerCase();
      list = list.filter((m) => m.name.toLowerCase().includes(q));
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=UTF-8' });
    res.end(JSON.stringify(paginate(list, query)));
  }

  private handleTags(query: Record<string, string>, res: ServerResponse): void {
    if (query.slug) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=UTF-8' });
      res.end(
        JSON.stringify({
          errors: ['Invalid parameter: slug'],
          ...paginate(TAGS, query),
        }),
      );
      return;
    }
    let list = [...TAGS];
    if (query.id) {
      list = list.filter((t) => t.id === Number(query.id));
    }
    if (query.text) {
      const q = query.text.toLowerCase();
      list = list.filter((t) => t.text.toLowerCase().includes(q));
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=UTF-8' });
    res.end(JSON.stringify(paginate(list, query)));
  }
}
