import { z } from 'zod';
import {
  booleanStringSchema,
  countryCodeSchema,
  paginationFields,
} from '../../common/query.schemas.js';

export const companiesQuerySchema = z.object({
  ...paginationFields,
  name: z.string().trim().min(1).max(200).optional(),
  country: countryCodeSchema.optional(),
  active: booleanStringSchema.optional(),
});

export type CompaniesQuery = z.infer<typeof companiesQuerySchema>;
