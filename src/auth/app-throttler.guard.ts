import { createHash } from 'node:crypto';
import type { ExecutionContext } from '@nestjs/common';
import { Injectable } from '@nestjs/common';
import { GqlExecutionContext, type GqlContextType } from '@nestjs/graphql';
import { ThrottlerGuard } from '@nestjs/throttler';
import { extractApiKeyFromHeaders, type HeaderMap } from './api-key.util.js';

const GRAPHQL_THROTTLE_PROMISE = Symbol('graphqlThrottlePromise');

interface ThrottledRequest {
  headers?: HeaderMap;
  ip?: string;
  socket?: { remoteAddress?: string };
  [GRAPHQL_THROTTLE_PROMISE]?: Promise<boolean>;
}

/**
 * Rate-limits callers across both HTTP and GraphQL endpoints using a SHA-256 hash
 * of the passthrough API key (or normalized client IP before authentication).
 * GraphQL requests share one check per HTTP request so @ResolveField() calls never double-count.
 */
@Injectable()
export class AppThrottlerGuard extends ThrottlerGuard {
  override canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType<GqlContextType>() === 'graphql') {
      const { req } = this.getRequestResponse(context) as {
        req?: ThrottledRequest;
      };
      if (req) {
        const existingCheck = req[GRAPHQL_THROTTLE_PROMISE];
        if (existingCheck) {
          return existingCheck;
        }
        const check = super.canActivate(context);
        req[GRAPHQL_THROTTLE_PROMISE] = check;
        return check;
      }
    }

    return super.canActivate(context);
  }

  protected override getRequestResponse(context: ExecutionContext): {
    req: Record<string, unknown>;
    res: Record<string, unknown>;
  } {
    if (context.getType<GqlContextType>() === 'graphql') {
      const gqlContext = GqlExecutionContext.create(context).getContext<{
        req?: Record<string, unknown>;
        res?: Record<string, unknown>;
      }>();
      return {
        req: gqlContext?.req ?? {},
        res: gqlContext?.res ?? {},
      };
    }

    return super.getRequestResponse(context);
  }

  protected override async getTracker(
    req: Record<string, unknown>,
  ): Promise<string> {
    const typedReq = req as ThrottledRequest;
    const apiKey = extractApiKeyFromHeaders(typedReq.headers ?? {});
    if (apiKey) {
      const digest = createHash('sha256').update(apiKey).digest('hex');
      return `key:${digest}`;
    }

    const fallbackIp =
      typeof typedReq.ip === 'string' && typedReq.ip
        ? typedReq.ip
        : (typedReq.socket?.remoteAddress ?? '127.0.0.1');
    const normalizedIp = await super.getTracker({
      ...req,
      ip: fallbackIp,
    });
    return `ip:${normalizedIp}`;
  }

  protected override generateKey(
    _context: ExecutionContext,
    suffix: string,
    name: string,
  ): string {
    return createHash('sha256').update(`${name}:${suffix}`).digest('hex');
  }

  protected override setResponseHeader(
    res: Record<string, unknown>,
    name: string,
    value: string | number,
  ): void {
    if (!res || res.headersSent === true) {
      return;
    }
    super.setResponseHeader(res, name, value);
  }
}
