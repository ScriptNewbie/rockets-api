import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import { GqlExecutionContext, type GqlContextType } from '@nestjs/graphql';
import { requireApiKey } from './api-key.util.js';
import type { AuthenticatedRequest } from './api-key.guard.js';

/**
 * Extracts the validated passthrough RocketLaunch.Live API key from HTTP or GraphQL requests.
 */
export const ApiKey = createParamDecorator(
  (_data: unknown, context: ExecutionContext): string => {
    const request =
      context.getType<GqlContextType>() === 'graphql'
        ? GqlExecutionContext.create(context).getContext<{
            req?: AuthenticatedRequest;
          }>()?.req
        : context.switchToHttp().getRequest<AuthenticatedRequest>();

    return requireApiKey(request);
  },
);
