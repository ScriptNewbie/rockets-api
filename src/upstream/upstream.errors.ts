import { BadGatewayException } from '@nestjs/common';

/**
 * Retryable upstream HTTP failure carrying a numeric HTTP status code for @nestjs/resilience.
 * Used for 5xx (and unexpected non-4xx) responses; HTTP 429 is converted directly into an
 * HttpException so @nestjs/resilience neither retries it nor opens the circuit breaker.
 */
/**
 * Upstream answered 200 but rejected or could not serve this particular request (an `errors`
 * array or no `result`). It is returned to the caller as 502, but it says nothing about
 * upstream health, so it is neither retried nor recorded by the shared per-endpoint circuit
 * breaker; otherwise one caller's odd request could open the breaker for every caller.
 */
export class UpstreamRequestError extends BadGatewayException {}

export class UpstreamHttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly code: string = 'UPSTREAM_ERROR',
  ) {
    super(message);
    this.name = 'UpstreamHttpError';
  }
}
