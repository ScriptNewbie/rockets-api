import { z } from 'zod';
import { buildPadsFilterSchema } from '../../common/filter.schemas.js';

export const padsQuerySchema = buildPadsFilterSchema(true);

export type PadsQuery = z.infer<typeof padsQuerySchema>;
