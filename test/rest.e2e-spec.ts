import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { vi } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import { ATTRIBUTION_HEADER, DATA_ATTRIBUTION } from '../src/common/attribution.js';
import { IndexRepository } from '../src/index-store/index.repository.js';
import {
  MockRocketLaunchServer,
  VALID_TEST_API_KEY,
} from './helpers/mock-upstream.js';

describe('REST v1 API (e2e)', () => {
  let mockUpstream: MockRocketLaunchServer;
  let app: INestApplication<App>;
  const origUpstreamUrl = process.env.UPSTREAM_BASE_URL;
  const origDatabaseUrl = process.env.DATABASE_URL;

  beforeAll(async () => {
    mockUpstream = new MockRocketLaunchServer();
    await mockUpstream.start();

    process.env.UPSTREAM_BASE_URL = mockUpstream.url;
    process.env.DATABASE_URL = 'file::memory:';

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
  });

  beforeEach(() => {
    mockUpstream.resetRequests();
    mockUpstream.resetOverrides();
  });

  afterAll(async () => {
    await app.close();
    await mockUpstream.stop();
    if (origUpstreamUrl === undefined) {
      delete process.env.UPSTREAM_BASE_URL;
    } else {
      process.env.UPSTREAM_BASE_URL = origUpstreamUrl;
    }
    if (origDatabaseUrl === undefined) {
      delete process.env.DATABASE_URL;
    } else {
      process.env.DATABASE_URL = origDatabaseUrl;
    }
  });

  it('serves /health publicly via Terminus and /docs-json OpenAPI document without auth', async () => {
    const healthRes = await request(app.getHttpServer())
      .get('/health')
      .expect(200);
    expect(healthRes.body.status).toBe('ok');
    expect(healthRes.body.info?.database?.status).toBe('up');
    expect(healthRes.body.details?.database?.status).toBe('up');
    expect(healthRes.headers[ATTRIBUTION_HEADER.toLowerCase()]).toBe(
      DATA_ATTRIBUTION,
    );

    const docsRes = await request(app.getHttpServer())
      .get('/docs-json')
      .expect(200);
    expect(docsRes.body.openapi).toBeDefined();
    expect(docsRes.body.paths['/v1/launches']).toBeDefined();
    expect(docsRes.body.paths['/v1/vehicles/{idOrSlug}']).toBeDefined();
  });

  it('enforces API key passthrough, attribution on error/404s, and normalizes auth failures', async () => {
    const unauthRes = await request(app.getHttpServer())
      .get('/v1/launches')
      .expect(401);
    expect(unauthRes.headers[ATTRIBUTION_HEADER.toLowerCase()]).toBe(
      DATA_ATTRIBUTION,
    );

    const unknownRouteRes = await request(app.getHttpServer())
      .get('/v1/does-not-exist-route')
      .set('Authorization', `Bearer ${VALID_TEST_API_KEY}`)
      .expect(404);
    expect(unknownRouteRes.headers[ATTRIBUTION_HEADER.toLowerCase()]).toBe(
      DATA_ATTRIBUTION,
    );

    await request(app.getHttpServer())
      .get('/v1/launches')
      .set('Authorization', 'Bearer wrong-key')
      .expect(401);

    // Non-launch upstream returns 404 HTML when key is invalid; wrapper normalizes to 401
    await request(app.getHttpServer())
      .get('/v1/companies')
      .set('Authorization', 'Bearer wrong-key')
      .expect(401);

    const xApiKeyRes = await request(app.getHttpServer())
      .get('/v1/companies?limit=2')
      .set('X-API-Key', VALID_TEST_API_KEY)
      .expect(200);

    expect(xApiKeyRes.body.attribution).toBe(DATA_ATTRIBUTION);
    expect(mockUpstream.requests[mockUpstream.requests.length - 1].authorization).toBe(
      `Bearer ${VALID_TEST_API_KEY}`,
    );
  });

  it('validates REST query and path parameters strictly with Zod', async () => {
    await request(app.getHttpServer())
      .get('/v1/launches?limit=26')
      .set('Authorization', `Bearer ${VALID_TEST_API_KEY}`)
      .expect(400);

    await request(app.getHttpServer())
      .get('/v1/launches?afterDate=2026-02-30')
      .set('Authorization', `Bearer ${VALID_TEST_API_KEY}`)
      .expect(400);

    await request(app.getHttpServer())
      .get('/v1/missions/not-a-number')
      .set('Authorization', `Bearer ${VALID_TEST_API_KEY}`)
      .expect(400);
  });

  it('resolves launches by slug, COSPAR ID, and numeric ID (via backfill) despite broken upstream ?id=', async () => {
    // Cold DB lookup for historical launch 6137 (Explorer I) resolves via backfill
    const byIdRes = await request(app.getHttpServer())
      .get('/v1/launches/6137')
      .set('Authorization', `Bearer ${VALID_TEST_API_KEY}`)
      .expect(200);

    expect(byIdRes.body.data.id).toBe(6137);
    expect(byIdRes.body.data.slug).toBe('explorer-i');
    expect(byIdRes.body.data.timing.sortTimestamp).toBe(-375999124);
    expect(byIdRes.body.data.result).toBe('SUCCESS');

    const bySlugRes = await request(app.getHttpServer())
      .get('/v1/launches/nrol-53')
      .set('Authorization', `Bearer ${VALID_TEST_API_KEY}`)
      .expect(200);

    expect(bySlugRes.body.data.id).toBe(6338);
    expect(bySlugRes.body.data.weather.temperatureF).toBe(54.6);
    expect(bySlugRes.body.data.media[0].url).toBe(
      'https://www.youtube.com/watch?v=44_tRwbohgQ',
    );

    const byCosparRes = await request(app.getHttpServer())
      .get('/v1/launches/cospar/1958-001')
      .set('Authorization', `Bearer ${VALID_TEST_API_KEY}`)
      .expect(200);
    expect(byCosparRes.body.data.name).toBe('Explorer I');

    await request(app.getHttpServer())
      .get('/v1/launches/999999999')
      .set('Authorization', `Bearer ${VALID_TEST_API_KEY}`)
      .expect(404);
  });

  it('supports slug lookups for vehicles, locations, pads, and tags plus nested sub-resources', async () => {
    const vehicleRes = await request(app.getHttpServer())
      .get('/v1/vehicles/falcon-9')
      .set('Authorization', `Bearer ${VALID_TEST_API_KEY}`)
      .expect(200);
    expect(vehicleRes.body.data.id).toBe(1);
    expect(vehicleRes.body.data.slug).toBe('falcon-9');

    const vehicleLaunchesRes = await request(app.getHttpServer())
      .get('/v1/vehicles/falcon-9/launches?scope=upcoming')
      .set('Authorization', `Bearer ${VALID_TEST_API_KEY}`)
      .expect(200);
    expect(vehicleLaunchesRes.body.data.length).toBe(2);

    const locationRes = await request(app.getHttpServer())
      .get('/v1/locations/vandenberg-sfb')
      .set('Authorization', `Bearer ${VALID_TEST_API_KEY}`)
      .expect(200);
    expect(locationRes.body.data.coordinates).toEqual({
      latitude: 34.632706,
      longitude: -120.613393,
    });
    expect(locationRes.body.data.state).toEqual({
      code: 'CA',
      name: 'California',
    });

    const locationPadsRes = await request(app.getHttpServer())
      .get('/v1/locations/vandenberg-sfb/pads')
      .set('Authorization', `Bearer ${VALID_TEST_API_KEY}`)
      .expect(200);
    expect(locationPadsRes.body.data[0].id).toBe(1);

    const padRes = await request(app.getHttpServer())
      .get('/v1/pads/slc-4e-vandenberg-sfb')
      .set('Authorization', `Bearer ${VALID_TEST_API_KEY}`)
      .expect(200);
    expect(padRes.body.data.id).toBe(1);

    const tagRes = await request(app.getHttpServer())
      .get('/v1/tags/air-launch')
      .set('Authorization', `Bearer ${VALID_TEST_API_KEY}`)
      .expect(200);
    expect(tagRes.body.data.id).toBe(19);

    const tagLaunchesRes = await request(app.getHttpServer())
      .get('/v1/tags/air-launch/launches?scope=all')
      .set('Authorization', `Bearer ${VALID_TEST_API_KEY}`)
      .expect(200);
    expect(tagLaunchesRes.body.data.map((l: { id: number }) => l.id)).toEqual([
      6339,
    ]);

    const companyRes = await request(app.getHttpServer())
      .get('/v1/companies?active=false')
      .set('Authorization', `Bearer ${VALID_TEST_API_KEY}`)
      .expect(200);
    expect(
      companyRes.body.data.every((c: { active: boolean }) => c.active === false),
    ).toBe(true);

    const companyVehiclesRes = await request(app.getHttpServer())
      .get('/v1/companies/spacex/vehicles')
      .set('Authorization', `Bearer ${VALID_TEST_API_KEY}`)
      .expect(200);
    expect(companyVehiclesRes.body.data[0].name).toBe('Falcon 9');

    const missionRes = await request(app.getHttpServer())
      .get('/v1/missions/10075')
      .set('Authorization', `Bearer ${VALID_TEST_API_KEY}`)
      .expect(200);
    expect(missionRes.body.data.launchId).toBe(6338);
  });

  it('omits Accept header upstream, clamps scope date overrides, and returns 404 for unknown entities', async () => {
    const upcomingWithOldAfter = await request(app.getHttpServer())
      .get('/v1/launches/upcoming?afterDate=2000-01-01')
      .set('Authorization', `Bearer ${VALID_TEST_API_KEY}`)
      .expect(200);

    expect(
      upcomingWithOldAfter.body.data.map((l: { id: number }) => l.id),
    ).not.toContain(6137);
    expect(
      mockUpstream.requests
        .filter((r) => r.endpoint === 'launches')
        .every((r) => !r.accept?.includes('application/json')),
    ).toBe(true);

    const pastWithFutureBefore = await request(app.getHttpServer())
      .get('/v1/launches/past?beforeDate=2099-01-01')
      .set('Authorization', `Bearer ${VALID_TEST_API_KEY}`)
      .expect(200);
    expect(
      pastWithFutureBefore.body.data.every(
        (l: { hasLaunched: boolean }) => l.hasLaunched === true,
      ),
    ).toBe(true);

    mockUpstream.resetRequests();
    const impossibleUpcoming = await request(app.getHttpServer())
      .get('/v1/launches/upcoming?beforeDate=2000-01-01')
      .set('Authorization', `Bearer ${VALID_TEST_API_KEY}`)
      .expect(200);
    expect(impossibleUpcoming.body.data).toEqual([]);
    expect(mockUpstream.requests).toHaveLength(0);

    for (const path of [
      '/v1/companies/99999999',
      '/v1/companies/nonexistent-company-slug',
      '/v1/vehicles/99999999',
      '/v1/vehicles/nonexistent-vehicle-slug',
      '/v1/locations/99999999',
      '/v1/locations/nonexistent-location-slug',
      '/v1/pads/99999999',
      '/v1/pads/nonexistent-pad-slug',
      '/v1/tags/99999999',
      '/v1/tags/nonexistent-tag-slug',
      '/v1/missions/99999999',
      '/v1/launches/nonexistent-launch-slug',
    ]) {
      await request(app.getHttpServer())
        .get(path)
        .set('Authorization', `Bearer ${VALID_TEST_API_KEY}`)
        .expect(404);
    }
  });

  it('enforces per-caller rate limiting with 429 and Retry-After while exempting /health', async () => {
    const prevLimit = process.env.THROTTLE_LIMIT;
    const prevTtl = process.env.THROTTLE_TTL_MS;
    let throttledApp: INestApplication<App> | undefined;

    try {
      process.env.THROTTLE_LIMIT = '3';
      process.env.THROTTLE_TTL_MS = '60000';

      const moduleRef = await Test.createTestingModule({
        imports: [AppModule],
      }).compile();
      throttledApp = moduleRef.createNestApplication();
      configureApp(throttledApp);
      await throttledApp.init();
    } finally {
      if (prevLimit === undefined) {
        delete process.env.THROTTLE_LIMIT;
      } else {
        process.env.THROTTLE_LIMIT = prevLimit;
      }
      if (prevTtl === undefined) {
        delete process.env.THROTTLE_TTL_MS;
      } else {
        process.env.THROTTLE_TTL_MS = prevTtl;
      }
    }

    try {
      for (let i = 0; i < 3; i += 1) {
        await request(throttledApp.getHttpServer())
          .get('/v1/companies?limit=1')
          .set('Authorization', `Bearer ${VALID_TEST_API_KEY}`)
          .expect(200);
      }

      const blocked = await request(throttledApp.getHttpServer())
        .get('/v1/companies?limit=1')
        .set('Authorization', `Bearer ${VALID_TEST_API_KEY}`)
        .expect(429);
      expect(blocked.headers['retry-after']).toBeDefined();
      expect(blocked.headers[ATTRIBUTION_HEADER.toLowerCase()]).toBe(
        DATA_ATTRIBUTION,
      );
      expect(blocked.body.code).toBe('RATE_LIMITED');

      // Another caller key is isolated and unaffected
      await request(throttledApp.getHttpServer())
        .get('/v1/companies?limit=1')
        .set('Authorization', 'Bearer separate-caller-key')
        .expect(401);

      // /health skips both the per-caller and the per-IP bucket (IP limit here is 6),
      // so uptime monitors sharing an IP never see 429s.
      for (let i = 0; i < 8; i += 1) {
        await request(throttledApp.getHttpServer()).get('/health').expect(200);
      }
    } finally {
      await throttledApp?.close();
    }
  });

  it('blocks rotating fake API keys via IP bucket and honors TRUST_PROXY=1', async () => {
    const prevLimit = process.env.THROTTLE_LIMIT;
    const prevIpLimit = process.env.THROTTLE_IP_LIMIT;
    const prevTtl = process.env.THROTTLE_TTL_MS;
    const prevTrustProxy = process.env.TRUST_PROXY;
    let throttledApp: INestApplication<App> | undefined;

    try {
      process.env.THROTTLE_LIMIT = '10';
      process.env.THROTTLE_IP_LIMIT = '2';
      process.env.THROTTLE_TTL_MS = '60000';
      process.env.TRUST_PROXY = '1';

      const moduleRef = await Test.createTestingModule({
        imports: [AppModule],
      }).compile();
      throttledApp = moduleRef.createNestApplication();
      configureApp(throttledApp);
      await throttledApp.init();
    } finally {
      if (prevLimit === undefined) {
        delete process.env.THROTTLE_LIMIT;
      } else {
        process.env.THROTTLE_LIMIT = prevLimit;
      }
      if (prevIpLimit === undefined) {
        delete process.env.THROTTLE_IP_LIMIT;
      } else {
        process.env.THROTTLE_IP_LIMIT = prevIpLimit;
      }
      if (prevTtl === undefined) {
        delete process.env.THROTTLE_TTL_MS;
      } else {
        process.env.THROTTLE_TTL_MS = prevTtl;
      }
      if (prevTrustProxy === undefined) {
        delete process.env.TRUST_PROXY;
      } else {
        process.env.TRUST_PROXY = prevTrustProxy;
      }
    }

    try {
      await request(throttledApp.getHttpServer())
        .get('/v1/companies?limit=1')
        .set('X-Forwarded-For', '203.0.113.10')
        .set('Authorization', 'Bearer fake-key-1')
        .expect(401);

      await request(throttledApp.getHttpServer())
        .get('/v1/companies?limit=1')
        .set('X-Forwarded-For', '203.0.113.10')
        .set('Authorization', 'Bearer fake-key-2')
        .expect(401);

      mockUpstream.resetRequests();
      const blocked = await request(throttledApp.getHttpServer())
        .get('/v1/companies?limit=1')
        .set('X-Forwarded-For', '203.0.113.10')
        .set('Authorization', 'Bearer fake-key-3')
        .expect(429);
      expect(blocked.body.code).toBe('RATE_LIMITED');
      expect(blocked.headers['retry-after']).toBeDefined();
      expect(blocked.headers[ATTRIBUTION_HEADER.toLowerCase()]).toBe(
        DATA_ATTRIBUTION,
      );
      expect(mockUpstream.requests).toHaveLength(0);

      // Distinct proxied client IP is unaffected
      await request(throttledApp.getHttpServer())
        .get('/v1/companies?limit=1')
        .set('X-Forwarded-For', '203.0.113.11')
        .set('Authorization', 'Bearer fake-key-4')
        .expect(401);
    } finally {
      await throttledApp?.close();
    }
  });

  it('returns 503 INDEX_WARMING_UP when launch backfill hits page cap and 200 on subsequent retry', async () => {
    const prevCap = process.env.LAUNCH_BACKFILL_MAX_PAGES_PER_REQUEST;
    let cappedApp: INestApplication<App> | undefined;

    try {
      process.env.LAUNCH_BACKFILL_MAX_PAGES_PER_REQUEST = '2';

      const moduleRef = await Test.createTestingModule({
        imports: [AppModule],
      }).compile();
      cappedApp = moduleRef.createNestApplication();
      configureApp(cappedApp);
      await cappedApp.init();
    } finally {
      if (prevCap === undefined) {
        delete process.env.LAUNCH_BACKFILL_MAX_PAGES_PER_REQUEST;
      } else {
        process.env.LAUNCH_BACKFILL_MAX_PAGES_PER_REQUEST = prevCap;
      }
    }

    mockUpstream.setEndpointOverride('launches', (query, _req, res) => {
      if (!query.after_date) {
        return false;
      }
      const page = Number(query.page ?? 1);
      const launch =
        page === 3
          ? {
              id: 6137,
              cospar_id: '1958-001',
              sort_date: '-375999124',
              name: 'Explorer I',
              slug: 'explorer-i',
              provider: { id: 165, name: 'U.S. Army', slug: 'us-army' },
              vehicle: {
                id: 186,
                name: 'Jupiter-C',
                company_id: 165,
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
              tags: [],
              media: [],
              result: 1,
              suborbital: false,
            }
          : {
              id: 7000 + page,
              cospar_id: null,
              sort_date: '1700000000',
              name: `Filler ${page}`,
              slug: `filler-${page}`,
              provider: { id: 1, name: 'SpaceX', slug: 'spacex' },
              vehicle: {
                id: 1,
                name: 'Falcon 9',
                company_id: 1,
                slug: 'falcon-9',
              },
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
              tags: [],
              media: [],
              result: -1,
              suborbital: false,
            };

      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          valid_auth: true,
          count: 1,
          limit: 25,
          total: 3,
          last_page: 3,
          result: [launch],
        }),
      );
      return true;
    });

    try {
      const warmingRes = await request(cappedApp.getHttpServer())
        .get('/v1/launches/6137')
        .set('Authorization', `Bearer ${VALID_TEST_API_KEY}`)
        .expect(503);
      expect(warmingRes.body.code).toBe('INDEX_WARMING_UP');
      expect(warmingRes.headers['retry-after']).toBeDefined();

      const resolvedRes = await request(cappedApp.getHttpServer())
        .get('/v1/launches/6137')
        .set('Authorization', `Bearer ${VALID_TEST_API_KEY}`)
        .expect(200);
      expect(resolvedRes.body.data.id).toBe(6137);
      expect(resolvedRes.body.data.slug).toBe('explorer-i');
    } finally {
      await cappedApp?.close();
    }
  });

  it('preserves Terminus 503 payload on unhealthy /health without leaking raw SQLite errors and disables /docs-json in production', async () => {
    const repo = app.get(IndexRepository);
    const pingSpy = vi
      .spyOn(repo, 'ping')
      .mockRejectedValueOnce(
        new Error('SQLITE_CANTOPEN: /private/var/db/secret.sqlite'),
      );

    try {
      const unhealthy = await request(app.getHttpServer())
        .get('/health')
        .expect(503);
      expect(unhealthy.body.status).toBe('error');
      expect(unhealthy.body.details?.database).toEqual({
        status: 'down',
        message: 'Index database unavailable',
      });
      expect(JSON.stringify(unhealthy.body)).not.toContain('SQLITE_CANTOPEN');
      expect(JSON.stringify(unhealthy.body)).not.toContain('secret.sqlite');
    } finally {
      pingSpy.mockRestore();
    }

    const prevNodeEnv = process.env.NODE_ENV;
    let prodApp: INestApplication<App> | undefined;
    try {
      process.env.NODE_ENV = 'production';
      const moduleRef = await Test.createTestingModule({
        imports: [AppModule],
      }).compile();
      prodApp = moduleRef.createNestApplication();
      configureApp(prodApp);
      await prodApp.init();
    } finally {
      if (prevNodeEnv === undefined) {
        delete process.env.NODE_ENV;
      } else {
        process.env.NODE_ENV = prevNodeEnv;
      }
    }

    try {
      await request(prodApp.getHttpServer()).get('/docs-json').expect(404);
    } finally {
      await prodApp?.close();
    }
  });

  it('returns friendly 502 UPSTREAM_INVALID_RESPONSE when upstream unexpectedly returns HTML', async () => {
    mockUpstream.setEndpointOverride('vehicles', (_query, _req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=UTF-8' });
      res.end('<html><body>Unexpected Maintenance Page</body></html>');
      return true;
    });

    const html200Res = await request(app.getHttpServer())
      .get('/v1/vehicles/falcon-9')
      .set('Authorization', `Bearer ${VALID_TEST_API_KEY}`)
      .expect(502);

    expect(html200Res.body.code).toBe('UPSTREAM_INVALID_RESPONSE');
    expect(html200Res.body.message).toContain('HTML');
    expect(html200Res.body.message).not.toContain('<html');

    mockUpstream.setEndpointOverride('vehicles', (_query, _req, res) => {
      res.writeHead(502, { 'Content-Type': 'text/html; charset=UTF-8' });
      res.end('<html><head><title>502 Bad Gateway</title></head></html>');
      return true;
    });

    const html502Res = await request(app.getHttpServer())
      .get('/v1/vehicles/falcon-9')
      .set('Authorization', `Bearer ${VALID_TEST_API_KEY}`)
      .expect(502);

    expect(html502Res.body.code).toBe('UPSTREAM_INVALID_RESPONSE');
    expect(html502Res.body.message).toContain('HTML');
    expect(html502Res.body.message).toContain('502');
    expect(html502Res.body.message).not.toContain('<html');
  });
});
