import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import { ATTRIBUTION_HEADER, DATA_ATTRIBUTION } from '../src/common/attribution.js';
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

  it('enforces API key passthrough and normalizes upstream 401 and 404-HTML auth failures', async () => {
    await request(app.getHttpServer()).get('/v1/launches').expect(401);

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

      // Another caller key is isolated and unaffected
      await request(throttledApp.getHttpServer())
        .get('/v1/companies?limit=1')
        .set('Authorization', 'Bearer separate-caller-key')
        .expect(401);

      // /health is annotated with @SkipThrottle()
      await request(throttledApp.getHttpServer()).get('/health').expect(200);
    } finally {
      await throttledApp?.close();
    }
  });
});
