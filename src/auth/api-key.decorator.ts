import {
  createParamDecorator,
  ExecutionContext,
  UnauthorizedException,
} from '@nestjs/common';
import { GqlExecutionContext, type GqlContextType } from '@nestjs/graphql';
import { extractApiKeyFromHeaders } from './api-key.util.js';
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

    const key =
      request?.rocketApiKey ?? extractApiKeyFromHeaders(request?.headers ?? {});
    if (!key) {
      throw new UnauthorizedException(
        'Missing RocketLaunch.Live API key. Pass Authorization: Bearer <key> or X-API-Key: <key>.',
      );
    }
    return key;
  },
);
