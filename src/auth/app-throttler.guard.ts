import { createHash } from 'node:crypto';
import {
  type ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
} from '@nestjs/common';
import { GqlExecutionContext, type GqlContextType } from '@nestjs/graphql';
import {
  ThrottlerGuard,
  type ThrottlerLimitDetail,
  type ThrottlerRequest,
} from '@nestjs/throttler';
import { extractApiKeyFromHeaders, type HeaderMap } from './api-key.util.js';

const GRAPHQL_THROTTLE_PROMISE = Symbol('graphqlThrottlePromise');

interface ThrottledRequest {
  headers?: HeaderMap;
  ip?: string;
  socket?: { remoteAddress?: string };
  [GRAPHQL_THROTTLE_PROMISE]?: Promise<boolean>;
}

/**
 * Rate-limits callers across both HTTP and GraphQL endpoints with dual buckets:
 * an IP aggregate limit ('ip') and a per-API-key limit ('default', falling back to IP before auth).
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

  /**
   * Executes throttling at the Express middleware layer (used for /graphql prior to Apollo
   * parsing, validation, and introspection) and marks the request so resolver guards do not double-count.
   */
  async checkHttpRequest(
    req: Record<string, unknown>,
    res: Record<string, unknown>,
  ): Promise<{ allowed: true } | { allowed: false; retryAfter: number }> {
    if (!this.throttlers) {
      await this.onModuleInit();
    }

    const typedReq = req as ThrottledRequest;
    for (const namedThrottler of this.throttlers) {
      const throttlerName = namedThrottler.name ?? 'default';
      const limit =
        typeof namedThrottler.limit === 'number'
          ? namedThrottler.limit
          : Number(namedThrottler.limit);
      const ttl =
        typeof namedThrottler.ttl === 'number'
          ? namedThrottler.ttl
          : Number(namedThrottler.ttl);
      const blockDuration =
        typeof namedThrottler.blockDuration === 'number'
          ? namedThrottler.blockDuration
          : ttl;

      const tracker =
        throttlerName === 'ip'
          ? await this.getIpTracker(req)
          : await this.getTracker(req);
      const key = this.hashTrackerKey(throttlerName, tracker);
      const { totalHits, timeToExpire, isBlocked, timeToBlockExpire } =
        await this.storageService.increment(
          key,
          ttl,
          limit,
          blockDuration,
          throttlerName,
        );

      const suffix = throttlerName === 'default' ? '' : `-${throttlerName}`;
      const setHeaders =
        namedThrottler.setHeaders ?? this.commonOptions?.setHeaders ?? true;

      if (isBlocked) {
        if (setHeaders) {
          this.setResponseHeader(res, 'Retry-After', timeToBlockExpire);
          if (suffix) {
            this.setResponseHeader(
              res,
              `Retry-After${suffix}`,
              timeToBlockExpire,
            );
          }
        }
        return { allowed: false, retryAfter: timeToBlockExpire };
      }

      if (setHeaders) {
        this.setResponseHeader(
          res,
          `${this.headerPrefix}-Limit${suffix}`,
          limit,
        );
        this.setResponseHeader(
          res,
          `${this.headerPrefix}-Remaining${suffix}`,
          Math.max(0, limit - totalHits),
        );
        this.setResponseHeader(
          res,
          `${this.headerPrefix}-Reset${suffix}`,
          timeToExpire,
        );
      }
    }

    typedReq[GRAPHQL_THROTTLE_PROMISE] = Promise.resolve(true);
    return { allowed: true };
  }

  protected override handleRequest(
    requestProps: ThrottlerRequest,
  ): Promise<boolean> {
    const trackerFn =
      requestProps.throttler.name === 'ip'
        ? (req: Record<string, unknown>) => this.getIpTracker(req)
        : (req: Record<string, unknown>) => this.getTracker(req);
    return super.handleRequest({
      ...requestProps,
      getTracker: trackerFn,
    });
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

  protected async getIpTracker(req: Record<string, unknown>): Promise<string> {
    const typedReq = req as ThrottledRequest;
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

  protected override async getTracker(
    req: Record<string, unknown>,
  ): Promise<string> {
    const typedReq = req as ThrottledRequest;
    const apiKey = extractApiKeyFromHeaders(typedReq.headers ?? {});
    if (apiKey) {
      const digest = createHash('sha256').update(apiKey).digest('hex');
      return `key:${digest}`;
    }

    return this.getIpTracker(req);
  }

  protected override generateKey(
    _context: ExecutionContext,
    suffix: string,
    name: string,
  ): string {
    return this.hashTrackerKey(name, suffix);
  }

  protected override async throwThrottlingException(
    context: ExecutionContext,
    throttlerLimitDetail: ThrottlerLimitDetail,
  ): Promise<never> {
    const { res } = this.getRequestResponse(context);
    this.setResponseHeader(
      res,
      'Retry-After',
      throttlerLimitDetail.timeToBlockExpire,
    );
    throw new HttpException(
      {
        statusCode: HttpStatus.TOO_MANY_REQUESTS,
        code: 'RATE_LIMITED',
        error: 'Too Many Requests',
        message: 'Rate limit exceeded. Please retry later.',
        retryAfter: throttlerLimitDetail.timeToBlockExpire,
      },
      HttpStatus.TOO_MANY_REQUESTS,
    );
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

  private hashTrackerKey(name: string, tracker: string): string {
    return createHash('sha256').update(`${name}:${tracker}`).digest('hex');
  }
}
