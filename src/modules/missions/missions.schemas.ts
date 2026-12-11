import { z } from 'zod';
import { missionsFilterSchema } from '../../common/filter.schemas.js';

export const missionsQuerySchema = missionsFilterSchema;

export type MissionsQuery = z.infer<typeof missionsQuerySchema>;
