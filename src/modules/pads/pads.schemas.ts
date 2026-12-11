import { z } from 'zod';
import {
  countryCodeSchema,
  paginationFields,
  stateAbbrSchema,
} from '../../common/query.schemas.js';

export const padsQuerySchema = z.object({
  ...paginationFields,
  name: z.string().trim().min(1).max(200).optional(),
  state: stateAbbrSchema.optional(),
  country: countryCodeSchema.optional(),
  locationId: z.coerce.number().int().positive().optional(),
  locationSlug: z.string().trim().min(1).max(200).optional(),
});

export type PadsQuery = z.infer<typeof padsQuerySchema>;
