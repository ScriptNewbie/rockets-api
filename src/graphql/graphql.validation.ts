import { BadRequestException } from '@nestjs/common';
import type { StandardSchemaV1 } from '@standard-schema/spec';
import { z } from 'zod';
import {
  countryCodeSchema,
  dateStringSchema,
  idParamSchema,
  isoDateTimeSchema,
  paginationFields,
  stateAbbrSchema,
} from '../common/query.schemas.js';
import type { LaunchesFilter } from '../modules/launches/launches.service.js';

/**
 * Validates GraphQL input arguments against a Standard Schema (Zod) and throws BadRequestException on failure.
 */
export function parseGraphqlInput<TSchema extends StandardSchemaV1>(
  schema: TSchema,
  value: unknown,
): StandardSchemaV1.InferOutput<TSchema> {
  const result = schema['~standard'].validate(value);
  if (result instanceof Promise) {
    throw new TypeError(
      'Async schemas are not supported in synchronous GraphQL validation.',
    );
  }

  if (result.issues && result.issues.length > 0) {
    const messages = result.issues.map((issue) => {
      const path = issue.path
        ?.map((segment) => (typeof segment === 'object' ? segment.key : segment))
        .join('.');
      return path ? `${path}: ${issue.message}` : issue.message;
    });
    throw new BadRequestException(messages);
  }

  return (
    result as StandardSchemaV1.SuccessResult<
      StandardSchemaV1.InferOutput<TSchema>
    >
  ).value;
}

const gqlLaunchesFilterSchema = z.object({
  ...paginationFields,
  scope: z.enum(['UPCOMING', 'PAST', 'ALL']).optional(),
  direction: z.enum(['ASC', 'DESC']).optional(),
  afterDate: dateStringSchema.optional(),
  beforeDate: dateStringSchema.optional(),
  modifiedSince: isoDateTimeSchema.optional(),
  cosparId: z.string().trim().min(1).max(32).optional(),
  providerId: z.number().int().positive().optional(),
  providerSlug: z.string().trim().min(1).max(200).optional(),
  vehicleId: z.number().int().positive().optional(),
  vehicleSlug: z.string().trim().min(1).max(200).optional(),
  locationId: z.number().int().positive().optional(),
  locationSlug: z.string().trim().min(1).max(200).optional(),
  padId: z.number().int().positive().optional(),
  padSlug: z.string().trim().min(1).max(200).optional(),
  tagId: z.number().int().positive().optional(),
  tagSlug: z.string().trim().min(1).max(200).optional(),
  state: stateAbbrSchema.optional(),
  country: countryCodeSchema.optional(),
  search: z.string().trim().min(1).max(200).optional(),
});

export function parseLaunchesFilterInput(input: unknown): LaunchesFilter {
  const parsed = parseGraphqlInput(gqlLaunchesFilterSchema, input ?? {});
  return {
    ...parsed,
    scope: parsed.scope
      ? (parsed.scope.toLowerCase() as LaunchesFilter['scope'])
      : undefined,
    direction: parsed.direction
      ? (parsed.direction.toLowerCase() as LaunchesFilter['direction'])
      : undefined,
  };
}

export const gqlCompaniesFilterSchema = z.object({
  ...paginationFields,
  name: z.string().trim().min(1).max(200).optional(),
  country: countryCodeSchema.optional(),
  active: z.boolean().optional(),
});

export const gqlVehiclesFilterSchema = z.object({
  ...paginationFields,
  name: z.string().trim().min(1).max(200).optional(),
  companyId: z.number().int().positive().optional(),
  companySlug: z.string().trim().min(1).max(200).optional(),
});

export const gqlLocationsFilterSchema = z.object({
  ...paginationFields,
  name: z.string().trim().min(1).max(200).optional(),
  state: stateAbbrSchema.optional(),
  country: countryCodeSchema.optional(),
});

export const gqlPadsFilterSchema = z.object({
  ...paginationFields,
  name: z.string().trim().min(1).max(200).optional(),
  state: stateAbbrSchema.optional(),
  country: countryCodeSchema.optional(),
  locationId: z.number().int().positive().optional(),
  locationSlug: z.string().trim().min(1).max(200).optional(),
});

export const gqlMissionsFilterSchema = z.object({
  ...paginationFields,
  name: z.string().trim().min(1).max(200).optional(),
});

export const gqlTagsFilterSchema = z.object({
  ...paginationFields,
  search: z.string().trim().min(1).max(200).optional(),
});

export const gqlPaginationSchema = z.object(paginationFields);

export const gqlPositiveIdSchema = idParamSchema;

export const gqlNonEmptySlugSchema = z.string().trim().min(1).max(200);

export function assertExactlyOneLookup(
  providedCount: number,
  message: string,
): void {
  if (providedCount !== 1) {
    throw new BadRequestException(message);
  }
}
