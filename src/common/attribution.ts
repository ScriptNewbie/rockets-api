import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { GqlExecutionContext, type GqlContextType } from '@nestjs/graphql';
import type { Response } from 'express';
import type { Observable } from 'rxjs';

export const DATA_ATTRIBUTION = 'Data by RocketLaunch.Live';
export const ATTRIBUTION_HEADER = 'X-Data-Attribution';

/**
 * Adds the RocketLaunch.Live data attribution header to every HTTP and GraphQL response.
 */
@Injectable()
export class AttributionInterceptor implements NestInterceptor {
  intercept(
    context: ExecutionContext,
    next: CallHandler,
  ): Observable<unknown> {
    let response: Response | undefined;
    if (context.getType() === 'http') {
      response = context.switchToHttp().getResponse<Response>();
    } else if (context.getType<GqlContextType>() === 'graphql') {
      response = GqlExecutionContext.create(context).getContext<{
        res?: Response;
      }>()?.res;
    }

    if (
      response &&
      typeof response.setHeader === 'function' &&
      !response.headersSent
    ) {
      response.setHeader(ATTRIBUTION_HEADER, DATA_ATTRIBUTION);
    }

    return next.handle();
  }
}
