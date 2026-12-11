import { z } from 'zod';
import { companiesCommonFilterFields } from '../../common/filter.schemas.js';
import { booleanStringSchema } from '../../common/query.schemas.js';

export const companiesQuerySchema = z.object({
  ...companiesCommonFilterFields,
  active: booleanStringSchema.optional(),
});

export type CompaniesQuery = z.infer<typeof companiesQuerySchema>;
