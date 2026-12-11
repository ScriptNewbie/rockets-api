/**
 * Retryable upstream HTTP failure carrying a numeric HTTP status code for @nestjs/resilience.
 * Used for 5xx (and unexpected non-4xx) responses; HTTP 429 is converted directly into an
 * HttpException so @nestjs/resilience neither retries it nor opens the circuit breaker.
 */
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
