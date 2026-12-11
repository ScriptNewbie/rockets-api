import { z } from 'zod';
import {
  countryCodeSchema,
  dateStringSchema,
  idParamSchema,
  isoDateTimeSchema,
  paginationFields,
  stateAbbrSchema,
} from './query.schemas.js';

export const filterStringSchema = z.string().trim().min(1).max(200);
export const strictIdFieldSchema = z.number().int().positive();

function resolveIdFilterSchema(coerceIds: boolean) {
  return coerceIds ? idParamSchema : strictIdFieldSchema;
}

export function buildLaunchesCommonFilterFields(coerceIds: boolean) {
  const idField = resolveIdFilterSchema(coerceIds);
  return {
    ...paginationFields,
    afterDate: dateStringSchema.optional(),
    beforeDate: dateStringSchema.optional(),
    modifiedSince: isoDateTimeSchema.optional(),
    cosparId: z.string().trim().min(1).max(32).optional(),
    providerId: idField.optional(),
    providerSlug: filterStringSchema.optional(),
    vehicleId: idField.optional(),
    vehicleSlug: filterStringSchema.optional(),
    locationId: idField.optional(),
    locationSlug: filterStringSchema.optional(),
    padId: idField.optional(),
    padSlug: filterStringSchema.optional(),
    tagId: idField.optional(),
    tagSlug: filterStringSchema.optional(),
    state: stateAbbrSchema.optional(),
    country: countryCodeSchema.optional(),
    search: filterStringSchema.optional(),
  };
}

export const companiesCommonFilterFields = {
  ...paginationFields,
  name: filterStringSchema.optional(),
  country: countryCodeSchema.optional(),
};

export function buildVehiclesFilterSchema(coerceIds: boolean) {
  const idField = resolveIdFilterSchema(coerceIds);
  return z.object({
    ...paginationFields,
    name: filterStringSchema.optional(),
    companyId: idField.optional(),
    companySlug: filterStringSchema.optional(),
  });
}

export const locationsFilterSchema = z.object({
  ...paginationFields,
  name: filterStringSchema.optional(),
  state: stateAbbrSchema.optional(),
  country: countryCodeSchema.optional(),
});

export function buildPadsFilterSchema(coerceIds: boolean) {
  const idField = resolveIdFilterSchema(coerceIds);
  return z.object({
    ...paginationFields,
    name: filterStringSchema.optional(),
    state: stateAbbrSchema.optional(),
    country: countryCodeSchema.optional(),
    locationId: idField.optional(),
    locationSlug: filterStringSchema.optional(),
  });
}

export const missionsFilterSchema = z.object({
  ...paginationFields,
  name: filterStringSchema.optional(),
});

export const tagsFilterSchema = z.object({
  ...paginationFields,
  search: filterStringSchema.optional(),
});
