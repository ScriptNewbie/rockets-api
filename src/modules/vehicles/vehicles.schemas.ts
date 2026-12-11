import { z } from 'zod';
import { paginationFields } from '../../common/query.schemas.js';

export const vehiclesQuerySchema = z.object({
  ...paginationFields,
  name: z.string().trim().min(1).max(200).optional(),
  companyId: z.coerce.number().int().positive().optional(),
  companySlug: z.string().trim().min(1).max(200).optional(),
});

export type VehiclesQuery = z.infer<typeof vehiclesQuerySchema>;
