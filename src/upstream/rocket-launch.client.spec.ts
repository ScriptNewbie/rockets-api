import {
  BadGatewayException,
  BadRequestException,
  HttpException,
  HttpStatus,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { ResilienceService } from '@nestjs/resilience';
import { vi } from 'vitest';
import { APP_CONFIG_KEY } from '../config/app.config.js';
import { RocketLaunchClient } from './rocket-launch.client.js';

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

  it('passes Bearer token and tolerates text/html content-type for JSON payloads', async () => {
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
    expect((init.headers as Record<string, string>).Authorization).toBe(
      'Bearer caller-api-key',
    );
  });

  it('unwraps nested { response: ... } envelopes returned by /launches when Accept: application/json is sent', async () => {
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
});
