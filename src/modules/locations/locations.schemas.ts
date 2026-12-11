import { z } from 'zod';
import { locationsFilterSchema } from '../../common/filter.schemas.js';

export const locationsQuerySchema = locationsFilterSchema;

export type LocationsQuery = z.infer<typeof locationsQuerySchema>;
