import {
  BadGatewayException,
  BadRequestException,
  HttpException,
  HttpStatus,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import {
  CircuitOpenError,
  ResilienceModule,
  ResilienceTimeoutError,
  type ResilienceService,
} from '@nestjs/resilience';
import { vi } from 'vitest';
import { APP_CONFIG_KEY, loadAppConfig } from '../config/app.config.js';
import {
  buildUpstreamResiliencePresets,
  RocketLaunchClient,
} from './rocket-launch.client.js';
import { runWithUpstreamCallBudget } from './upstream-call-budget.js';

describe('RocketLaunchClient', () => {
  const originalFetch = globalThis.fetch;

  function createClient(): RocketLaunchClient {
    const configService = {
      getOrThrow: vi.fn().mockImplementation((key: string) => {
        if (key === APP_CONFIG_KEY) {
          return { upstreamBaseUrl: 'https://fdo.rocketlaunch.live/json' };
        }
        throw new Error(`Unexpected config key ${key}`);
      }),
    } as unknown as ConfigService;

    const resilienceService = {
      preset: vi.fn().mockReturnValue({
        execute: async <T>(
          fn: (ctx: { signal: AbortSignal; attempt: number }) => Promise<T>,
        ) => fn({ signal: new AbortController().signal, attempt: 1 }),
      }),
    } as unknown as ResilienceService;

    return new RocketLaunchClient(configService, resilienceService);
  }

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('passes Bearer token without Accept header and tolerates text/html content-type', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          valid_auth: true,
          count: 1,
          limit: 25,
          total: 1,
          last_page: 1,
          result: [{ id: 1, name: 'SpaceX', slug: 'spacex' }],
        }),
        {
          status: 200,
          headers: { 'content-type': 'text/html; charset=UTF-8' },
        },
      ),
    );
    globalThis.fetch = fetchMock as typeof fetch;

    const client = createClient();
    const res = await client.fetchEntity<{ id: number }>(
      'companies',
      { slug: 'spacex', limit: undefined },
      'caller-api-key',
    );

    expect(res.result).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://fdo.rocketlaunch.live/json/companies?slug=spacex');
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer caller-api-key');
    expect(headers.Accept).toBeUndefined();
  });

  it('charges every distinct upstream call against the request budget and dedupes identical ones', async () => {
    const fetchMock = vi.fn().mockImplementation(
      async () =>
        new Response(
          JSON.stringify({
            valid_auth: true,
            count: 0,
            limit: 25,
            total: 0,
            last_page: 1,
            result: [],
          }),
          { status: 200 },
        ),
    );
    globalThis.fetch = fetchMock as typeof fetch;
    const client = createClient();

    await runWithUpstreamCallBudget(2, async () => {
      await client.fetchEntity('launches', { page: 1 }, 'k');
      await client.fetchEntity('launches', { page: 1 }, 'k');
      await client.fetchEntity('launches', { page: 2 }, 'k');
      await expect(
        client.fetchEntity('launches', { page: 3 }, 'k'),
      ).rejects.toMatchObject({
        response: { code: 'UPSTREAM_CALL_LIMIT_EXCEEDED' },
      });
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);

    // Outside a GraphQL request (REST), no budget applies.
    await client.fetchEntity('launches', { page: 3 }, 'k');
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('parses real flat /launches payloads cleanly', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          valid_auth: true,
          count: 1,
          limit: 1,
          total: 113,
          last_page: 113,
          result: [
            {
              id: 6338,
              cospar_id: null,
              sort_date: '1796997600',
              name: 'NROL-53',
              provider: { id: 1, name: 'SpaceX', slug: 'spacex' },
              vehicle: { id: 1, name: 'Falcon 9', company_id: 1, slug: 'falcon-9' },
              slug: 'nrol-53',
            },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    ) as typeof fetch;

    const client = createClient();
    const res = await client.fetchEntity<{ id: number; slug: string }>(
      'launches',
      { limit: 1 },
      'caller-api-key',
    );
    expect(res.total).toBe(113);
    expect(res.result[0].slug).toBe('nrol-53');
  });

  it('unwraps nested { response: ... } envelopes defensively when returned by /launches', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          response: {
            valid_auth: true,
            count: 1,
            limit: 1,
            total: 113,
            last_page: 113,
            result: [{ id: 6338, name: 'NROL-53', slug: 'nrol-53' }],
          },
        }),
        {
          status: 200,
          headers: { 'content-type': 'application/json' },
        },
      ),
    ) as typeof fetch;

    const client = createClient();
    const res = await client.fetchEntity<{ id: number; slug: string }>(
      'launches',
      { limit: 1 },
      'caller-api-key',
    );
    expect(res.total).toBe(113);
    expect(res.result[0]).toEqual({ id: 6338, name: 'NROL-53', slug: 'nrol-53' });

    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          response: {
            errors: ['Invalid parameter: bogus'],
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    ) as typeof fetch;

    await expect(
      client.fetchEntity('launches', { bogus: 1 }, 'caller-api-key'),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('maps HTTP 401 to UnauthorizedException', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response('Unauthorized', { status: 401 }),
    ) as typeof fetch;

    const client = createClient();
    await expect(
      client.fetchEntity('launches', {}, 'bad-key'),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('maps HTTP 404 HTML response (non-launch invalid key quirk) to UnauthorizedException', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response('<!DOCTYPE html><html><body>Not found</body></html>', {
        status: 404,
        headers: { 'content-type': 'text/html' },
      }),
    ) as typeof fetch;

    const client = createClient();
    await expect(
      client.fetchEntity('companies', {}, 'bad-key'),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('maps HTTP 200 valid_auth: false and API key errors to UnauthorizedException', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({ errors: ['Valid API key is required.'] }),
        { status: 200 },
      ),
    ) as typeof fetch;

    const client = createClient();
    await expect(
      client.fetchEntity('vehicles', {}, 'empty-key'),
    ).rejects.toBeInstanceOf(UnauthorizedException);

    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          valid_auth: false,
          count: 5,
          limit: 5,
          total: 5,
          last_page: 1,
          result: [],
        }),
        { status: 200 },
      ),
    ) as typeof fetch;

    await expect(
      client.fetchEntity('launches', {}, 'bad-key'),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('maps Invalid parameter soft error to BadRequestException', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          errors: ['Invalid parameter: slug'],
          valid_auth: true,
          count: 0,
          limit: 25,
          total: 0,
          last_page: 1,
          result: [],
        }),
        { status: 200 },
      ),
    ) as typeof fetch;

    const client = createClient();
    await expect(
      client.fetchEntity('vehicles', { slug: 'falcon-9' }, 'valid-key'),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('maps HTTP 429 and 5xx upstream failures cleanly', async () => {
    const client = createClient();

    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response('Too many requests', { status: 429 }),
    ) as typeof fetch;

    try {
      await client.fetchEntity('launches', {}, 'valid-key');
      expect.unreachable('Expected 429 HttpException');
    } catch (err) {
      expect(err).toBeInstanceOf(HttpException);
      expect((err as HttpException).getStatus()).toBe(
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response('Server error', { status: 502 }),
    ) as typeof fetch;

    await expect(
      client.fetchEntity('launches', {}, 'valid-key'),
    ).rejects.toBeInstanceOf(BadGatewayException);
  });

  it('returns friendly UPSTREAM_INVALID_RESPONSE errors when upstream returns unexpected HTML on 200, 403, 404 (/launches), or 5xx', async () => {
    const client = createClient();

    for (const htmlBody of [
      '<html><body>Maintenance</body></html>',
      '<!DOCTYPE html><html><head><title>Error</title></head><body>Oops</body></html>',
      '<br />\n<b>Fatal error</b>: Allowed memory size exhausted in /app/index.php',
    ]) {
      globalThis.fetch = vi.fn().mockResolvedValue(
        new Response(htmlBody, {
          status: 200,
          headers: { 'content-type': 'text/html; charset=UTF-8' },
        }),
      ) as typeof fetch;

      await expect(
        client.fetchEntity('vehicles', {}, 'valid-key'),
      ).rejects.toMatchObject({
        response: {
          statusCode: 502,
          code: 'UPSTREAM_INVALID_RESPONSE',
          message: expect.stringMatching(/unexpectedly returned an HTML page/i),
        },
      });
    }

    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response('<html><body>Cloudflare Access Denied</body></html>', {
        status: 403,
        headers: { 'content-type': 'text/html' },
      }),
    ) as typeof fetch;

    await expect(
      client.fetchEntity('vehicles', {}, 'valid-key'),
    ).rejects.toMatchObject({
      response: {
        statusCode: 502,
        code: 'UPSTREAM_INVALID_RESPONSE',
        message: expect.stringMatching(/HTML page \(HTTP 403\)/i),
      },
    });

    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response('Forbidden', {
        status: 403,
        headers: { 'content-type': 'text/plain' },
      }),
    ) as typeof fetch;

    await expect(
      client.fetchEntity('vehicles', {}, 'bad-key'),
    ).rejects.toBeInstanceOf(UnauthorizedException);

    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response('<!DOCTYPE html><html><body>404 Not Found</body></html>', {
        status: 404,
        headers: { 'content-type': 'text/html' },
      }),
    ) as typeof fetch;

    await expect(
      client.fetchEntity('launches', {}, 'valid-key'),
    ).rejects.toMatchObject({
      response: {
        statusCode: 502,
        code: 'UPSTREAM_INVALID_RESPONSE',
        message: expect.stringMatching(/HTML page \(HTTP 404\)/i),
      },
    });

    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response('<html><head><title>502 Bad Gateway</title></head></html>', {
        status: 502,
        headers: { 'content-type': 'text/html' },
      }),
    ) as typeof fetch;

    await expect(
      client.fetchEntity('vehicles', {}, 'valid-key'),
    ).rejects.toMatchObject({
      response: {
        statusCode: 502,
        code: 'UPSTREAM_INVALID_RESPONSE',
        message: expect.stringMatching(/unexpected HTML error page \(HTTP 502\)/i),
      },
    });
  });

  it('parses valid JSON preceded by a UTF-8 BOM even with text/html content-type', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(
        `\uFEFF${JSON.stringify({
          valid_auth: true,
          count: 1,
          limit: 25,
          total: 1,
          last_page: 1,
          result: [{ id: 1, name: 'Falcon 9', company: { id: 1, name: 'SpaceX' } }],
        })}`,
        {
          status: 200,
          headers: { 'content-type': 'text/html; charset=UTF-8' },
        },
      ),
    ) as typeof fetch;

    const client = createClient();
    const res = await client.fetchEntity<{ id: number }>(
      'vehicles',
      {},
      'valid-key',
    );
    expect(res.result).toHaveLength(1);
    expect(res.result[0].id).toBe(1);
  });

  describe('resilience policy integration', () => {
    async function createResilientClient() {
      const moduleRef = await Test.createTestingModule({
        imports: [
          ConfigModule.forRoot({
            isGlobal: true,
            ignoreEnvFile: true,
            load: [loadAppConfig],
          }),
          ResilienceModule.forRoot({
            presets: buildUpstreamResiliencePresets({
              timeout: 120,
              retry: {
                attempts: 2,
                backoff: { delay: '5ms', maxDelay: '10ms' },
              },
              circuitBreaker: {
                failureRateThreshold: 50,
                minimumCalls: 4,
                openDuration: '1s',
              },
            }),
          }),
        ],
        providers: [RocketLaunchClient],
      }).compile();

      return {
        client: moduleRef.get(RocketLaunchClient),
        close: () => moduleRef.close(),
      };
    }

    it('retries transient 5xx failures and succeeds on retry', async () => {
      const { client, close } = await createResilientClient();
      try {
        const fetchMock = vi
          .fn()
          .mockResolvedValueOnce(new Response('Bad Gateway', { status: 502 }))
          .mockResolvedValueOnce(
            new Response(
              JSON.stringify({
                valid_auth: true,
                count: 1,
                limit: 1,
                total: 1,
                last_page: 1,
                result: [{ id: 1, slug: 'spacex' }],
              }),
              { status: 200 },
            ),
          );
        globalThis.fetch = fetchMock as typeof fetch;

        const res = await client.fetchEntity<{ id: number }>(
          'companies',
          { limit: 1 },
          'valid-key',
        );
        expect(res.result[0].id).toBe(1);
        expect(fetchMock).toHaveBeenCalledTimes(2);
      } finally {
        await close();
      }
    });

    it('aborts slow upstream calls with ResilienceTimeoutError', async () => {
      const { client, close } = await createResilientClient();
      try {
        globalThis.fetch = vi.fn().mockImplementation(
          (_url: string, init?: RequestInit) =>
            new Promise((_resolve, reject) => {
              init?.signal?.addEventListener(
                'abort',
                () => reject(init.signal?.reason),
                { once: true },
              );
            }),
        ) as typeof fetch;

        await expect(
          client.fetchEntity('launches', {}, 'valid-key'),
        ).rejects.toBeInstanceOf(ResilienceTimeoutError);
      } finally {
        await close();
      }
    });

    it('opens the circuit breaker on repeated 5xx errors without affecting other endpoints', async () => {
      const { client, close } = await createResilientClient();
      try {
        const fetchMock = vi.fn().mockImplementation((url: string) => {
          if (url.includes('/companies')) {
            return Promise.resolve(
              new Response(
                JSON.stringify({
                  valid_auth: true,
                  count: 1,
                  limit: 1,
                  total: 1,
                  last_page: 1,
                  result: [{ id: 1, slug: 'spacex' }],
                }),
                { status: 200 },
              ),
            );
          }
          return Promise.resolve(new Response('Unavailable', { status: 503 }));
        });
        globalThis.fetch = fetchMock as typeof fetch;

        // With attempts: 2, 2 calls produce 4 recorded attempts (meeting minimumCalls: 4).
        await expect(
          client.fetchEntity('launches', {}, 'valid-key'),
        ).rejects.toBeInstanceOf(BadGatewayException);
        await expect(
          client.fetchEntity('launches', {}, 'valid-key'),
        ).rejects.toBeInstanceOf(BadGatewayException);

        const callsBeforeOpen = fetchMock.mock.calls.length;
        await expect(
          client.fetchEntity('launches', {}, 'valid-key'),
        ).rejects.toBeInstanceOf(CircuitOpenError);
        expect(fetchMock).toHaveBeenCalledTimes(callsBeforeOpen);

        // Isolated per-endpoint breaker: /companies still succeeds immediately
        const companies = await client.fetchEntity<{ id: number }>(
          'companies',
          { limit: 1 },
          'valid-key',
        );
        expect(companies.result[0].id).toBe(1);
      } finally {
        await close();
      }
    });

    it('does not retry 429 or let one caller 429 open the shared circuit breaker', async () => {
      const { client, close } = await createResilientClient();
      try {
        const fetchMock = vi.fn().mockImplementation(
          (_url: string, init?: RequestInit) => {
            const auth = (init?.headers as Record<string, string>)?.Authorization;
            if (auth === 'Bearer rate-limited-key') {
              return Promise.resolve(
                new Response('Too Many Requests', { status: 429 }),
              );
            }
            return Promise.resolve(
              new Response(
                JSON.stringify({
                  valid_auth: true,
                  count: 1,
                  limit: 1,
                  total: 1,
                  last_page: 1,
                  result: [{ id: 1, slug: 'spacex' }],
                }),
                { status: 200 },
              ),
            );
          },
        );
        globalThis.fetch = fetchMock as typeof fetch;

        for (let i = 0; i < 6; i++) {
          await expect(
            client.fetchEntity('launches', {}, 'rate-limited-key'),
          ).rejects.toBeInstanceOf(HttpException);
        }
        // No retries on 429 => exactly 6 upstream calls
        expect(fetchMock).toHaveBeenCalledTimes(6);

        // Another caller's valid key still works immediately (breaker stays closed)
        const ok = await client.fetchEntity<{ id: number }>(
          'companies',
          { limit: 1 },
          'healthy-key',
        );
        expect(ok.result[0].id).toBe(1);
      } finally {
        await close();
      }
    });

    it('does not retry or record 200 soft-error responses against the shared breaker', async () => {
      const { client, close } = await createResilientClient();
      try {
        const softErrorMock = vi.fn().mockImplementation(() =>
          Promise.resolve(
            new Response(JSON.stringify({ errors: ['Something odd'] }), {
              status: 200,
            }),
          ),
        );
        globalThis.fetch = softErrorMock as typeof fetch;

        for (let i = 0; i < 8; i += 1) {
          await expect(
            client.fetchEntity('vehicles', {}, 'odd-caller'),
          ).rejects.toMatchObject({
            response: { statusCode: 502, code: 'UPSTREAM_ERROR' },
          });
        }
        expect(softErrorMock).toHaveBeenCalledTimes(8);

        globalThis.fetch = vi.fn().mockResolvedValue(
          new Response(
            JSON.stringify({
              valid_auth: true,
              count: 1,
              limit: 1,
              total: 1,
              last_page: 1,
              result: [{ id: 1, name: 'Falcon 9' }],
            }),
            { status: 200 },
          ),
        ) as typeof fetch;
        const ok = await client.fetchEntity<{ id: number }>(
          'vehicles',
          { limit: 1 },
          'other-caller',
        );
        expect(ok.result[0].id).toBe(1);
      } finally {
        await close();
      }
    });

    it('retries 5xx HTML responses and rejects 403 HTML without retrying or opening the breaker', async () => {
      const { client, close } = await createResilientClient();
      try {
        const html502Mock = vi
          .fn()
          .mockResolvedValueOnce(
            new Response('<html><head><title>502 Bad Gateway</title></head></html>', {
              status: 502,
              headers: { 'content-type': 'text/html' },
            }),
          )
          .mockResolvedValueOnce(
            new Response(
              JSON.stringify({
                valid_auth: true,
                count: 1,
                limit: 1,
                total: 1,
                last_page: 1,
                result: [{ id: 1, name: 'Falcon 9' }],
              }),
              { status: 200, headers: { 'content-type': 'text/html; charset=UTF-8' } },
            ),
          );
        globalThis.fetch = html502Mock as typeof fetch;

        const recovered = await client.fetchEntity<{ id: number }>(
          'vehicles',
          { limit: 1 },
          'valid-key',
        );
        expect(recovered.result[0].id).toBe(1);
        expect(html502Mock).toHaveBeenCalledTimes(2);

        const html403Mock = vi.fn().mockImplementation((_url: string) =>
          Promise.resolve(
            new Response('<html><body>Cloudflare WAF Challenge</body></html>', {
              status: 403,
              headers: { 'content-type': 'text/html' },
            }),
          ),
        );
        globalThis.fetch = html403Mock as typeof fetch;

        for (let i = 0; i < 6; i += 1) {
          await expect(
            client.fetchEntity('vehicles', {}, 'valid-key'),
          ).rejects.toMatchObject({
            response: {
              statusCode: 502,
              code: 'UPSTREAM_INVALID_RESPONSE',
            },
          });
        }
        // 403 HTML must not be retried by @nestjs/resilience
        expect(html403Mock).toHaveBeenCalledTimes(6);

        // Circuit breaker on /vehicles stays closed after 403 HTML responses
        globalThis.fetch = vi.fn().mockResolvedValue(
          new Response(
            JSON.stringify({
              valid_auth: true,
              count: 1,
              limit: 1,
              total: 1,
              last_page: 1,
              result: [{ id: 1, name: 'Falcon 9' }],
            }),
            { status: 200 },
          ),
        ) as typeof fetch;
        const okAfter403 = await client.fetchEntity<{ id: number }>(
          'vehicles',
          { limit: 1 },
          'valid-key',
        );
        expect(okAfter403.result[0].id).toBe(1);
      } finally {
        await close();
      }
    });
  });
});
