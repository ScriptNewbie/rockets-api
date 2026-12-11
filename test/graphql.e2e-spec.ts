import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import { ATTRIBUTION_HEADER, DATA_ATTRIBUTION } from '../src/common/attribution.js';
import {
  MOCK_LAUNCHES,
  MockRocketLaunchServer,
  VALID_TEST_API_KEY,
} from './helpers/mock-upstream.js';

describe('GraphQL API (e2e)', () => {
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

  it('allows schema introspection without an API key and blocks data queries without auth', async () => {
    const introspectionRes = await request(app.getHttpServer())
      .post('/graphql')
      .send({ query: '{ __schema { queryType { name } } }' })
      .expect(200);

    expect(introspectionRes.body.errors).toBeUndefined();
    expect(introspectionRes.body.data.__schema.queryType.name).toBe('Query');

    const unauthRes = await request(app.getHttpServer())
      .post('/graphql')
      .send({ query: '{ launches { items { id } } }' })
      .expect(200);

    expect(unauthRes.body.errors[0].extensions.code).toBe('UNAUTHENTICATED');

    const badKeyRes = await request(app.getHttpServer())
      .post('/graphql')
      .set('Authorization', 'Bearer wrong-key')
      .send({ query: '{ companies { items { id } } }' })
      .expect(200);

    expect(badKeyRes.body.errors[0].extensions.code).toBe('UNAUTHENTICATED');
  });

  it('serves summary fields in a single upstream call and deduplicates nested hydration via DataLoader', async () => {
    const summaryRes = await request(app.getHttpServer())
      .post('/graphql')
      .set('Authorization', `Bearer ${VALID_TEST_API_KEY}`)
      .send({
        query: `
          query {
            launches(filter: { scope: UPCOMING, limit: 10 }) {
              attribution
              items {
                id
                name
                provider { id name slug }
                vehicle { id name slug }
                pad { id name location { id name slug } }
              }
            }
          }
        `,
      })
      .expect(200);

    expect(summaryRes.body.errors).toBeUndefined();
    expect(summaryRes.body.data.launches.attribution).toBe(DATA_ATTRIBUTION);
    expect(summaryRes.body.data.launches.items).toHaveLength(3);
    // Summary fields must NOT trigger extra upstream calls
    expect(mockUpstream.requests).toHaveLength(1);

    mockUpstream.resetRequests();

    const hydratedRes = await request(app.getHttpServer())
      .post('/graphql')
      .set('X-API-Key', VALID_TEST_API_KEY)
      .send({
        query: `
          query {
            launches(filter: { scope: UPCOMING, limit: 10 }) {
              items {
                id
                provider { id name active country { code name } }
                pad {
                  id
                  location {
                    id
                    coordinates { latitude longitude }
                    utcOffset
                    pads { id name }
                  }
                }
              }
            }
          }
        `,
      })
      .expect(200);

    expect(hydratedRes.body.errors).toBeUndefined();
    const companyCalls = mockUpstream.requests.filter(
      (r) => r.endpoint === 'companies',
    );
    const locationCalls = mockUpstream.requests.filter(
      (r) => r.endpoint === 'locations',
    );
    // SpaceX appears twice + Rocket Lab once => 2 deduplicated company calls instead of 3!
    expect(companyCalls).toHaveLength(2);
    // Vandenberg appears twice + Mahia once => 2 deduplicated location calls instead of 3!
    expect(locationCalls).toHaveLength(2);
  });

  it('supports single-entity lookups by slug/id/cosparId, nested resolvers, and mission->launch', async () => {
    const res = await request(app.getHttpServer())
      .post('/graphql')
      .set('Authorization', `Bearer ${VALID_TEST_API_KEY}`)
      .send({
        query: `
          query {
            byCospar: launch(cosparId: "1958-001") {
              id
              name
              result
            }
            vehicle(slug: "falcon-9") {
              id
              name
              slug
              company { id name slug active }
              launches(filter: { scope: UPCOMING }) {
                items { id name }
              }
            }
            location(slug: "vandenberg-sfb") {
              id
              coordinates { latitude longitude }
              utcOffset
              pads { id name }
            }
            mission(id: 10075) {
              id
              name
              launch { id name slug }
              company { id name }
            }
            tag(slug: "air-launch") {
              id
              text
              slug
              launches(filter: { scope: ALL }) {
                items { id name }
              }
            }
          }
        `,
      })
      .expect(200);

    expect(res.body.errors).toBeUndefined();
    expect(res.body.data.byCospar).toEqual({
      id: 6137,
      name: 'Explorer I',
      result: 'SUCCESS',
    });
    expect(res.body.data.vehicle).toMatchObject({
      id: 1,
      name: 'Falcon 9',
      slug: 'falcon-9',
      company: { id: 1, name: 'SpaceX', slug: 'spacex', active: true },
    });
    expect(res.body.data.vehicle.launches.items).toHaveLength(2);
    expect(res.body.data.location).toMatchObject({
      id: 60,
      coordinates: { latitude: 34.632706, longitude: -120.613393 },
      utcOffset: -8,
    });
    expect(res.body.data.mission).toEqual({
      id: 10075,
      name: 'NROL-53',
      launch: { id: 6338, name: 'NROL-53', slug: 'nrol-53' },
      company: { id: 79, name: 'TBD' },
    });
    expect(res.body.data.tag.launches.items).toEqual([
      { id: 6339, name: 'USSF-321' },
    ]);
  });

  it('returns BAD_USER_INPUT for invalid GraphQL inputs', async () => {
    const limitRes = await request(app.getHttpServer())
      .post('/graphql')
      .set('Authorization', `Bearer ${VALID_TEST_API_KEY}`)
      .send({ query: '{ launches(filter: { limit: 50 }) { items { id } } }' })
      .expect(200);

    expect(limitRes.body.errors[0].extensions.code).toBe('BAD_USER_INPUT');

    const conflictRes = await request(app.getHttpServer())
      .post('/graphql')
      .set('Authorization', `Bearer ${VALID_TEST_API_KEY}`)
      .send({
        query: '{ launch(id: 1, slug: "nrol-53") { id } }',
      })
      .expect(200);

    expect(conflictRes.body.errors[0].extensions.code).toBe('BAD_USER_INPUT');
  });

  it('sets X-Data-Attribution on single-item queries and returns null for unknown entities', async () => {
    const singleLaunchRes = await request(app.getHttpServer())
      .post('/graphql')
      .set('Authorization', `Bearer ${VALID_TEST_API_KEY}`)
      .send({
        query: '{ launch(slug: "nrol-53") { id name } }',
      })
      .expect(200);

    expect(singleLaunchRes.body.errors).toBeUndefined();
    expect(singleLaunchRes.body.data.launch).toEqual({
      id: 6338,
      name: 'NROL-53',
    });
    expect(singleLaunchRes.headers[ATTRIBUTION_HEADER.toLowerCase()]).toBe(
      DATA_ATTRIBUTION,
    );

    const missingRes = await request(app.getHttpServer())
      .post('/graphql')
      .set('Authorization', `Bearer ${VALID_TEST_API_KEY}`)
      .send({
        query: `
          query {
            launch(slug: "nonexistent-launch-slug") { id }
            company(id: 99999999) { id }
            vehicle(slug: "nonexistent-vehicle-slug") { id }
            location(slug: "nonexistent-location-slug") { id }
            pad(slug: "nonexistent-pad-slug") { id }
            mission(id: 99999999) { id }
            tag(slug: "nonexistent-tag-slug") { id }
          }
        `,
      })
      .expect(200);

    expect(missingRes.body.errors).toBeUndefined();
    expect(missingRes.body.data).toEqual({
      launch: null,
      company: null,
      vehicle: null,
      location: null,
      pad: null,
      mission: null,
      tag: null,
    });
  });

  it('creates fresh DataLoaders per request rather than sharing across requests', async () => {
    const query = `
      query {
        launches(filter: { scope: UPCOMING, limit: 1 }) {
          items {
            id
            provider { id active }
          }
        }
      }
    `;

    mockUpstream.resetRequests();
    await request(app.getHttpServer())
      .post('/graphql')
      .set('Authorization', `Bearer ${VALID_TEST_API_KEY}`)
      .send({ query })
      .expect(200);
    expect(
      mockUpstream.requests.filter((r) => r.endpoint === 'companies'),
    ).toHaveLength(1);

    mockUpstream.resetRequests();
    await request(app.getHttpServer())
      .post('/graphql')
      .set('Authorization', `Bearer ${VALID_TEST_API_KEY}`)
      .send({ query })
      .expect(200);
    expect(
      mockUpstream.requests.filter((r) => r.endpoint === 'companies'),
    ).toHaveLength(1);
  });

  it('rejects queries exceeding depth, alias, or complexity limits while allowing deep introspection', async () => {
    const deepIntrospection = await request(app.getHttpServer())
      .post('/graphql')
      .send({
        query: `
          query {
            __schema {
              types {
                fields {
                  type {
                    ofType {
                      ofType {
                        ofType {
                          name
                        }
                      }
                    }
                  }
                }
              }
            }
          }
        `,
      })
      .expect(200);
    expect(deepIntrospection.body.errors).toBeUndefined();

    const tooDeep = await request(app.getHttpServer())
      .post('/graphql')
      .set('Authorization', `Bearer ${VALID_TEST_API_KEY}`)
      .send({
        query: `
          query {
            launches(filter: { limit: 1 }) {
              items {
                provider {
                  launches(filter: { limit: 1 }) {
                    items {
                      pad {
                        name
                      }
                    }
                  }
                }
              }
            }
          }
        `,
      })
      .expect(400);
    expect(tooDeep.body.errors[0].extensions.code).toBe(
      'GRAPHQL_VALIDATION_FAILED',
    );
    expect(tooDeep.body.errors[0].message).toMatch(/depth/i);
    expect(tooDeep.headers[ATTRIBUTION_HEADER.toLowerCase()]).toBe(
      DATA_ATTRIBUTION,
    );

    const aliasFields = Array.from(
      { length: 16 },
      (_, idx) => `c${idx}: company(slug: "spacex") { id }`,
    ).join('\n');
    const tooManyAliases = await request(app.getHttpServer())
      .post('/graphql')
      .set('Authorization', `Bearer ${VALID_TEST_API_KEY}`)
      .send({ query: `query { ${aliasFields} }` })
      .expect(400);
    expect(tooManyAliases.body.errors[0].extensions.code).toBe(
      'GRAPHQL_VALIDATION_FAILED',
    );
    expect(tooManyAliases.body.errors[0].message).toMatch(/aliases/i);

    const complexAliases = Array.from(
      { length: 4 },
      (_, idx) => `
        l${idx}: launches(filter: { limit: 25 }) {
          items {
            id
            name
            slug
            provider {
              id
              name
              active
              country { code name }
            }
            pad {
              id
              name
              location {
                id
                coordinates { latitude longitude }
              }
            }
          }
        }
      `,
    ).join('\n');
    const tooComplex = await request(app.getHttpServer())
      .post('/graphql')
      .set('Authorization', `Bearer ${VALID_TEST_API_KEY}`)
      .send({ query: `query { ${complexAliases} }` })
      .expect(400);
    expect(tooComplex.body.errors[0].extensions.code).toBe(
      'GRAPHQL_VALIDATION_FAILED',
    );
    expect(tooComplex.body.errors[0].message).toMatch(/complexity/i);

    const omittedLimitAmplification = await request(app.getHttpServer())
      .post('/graphql')
      .set('Authorization', `Bearer ${VALID_TEST_API_KEY}`)
      .send({
        query: `
          query {
            a: launches { items { provider { launches { items { id } } } } }
            b: launches { items { provider { launches { items { id } } } } }
          }
        `,
      })
      .expect(400);
    expect(omittedLimitAmplification.body.errors[0].extensions.code).toBe(
      'GRAPHQL_VALIDATION_FAILED',
    );
    expect(omittedLimitAmplification.body.errors[0].message).toMatch(
      /complexity/i,
    );

    const parameterizedQuery = `
      query ($filter: LaunchesFilterInput) {
        a: launches(filter: $filter) { items { provider { launches(filter: $filter) { items { id } } } } }
        b: launches(filter: $filter) { items { provider { launches(filter: $filter) { items { id } } } } }
      }
    `;
    const smallVarRes = await request(app.getHttpServer())
      .post('/graphql')
      .set('Authorization', `Bearer ${VALID_TEST_API_KEY}`)
      .send({
        query: parameterizedQuery,
        variables: { filter: { limit: 2 } },
      })
      .expect(200);
    expect(smallVarRes.body.errors).toBeUndefined();

    const largeVarRes = await request(app.getHttpServer())
      .post('/graphql')
      .set('Authorization', `Bearer ${VALID_TEST_API_KEY}`)
      .send({
        query: parameterizedQuery,
        variables: { filter: { limit: 25 } },
      })
      .expect(400);
    expect(largeVarRes.body.errors[0].extensions.code).toBe(
      'GRAPHQL_VALIDATION_FAILED',
    );

    const omittedVarRes = await request(app.getHttpServer())
      .post('/graphql')
      .set('Authorization', `Bearer ${VALID_TEST_API_KEY}`)
      .send({
        query: parameterizedQuery,
      })
      .expect(400);
    expect(omittedVarRes.body.errors[0].extensions.code).toBe(
      'GRAPHQL_VALIDATION_FAILED',
    );
  });

  it('throttles GraphQL requests pre-validation (including introspection & ResolveField queries) with 429', async () => {
    const prevLimit = process.env.THROTTLE_LIMIT;
    const prevIpLimit = process.env.THROTTLE_IP_LIMIT;
    const prevTtl = process.env.THROTTLE_TTL_MS;
    let throttledApp: INestApplication<App> | undefined;

    try {
      process.env.THROTTLE_LIMIT = '2';
      process.env.THROTTLE_IP_LIMIT = '10';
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
    }

    const heavyResolveQuery = `
      query {
        launches(filter: { scope: UPCOMING, limit: 2 }) {
          items {
            id
            provider { id active country { code name } }
            pad { id location { id coordinates { latitude } pads { id } } }
          }
        }
      }
    `;

    try {
      for (let i = 0; i < 2; i += 1) {
        const res = await request(throttledApp.getHttpServer())
          .post('/graphql')
          .set('Authorization', `Bearer ${VALID_TEST_API_KEY}`)
          .send({ query: heavyResolveQuery })
          .expect(200);
        expect(res.body.errors).toBeUndefined();
      }

      const blocked = await request(throttledApp.getHttpServer())
        .post('/graphql')
        .set('Authorization', `Bearer ${VALID_TEST_API_KEY}`)
        .send({ query: heavyResolveQuery })
        .expect(429);

      expect(blocked.headers['retry-after']).toBeDefined();
      expect(blocked.headers[ATTRIBUTION_HEADER.toLowerCase()]).toBe(
        DATA_ATTRIBUTION,
      );
      expect(blocked.body.errors[0].extensions.code).toBe('RATE_LIMITED');
      expect(blocked.body.errors[0].extensions.httpStatus).toBe(429);

      // Unauthenticated introspection and invalid GraphQL queries also count toward IP rate limits
      await request(throttledApp.getHttpServer())
        .post('/graphql')
        .send({ query: '{ __schema { queryType { name } } }' })
        .expect(200);

      await request(throttledApp.getHttpServer())
        .post('/graphql')
        .send({ query: '{ nonExistentGraphQLField }' })
        .expect(400);

      const blockedIntrospection = await request(throttledApp.getHttpServer())
        .post('/graphql')
        .send({ query: '{ __schema { queryType { name } } }' })
        .expect(429);
      expect(blockedIntrospection.body.errors[0].extensions.code).toBe(
        'RATE_LIMITED',
      );
    } finally {
      await throttledApp?.close();
    }
  });

  it(
    'surfaces TIMEOUT and CIRCUIT_OPEN in GraphQL with isolated per-endpoint breakers and disables introspection in production',
    async () => {
      const prevTimeout = process.env.UPSTREAM_TIMEOUT_MS;
      const prevNodeEnv = process.env.NODE_ENV;
      let resilientApp: INestApplication<App> | undefined;

      try {
        process.env.UPSTREAM_TIMEOUT_MS = '150';
        process.env.NODE_ENV = 'production';

        const moduleRef = await Test.createTestingModule({
          imports: [AppModule],
        }).compile();
        resilientApp = moduleRef.createNestApplication();
        configureApp(resilientApp);
        await resilientApp.init();
      } finally {
        if (prevTimeout === undefined) {
          delete process.env.UPSTREAM_TIMEOUT_MS;
        } else {
          process.env.UPSTREAM_TIMEOUT_MS = prevTimeout;
        }
        if (prevNodeEnv === undefined) {
          delete process.env.NODE_ENV;
        } else {
          process.env.NODE_ENV = prevNodeEnv;
        }
      }

      try {
        // Production defaults disable introspection
        const introspectionBlocked = await request(resilientApp.getHttpServer())
          .post('/graphql')
          .send({ query: '{ __schema { queryType { name } } }' })
          .expect(400);
        expect(introspectionBlocked.body.errors[0].extensions.code).toBe(
          'GRAPHQL_VALIDATION_FAILED',
        );

        // Slow /vehicles endpoint triggers ResilienceTimeoutError -> TIMEOUT (504)
        mockUpstream.setEndpointOverride('vehicles', async (_query, _req, res) => {
          await new Promise((resolve) => setTimeout(resolve, 350));
          if (!res.writableEnded) {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ valid_auth: true, result: [] }));
          }
          return true;
        });

        const timeoutRes = await request(resilientApp.getHttpServer())
          .post('/graphql')
          .set('Authorization', `Bearer ${VALID_TEST_API_KEY}`)
          .send({ query: '{ vehicles(filter: { limit: 1 }) { items { id } } }' })
          .expect(200);
        expect(timeoutRes.body.errors[0].message).toBe(
          'The operation timed out',
        );
        expect(timeoutRes.body.errors[0].extensions).toMatchObject({
          code: 'TIMEOUT',
          httpStatus: 504,
        });

        // Repeated 503s on /launches open only the launches circuit breaker
        mockUpstream.setEndpointOverride('launches', (_query, _req, res) => {
          res.writeHead(503, { 'Content-Type': 'text/plain' });
          res.end('Upstream Unavailable');
          return true;
        });

        for (let i = 0; i < 5; i += 1) {
          const failureRes = await request(resilientApp.getHttpServer())
            .post('/graphql')
            .set('Authorization', `Bearer ${VALID_TEST_API_KEY}`)
            .send({
              query: '{ launches(filter: { limit: 1 }) { items { id } } }',
            })
            .expect(200);
          expect(failureRes.body.errors[0].extensions.code).toBe(
            'UPSTREAM_ERROR',
          );
        }

        const openRes = await request(resilientApp.getHttpServer())
          .post('/graphql')
          .set('Authorization', `Bearer ${VALID_TEST_API_KEY}`)
          .send({
            query: '{ launches(filter: { limit: 1 }) { items { id } } }',
          })
          .expect(200);
        expect(openRes.body.errors[0].message).toBe(
          'Service temporarily unavailable',
        );
        expect(openRes.body.errors[0].extensions.code).toBe('CIRCUIT_OPEN');
        expect(openRes.body.errors[0].extensions.httpStatus).toBe(503);
        expect(typeof openRes.body.errors[0].extensions.retryAfter).toBe(
          'number',
        );

        // /companies breaker remains closed and serves healthy responses
        const companiesRes = await request(resilientApp.getHttpServer())
          .post('/graphql')
          .set('Authorization', `Bearer ${VALID_TEST_API_KEY}`)
          .send({
            query: '{ companies(filter: { limit: 1 }) { items { id name } } }',
          })
          .expect(200);
        expect(companiesRes.body.errors).toBeUndefined();
        expect(companiesRes.body.data.companies.items).toHaveLength(1);
      } finally {
        await resilientApp?.close();
      }
    },
    15_000,
  );

  it('returns friendly GraphQL JSON errors on unexpected upstream HTML and pre-Apollo malformed JSON', async () => {
    for (const status of [200, 502, 403]) {
      mockUpstream.setEndpointOverride('vehicles', (_query, _req, res) => {
        res.writeHead(status, { 'Content-Type': 'text/html; charset=UTF-8' });
        res.end(
          `<html><head><title>Error ${status}</title></head><body>Oops</body></html>`,
        );
        return true;
      });

      const res = await request(app.getHttpServer())
        .post('/graphql')
        .set('Authorization', `Bearer ${VALID_TEST_API_KEY}`)
        .send({ query: '{ vehicle(slug: "falcon-9") { slug } }' })
        .expect(200);

      expect(res.body.errors[0].extensions).toEqual({
        code: 'UPSTREAM_INVALID_RESPONSE',
        httpStatus: 502,
      });
      expect(res.body.errors[0].message).toContain('HTML');
      expect(res.body.errors[0].message).not.toContain('<html');
    }

    const malformedJsonRes = await request(app.getHttpServer())
      .post('/graphql')
      .set('Authorization', `Bearer ${VALID_TEST_API_KEY}`)
      .set('Content-Type', 'application/json')
      .send('{invalid')
      .expect(400);

    expect(malformedJsonRes.headers['content-type']).toMatch(/application\/json/);
    expect(malformedJsonRes.headers[ATTRIBUTION_HEADER.toLowerCase()]).toBe(
      DATA_ATTRIBUTION,
    );
    expect(malformedJsonRes.body.errors[0].extensions).toEqual({
      code: 'BAD_REQUEST',
      httpStatus: 400,
    });
    expect(typeof malformedJsonRes.body.errors[0].message).toBe('string');

    // Express routes case-insensitively, so /GraphQL must get the GraphQL error shape too.
    const upperCaseRes = await request(app.getHttpServer())
      .post('/GraphQL')
      .set('Authorization', `Bearer ${VALID_TEST_API_KEY}`)
      .set('Content-Type', 'application/json')
      .send('{invalid')
      .expect(400);
    expect(upperCaseRes.body.errors[0].extensions.code).toBe('BAD_REQUEST');
  });

  function overrideLaunchList(
    build: (query: Record<string, string>) => unknown[],
  ): void {
    mockUpstream.setEndpointOverride('launches', (query, _req, res) => {
      const result = build(query);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          valid_auth: true,
          count: result.length,
          limit: 25,
          total: result.length,
          last_page: 1,
          result,
        }),
      );
      return true;
    });
  }

  const baseLaunch = MOCK_LAUNCHES[MOCK_LAUNCHES.length - 1];

  it('caps real upstream calls per request for embedded lists the complexity rule cannot see', async () => {
    overrideLaunchList(() => [
      {
        ...baseLaunch,
        missions: Array.from({ length: 80 }, (_, i) => ({
          id: 50_000 + i,
          name: `Payload ${i}`,
          description: null,
        })),
      },
    ]);

    const res = await request(app.getHttpServer())
      .post('/graphql')
      .set('Authorization', `Bearer ${VALID_TEST_API_KEY}`)
      .send({
        query: '{ launches(filter: { limit: 20 }) { items { missions { id company { id } } } } }',
      })
      .expect(200);

    // Budget is 60 real calls: 1 for the launches list + 59 mission hydrations.
    expect(mockUpstream.requests).toHaveLength(60);
    expect(res.body.data.launches.items[0].missions).toHaveLength(80);
    expect(res.body.errors).toHaveLength(21);
    expect(res.body.errors[0].extensions).toEqual({
      code: 'UPSTREAM_CALL_LIMIT_EXCEEDED',
      httpStatus: 400,
    });
  });

  it('counts nested collection fields (Tag.launches) against the upstream call budget', async () => {
    overrideLaunchList((query) =>
      query.tag_id
        ? []
        : Array.from({ length: 25 }, (_, i) => ({
            ...baseLaunch,
            id: 70_000 + i,
            slug: `launch-${i}`,
            tags: [0, 1, 2, 3, 4, 5, 6, 7].map((t) => ({ id: 1_000 + i * 8 + t, text: `T${i}-${t}` })),
          })),
    );

    const res = await request(app.getHttpServer())
      .post('/graphql')
      .set('Authorization', `Bearer ${VALID_TEST_API_KEY}`)
      .send({
        query: '{ launches(filter: { limit: 9 }) { items { tags { launches(filter: { limit: 1 }) { items { id } } } } } }',
      })
      .expect(200);

    // 9 launches x 8 tags = 72 distinct Tag.launches lists would need 73 calls; the budget stops at 60.
    expect(mockUpstream.requests).toHaveLength(60);
    expect(
      res.body.errors.every(
        (e: { extensions: { code: string } }) =>
          e.extensions.code === 'UPSTREAM_CALL_LIMIT_EXCEEDED',
      ),
    ).toBe(true);
  });

  it('makes identical upstream calls once per request', async () => {
    overrideLaunchList((query) =>
      query.provider_id
        ? []
        : Array.from({ length: 25 }, (_, i) => ({
            ...baseLaunch,
            id: 80_000 + i,
            slug: `same-provider-${i}`,
          })),
    );

    const res = await request(app.getHttpServer())
      .post('/graphql')
      .set('Authorization', `Bearer ${VALID_TEST_API_KEY}`)
      .send({
        query: '{ launches(filter: { limit: 25 }) { items { provider { launches(filter: { limit: 1 }) { items { id } } } } } }',
      })
      .expect(200);

    expect(res.body.errors).toBeUndefined();
    // 1 root list + 1 shared provider_id list instead of 25 identical calls.
    expect(mockUpstream.requests).toHaveLength(2);
  });
});
