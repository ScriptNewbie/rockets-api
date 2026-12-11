import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { GqlExecutionContext, type GqlContextType } from '@nestjs/graphql';
import { extractApiKeyFromHeaders, type HeaderMap } from './api-key.util.js';
import { IS_PUBLIC_KEY } from './public.decorator.js';

export interface AuthenticatedRequest {
  headers?: HeaderMap;
  rocketApiKey?: string;
}

const INTROSPECTION_FIELDS = new Set(['__schema', '__type', '__typename']);

/**
 * Global authentication passthrough guard supporting both HTTP and GraphQL contexts.
 * Never persists or falls back to a server-stored key; requires the caller's RocketLaunch.Live key.
 */
@Injectable()
export class ApiKeyGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) {
      return true;
    }

    const request = this.extractRequest(context);
    const key = request?.rocketApiKey ?? extractApiKeyFromHeaders(request?.headers ?? {});

    if (!key) {
      if (context.getType<GqlContextType>() === 'graphql') {
        const info = GqlExecutionContext.create(context).getInfo<{
          fieldName?: string;
        }>();
        if (info?.fieldName && INTROSPECTION_FIELDS.has(info.fieldName)) {
          return true;
        }
      }

      throw new UnauthorizedException(
        'Missing RocketLaunch.Live API key. Pass Authorization: Bearer <key> or X-API-Key: <key>.',
      );
    }

    if (request) {
      request.rocketApiKey = key;
    }

    return true;
  }

  private extractRequest(
    context: ExecutionContext,
  ): AuthenticatedRequest | undefined {
    if (context.getType<GqlContextType>() === 'graphql') {
      const gqlContext = GqlExecutionContext.create(context).getContext<{
        req?: AuthenticatedRequest;
      }>();
      return gqlContext?.req;
    }

    return context.switchToHttp().getRequest<AuthenticatedRequest>();
  }
}
