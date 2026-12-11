import { z } from 'zod';
import {
  countryCodeSchema,
  paginationFields,
  stateAbbrSchema,
} from '../../common/query.schemas.js';

export const locationsQuerySchema = z.object({
  ...paginationFields,
  name: z.string().trim().min(1).max(200).optional(),
  state: stateAbbrSchema.optional(),
  country: countryCodeSchema.optional(),
});

export type LocationsQuery = z.infer<typeof locationsQuerySchema>;
