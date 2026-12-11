import { z } from 'zod';
import { paginationFields } from '../../common/query.schemas.js';

export const tagsQuerySchema = z.object({
  ...paginationFields,
  search: z.string().trim().min(1).max(200).optional(),
});

export type TagsQuery = z.infer<typeof tagsQuerySchema>;
