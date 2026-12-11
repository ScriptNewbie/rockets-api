import { Injectable, type NestMiddleware } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { NextFunction, Request, Response } from 'express';
import { getAppConfig } from '../config/app.config.js';
import { runWithUpstreamCallBudget } from '../upstream/upstream-call-budget.js';

/**
 * Gives each /graphql request its own upstream call budget (GRAPHQL_MAX_UPSTREAM_CALLS),
 * propagated through Apollo execution via AsyncLocalStorage.
 */
@Injectable()
export class GraphQLUpstreamBudgetMiddleware implements NestMiddleware {
  private readonly maxCalls: number;

  constructor(configService: ConfigService) {
    this.maxCalls = getAppConfig(configService).graphqlMaxUpstreamCalls;
  }

  use(_req: Request, _res: Response, next: NextFunction): void {
    runWithUpstreamCallBudget(this.maxCalls, () => next());
  }
}
