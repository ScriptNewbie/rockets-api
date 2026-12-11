import { z } from 'zod';
import { buildLaunchesCommonFilterFields } from '../../common/filter.schemas.js';

export const launchesQuerySchema = z.object({
  ...buildLaunchesCommonFilterFields(true),
  scope: z.enum(['upcoming', 'past', 'all']).optional(),
  direction: z.enum(['asc', 'desc']).optional(),
});

export type LaunchesQuery = z.infer<typeof launchesQuerySchema>;

export const fixedScopeLaunchesQuerySchema = launchesQuerySchema.omit({
  scope: true,
});

export type FixedScopeLaunchesQuery = z.infer<
  typeof fixedScopeLaunchesQuerySchema
>;
