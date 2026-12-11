import { HttpStatus, Injectable, type NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { AppThrottlerGuard } from './app-throttler.guard.js';

/**
 * Enforces IP + key throttling on /graphql before Apollo parses, validates,
 * or executes introspection/queries.
 */
@Injectable()
export class GraphQLThrottleMiddleware implements NestMiddleware {
  constructor(private readonly throttlerGuard: AppThrottlerGuard) {}

  async use(req: Request, res: Response, next: NextFunction): Promise<void> {
    const result = await this.throttlerGuard.checkHttpRequest(
      req as unknown as Record<string, unknown>,
      res as unknown as Record<string, unknown>,
    );

    if (!result.allowed) {
      res.status(HttpStatus.TOO_MANY_REQUESTS).json({
        errors: [
          {
            message: 'Rate limit exceeded. Please retry later.',
            extensions: {
              code: 'RATE_LIMITED',
              httpStatus: HttpStatus.TOO_MANY_REQUESTS,
              retryAfter: result.retryAfter,
            },
          },
        ],
      });
      return;
    }

    next();
  }
}
