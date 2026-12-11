/**
 * Retryable upstream HTTP failure carrying a numeric HTTP status code for @nestjs/resilience.
 * Non-HttpException 429 and 5xx errors are treated as transient upstream failures.
 */
export class UpstreamHttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'UpstreamHttpError';
  }
}
