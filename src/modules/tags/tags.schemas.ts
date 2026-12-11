import { z } from 'zod';
import { tagsFilterSchema } from '../../common/filter.schemas.js';

export const tagsQuerySchema = tagsFilterSchema;

export type TagsQuery = z.infer<typeof tagsQuerySchema>;
