import { z } from 'zod';
import { buildVehiclesFilterSchema } from '../../common/filter.schemas.js';

export const vehiclesQuerySchema = buildVehiclesFilterSchema(true);

export type VehiclesQuery = z.infer<typeof vehiclesQuerySchema>;
