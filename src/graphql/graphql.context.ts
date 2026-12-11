import type { Response } from 'express';
import type { AuthenticatedRequest } from '../auth/api-key.guard.js';
import type { RequestDataLoaders } from './dataloaders.js';

export interface GraphQLContext {
  req: AuthenticatedRequest;
  res?: Response;
  loaders: RequestDataLoaders;
}
