import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import type { Observable } from 'rxjs';
import type { Response } from 'express';

export const DATA_ATTRIBUTION = 'Data by RocketLaunch.Live';
export const ATTRIBUTION_HEADER = 'X-Data-Attribution';

/**
 * Adds the RocketLaunch.Live data attribution header to every HTTP response.
 */
@Injectable()
export class AttributionInterceptor implements NestInterceptor {
  intercept(
    context: ExecutionContext,
    next: CallHandler,
  ): Observable<unknown> {
    if (context.getType() === 'http') {
      const response = context.switchToHttp().getResponse<Response>();
      if (typeof response.setHeader === 'function' && !response.headersSent) {
        response.setHeader(ATTRIBUTION_HEADER, DATA_ATTRIBUTION);
      }
    }
    return next.handle();
  }
}
