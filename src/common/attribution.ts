import type { NextFunction, Request, Response } from 'express';

export const DATA_ATTRIBUTION = 'Data by RocketLaunch.Live';
export const ATTRIBUTION_HEADER = 'X-Data-Attribution';

/**
 * Express middleware adding the RocketLaunch.Live data attribution header
 * to every HTTP and GraphQL response, including error and 404 responses.
 */
export function attributionMiddleware(
  _req: Request,
  res: Response,
  next: NextFunction,
): void {
  if (typeof res.setHeader === 'function' && !res.headersSent) {
    res.setHeader(ATTRIBUTION_HEADER, DATA_ATTRIBUTION);
  }
  next();
}
