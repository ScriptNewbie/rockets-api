import { z } from 'zod';
import { paginationFields } from '../../common/query.schemas.js';

export const missionsQuerySchema = z.object({
  ...paginationFields,
  name: z.string().trim().min(1).max(200).optional(),
});

export type MissionsQuery = z.infer<typeof missionsQuerySchema>;
