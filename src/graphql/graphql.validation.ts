import { BadRequestException } from '@nestjs/common';
import type { StandardSchemaV1 } from '@standard-schema/spec';
import { z } from 'zod';
import {
  buildLaunchesCommonFilterFields,
  buildPadsFilterSchema,
  buildVehiclesFilterSchema,
  companiesCommonFilterFields,
  filterStringSchema,
  locationsFilterSchema,
  missionsFilterSchema,
  tagsFilterSchema,
} from '../common/filter.schemas.js';
import { idParamSchema, paginationFields } from '../common/query.schemas.js';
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
  ...buildLaunchesCommonFilterFields(false),
  scope: z.enum(['UPCOMING', 'PAST', 'ALL']).optional(),
  direction: z.enum(['ASC', 'DESC']).optional(),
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
  ...companiesCommonFilterFields,
  active: z.boolean().optional(),
});

export const gqlVehiclesFilterSchema = buildVehiclesFilterSchema(false);

export const gqlLocationsFilterSchema = locationsFilterSchema;

export const gqlPadsFilterSchema = buildPadsFilterSchema(false);

export const gqlMissionsFilterSchema = missionsFilterSchema;

export const gqlTagsFilterSchema = tagsFilterSchema;

export const gqlPaginationSchema = z.object(paginationFields);

export const gqlPositiveIdSchema = idParamSchema;

export const gqlNonEmptySlugSchema = filterStringSchema;

export function assertExactlyOneLookup(
  providedCount: number,
  message: string,
): void {
  if (providedCount !== 1) {
    throw new BadRequestException(message);
  }
}
