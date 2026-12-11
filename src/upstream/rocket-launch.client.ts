import {
  BadGatewayException,
  BadRequestException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  ResilienceError,
  ResilienceService,
  type ResiliencePolicy,
  type ResiliencePreset,
} from '@nestjs/resilience';
import { getAppConfig } from '../config/app.config.js';
import { UpstreamHttpError } from './upstream.errors.js';
import {
  UPSTREAM_ENDPOINTS,
  type UpstreamEndpoint,
  type UpstreamEnvelope,
} from './upstream.types.js';

export type UpstreamQueryParams = Record<string, string | number | undefined>;

/**
 * Returns the per-endpoint @nestjs/resilience preset name.
 */
export function getUpstreamPresetName(endpoint: UpstreamEndpoint): string {
  return `rocketLaunchLive:${endpoint}`;
}

/**
 * Clones a base resilience preset across every RocketLaunch.Live upstream endpoint
 * so each endpoint has an isolated circuit breaker.
 */
export function buildUpstreamResiliencePresets(
  preset: ResiliencePreset,
): Record<string, ResiliencePreset> {
  const presets: Record<string, ResiliencePreset> = {};
  for (const endpoint of UPSTREAM_ENDPOINTS) {
    presets[getUpstreamPresetName(endpoint)] = {
      ...preset,
      ...(typeof preset.retry === 'object'
        ? { retry: { ...preset.retry } }
        : {}),
      ...(typeof preset.circuitBreaker === 'object'
        ? { circuitBreaker: { ...preset.circuitBreaker } }
        : {}),
    };
  }
  return presets;
}

/**
 * HTTP client for RocketLaunch.Live that isolates upstream auth quirks,
 * incorrect text/html content-types, soft error arrays, and per-endpoint resilience policies.
 */
@Injectable()
export class RocketLaunchClient {
  private readonly baseUrl: string;
  private readonly policies = new Map<UpstreamEndpoint, ResiliencePolicy>();

  constructor(
    configService: ConfigService,
    resilienceService: ResilienceService,
  ) {
    this.baseUrl = getAppConfig(configService).upstreamBaseUrl;
    for (const endpoint of UPSTREAM_ENDPOINTS) {
      this.policies.set(
        endpoint,
        resilienceService.preset(getUpstreamPresetName(endpoint)),
      );
    }
  }

  /**
   * Executes a resilient GET request against a RocketLaunch.Live JSON endpoint using the caller's API key.
   */
  async fetchEntity<T>(
    endpoint: UpstreamEndpoint,
    params: UpstreamQueryParams,
    apiKey: string,
  ): Promise<UpstreamEnvelope<T>> {
    const url = this.buildUrl(endpoint, params);
    const policy = this.policies.get(endpoint)!;

    try {
      return await policy.execute(
        ({ signal }) => this.performRequest<T>(url, endpoint, apiKey, signal),
        { source: `RocketLaunchClient.${endpoint}` },
      );
    } catch (error) {
      if (error instanceof HttpException || error instanceof ResilienceError) {
        throw error;
      }

      if (error instanceof UpstreamHttpError) {
        throw new BadGatewayException({
          statusCode: HttpStatus.BAD_GATEWAY,
          code: 'UPSTREAM_ERROR',
          message: error.message,
        });
      }

      throw new BadGatewayException({
        statusCode: HttpStatus.BAD_GATEWAY,
        code: 'UPSTREAM_UNREACHABLE',
        message: 'Failed to communicate with RocketLaunch.Live upstream.',
      });
    }
  }

