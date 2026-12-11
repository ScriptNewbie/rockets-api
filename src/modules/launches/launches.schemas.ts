import { z } from 'zod';
import {
  countryCodeSchema,
  dateStringSchema,
  isoDateTimeSchema,
  paginationFields,
  stateAbbrSchema,
} from '../../common/query.schemas.js';

export const launchesQuerySchema = z.object({
  ...paginationFields,
  scope: z.enum(['upcoming', 'past', 'all']).optional(),
  direction: z.enum(['asc', 'desc']).optional(),
  afterDate: dateStringSchema.optional(),
  beforeDate: dateStringSchema.optional(),
  modifiedSince: isoDateTimeSchema.optional(),
  cosparId: z.string().trim().min(1).max(32).optional(),
  providerId: z.coerce.number().int().positive().optional(),
  providerSlug: z.string().trim().min(1).max(200).optional(),
  vehicleId: z.coerce.number().int().positive().optional(),
  vehicleSlug: z.string().trim().min(1).max(200).optional(),
  locationId: z.coerce.number().int().positive().optional(),
  locationSlug: z.string().trim().min(1).max(200).optional(),
  padId: z.coerce.number().int().positive().optional(),
  padSlug: z.string().trim().min(1).max(200).optional(),
  tagId: z.coerce.number().int().positive().optional(),
  tagSlug: z.string().trim().min(1).max(200).optional(),
  state: stateAbbrSchema.optional(),
  country: countryCodeSchema.optional(),
  search: z.string().trim().min(1).max(200).optional(),
});

export type LaunchesQuery = z.infer<typeof launchesQuerySchema>;

export const fixedScopeLaunchesQuerySchema = launchesQuerySchema.omit({
  scope: true,
});

export type FixedScopeLaunchesQuery = z.infer<
  typeof fixedScopeLaunchesQuerySchema
>;