  private buildUrl(
    endpoint: UpstreamEndpoint,
    params: UpstreamQueryParams,
  ): string {
    const search = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== '') {
        search.set(key, String(value));
      }
    }
    const queryString = search.toString();
    return queryString
      ? `${this.baseUrl}/${endpoint}?${queryString}`
      : `${this.baseUrl}/${endpoint}`;
  }

  private async performRequest<T>(
    url: string,
    endpoint: UpstreamEndpoint,
    apiKey: string,
    signal: AbortSignal,
  ): Promise<UpstreamEnvelope<T>> {
    const response = await fetch(url, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'User-Agent': 'rockets-api/1.0',
      },
      signal,
    });

    if (
      response.status === HttpStatus.UNAUTHORIZED ||
      response.status === HttpStatus.FORBIDDEN
    ) {
      throw new UnauthorizedException(
        'Upstream rejected the RocketLaunch.Live API key.',
      );
    }

    // Treat 429 as a per-caller HTTP error so @nestjs/resilience does not retry or trip the shared breaker.
    if (response.status === HttpStatus.TOO_MANY_REQUESTS) {
      throw new HttpException(
        {
          statusCode: HttpStatus.TOO_MANY_REQUESTS,
          code: 'UPSTREAM_RATE_LIMITED',
          message:
            'Upstream RocketLaunch.Live rate limit exceeded. Please retry shortly.',
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    if (response.status >= 500) {
      throw new UpstreamHttpError(
        response.status,
        `RocketLaunch.Live returned HTTP ${response.status}.`,
      );
    }

    const bodyText = await response.text();

    // Non-launch upstream endpoints return HTTP 404 with an HTML document when given an invalid Bearer token.
    if (response.status === HttpStatus.NOT_FOUND) {
      if (bodyText.trimStart().startsWith('<')) {
        throw new UnauthorizedException(
          'Upstream rejected the RocketLaunch.Live API key.',
        );
      }

      const parsed404 = this.tryParseJson(bodyText);
      const envelope404 = parsed404 ? this.unwrapEnvelope(parsed404) : null;
      if (envelope404 && this.hasAuthError(envelope404)) {
        throw new UnauthorizedException(
          'Upstream rejected the RocketLaunch.Live API key.',
        );
      }

      throw new NotFoundException(
        `Upstream resource not found on /${endpoint}.`,
      );
    }

    if (!response.ok) {
      throw new UpstreamHttpError(
        response.status,
        `RocketLaunch.Live returned unexpected status ${response.status}.`,
      );
    }

    // Parse body as text regardless of upstream Content-Type (many endpoints send text/html for valid JSON).
    const parsed = this.tryParseJson(bodyText);
    if (!parsed) {
      throw new BadGatewayException({
        statusCode: HttpStatus.BAD_GATEWAY,
        code: 'UPSTREAM_INVALID_RESPONSE',
        message: `RocketLaunch.Live /${endpoint} returned non-JSON content.`,
      });
    }

    const unwrapped = this.unwrapEnvelope(parsed);
    const envelope = unwrapped as Partial<UpstreamEnvelope<T>>;

    if (this.hasAuthError(unwrapped) || envelope.valid_auth === false) {
      throw new UnauthorizedException(
        'Valid RocketLaunch.Live API key is required.',
      );
    }

    if (Array.isArray(envelope.errors) && envelope.errors.length > 0) {
      const joined = envelope.errors.join('; ');
      if (/invalid parameter/i.test(joined)) {
        throw new BadRequestException(joined);
      }
      if (!Array.isArray(envelope.result)) {
        throw new BadGatewayException({
          statusCode: HttpStatus.BAD_GATEWAY,
          code: 'UPSTREAM_ERROR',
          message: joined,
        });
      }
    }

    if (!Array.isArray(envelope.result)) {
      throw new BadGatewayException({
        statusCode: HttpStatus.BAD_GATEWAY,
        code: 'UPSTREAM_INVALID_RESPONSE',
        message: `RocketLaunch.Live /${endpoint} response did not contain a result array.`,
      });
    }

    const count =
      typeof envelope.count === 'number'
        ? envelope.count
        : envelope.result.length;
    const limit = typeof envelope.limit === 'number' ? envelope.limit : 25;
    const total =
      typeof envelope.total === 'number' ? envelope.total : count;
    const lastPage =
      typeof envelope.last_page === 'number'
        ? Math.max(1, envelope.last_page)
        : 1;

    return {
      errors: envelope.errors,
      valid_auth: envelope.valid_auth,
      count,
      limit,
      total,
      last_page: lastPage,
      result: envelope.result,
    };
  }

  private unwrapEnvelope(
    parsed: Record<string, unknown>,
  ): Record<string, unknown> {
    const nested = parsed.response;
    if (nested && typeof nested === 'object' && !Array.isArray(nested)) {
      return nested as Record<string, unknown>;
    }
    return parsed;
  }

  private tryParseJson(rawText: string): Record<string, unknown> | null {
    const trimmed = rawText.trim();
    if (!trimmed || trimmed.startsWith('<')) {
      return null;
    }
    try {
      const value: unknown = JSON.parse(trimmed);
      return value && typeof value === 'object' && !Array.isArray(value)
        ? (value as Record<string, unknown>)
        : null;
    } catch {
      return null;
    }
  }

  private hasAuthError(envelope: Record<string, unknown>): boolean {
    const errors = envelope.errors;
    if (!Array.isArray(errors)) {
      return false;
    }
    return errors.some(
      (entry) =>
        typeof entry === 'string' &&
        /api key|valid_auth|unauthorized|authentication/i.test(entry),
    );
  }
}
