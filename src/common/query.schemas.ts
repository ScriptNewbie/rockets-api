import { BadRequestException } from '@nestjs/common';
import { z } from 'zod';

function isValidCalendarDate(value: string): boolean {
  const [yearStr, monthStr, dayStr] = value.split('-');
  const year = Number(yearStr);
  const month = Number(monthStr);
  const day = Number(dayStr);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

export const paginationFields = {
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(25).default(25),
};

export const paginationQuerySchema = z.object(paginationFields);
export type PaginationQuery = z.infer<typeof paginationQuerySchema>;

export const booleanStringSchema = z.enum(['true', 'false', '1', '0']);
export type BooleanString = z.infer<typeof booleanStringSchema>;

export function parseBooleanQuery(
  value: BooleanString | boolean | undefined,
): boolean | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (typeof value === 'boolean') {
    return value;
  }
  return value === 'true' || value === '1';
}

export const dateStringSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD date')
  .refine(isValidCalendarDate, 'Invalid calendar date');

export const isoDateTimeSchema = z.iso.datetime({ offset: true });

export const stateAbbrSchema = z
  .string()
  .trim()
  .regex(/^[a-zA-Z]{2}$/, 'Expected 2-letter US state abbreviation')
  .transform((value) => value.toUpperCase());

export const countryCodeSchema = z
  .string()
  .trim()
  .regex(/^[a-zA-Z]{2}$/, 'Expected 2-letter ISO 3166-1 alpha-2 country code')
  .transform((value) => value.toUpperCase());

/**
 * Positive integer ID from a path/query string or a number. Only plain decimal digits are
 * accepted, so `1e3`, `0x10`, `1.0` or `007` are rejected instead of silently coerced.
 */
export const idParamSchema = z
  .union([
    z.number(),
    z
      .string()
      .trim()
      .regex(/^[1-9]\d*$/, 'Expected a positive integer ID')
      .transform(Number),
  ])
  .pipe(z.number().int().positive().max(Number.MAX_SAFE_INTEGER));

export const idOrSlugParamSchema = z.string().trim().min(1).max(200);

export const cosparParamSchema = z
  .string()
  .trim()
  .min(4)
  .max(32)
  .regex(/^[a-zA-Z0-9-]+$/, 'Invalid COSPAR identifier');

export type ParsedIdOrSlug =
  | { kind: 'id'; id: number }
  | { kind: 'slug'; slug: string };

/**
 * Classifies a `:idOrSlug` path parameter into a positive safe integer ID or a lowercase slug.
 */
export function parseIdOrSlug(raw: string): ParsedIdOrSlug {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new BadRequestException('Identifier must not be empty.');
  }
  // Only canonical decimal integers are IDs; "007" or "0" are treated as slugs so a
  // zero-padded slug is never silently read as a different entity's numeric ID.
  if (/^[1-9]\d*$/.test(trimmed)) {
    const id = Number(trimmed);
    if (!Number.isSafeInteger(id) || id <= 0) {
      throw new BadRequestException(
        'Numeric identifier must be a positive safe integer.',
      );
    }
    return { kind: 'id', id };
  }
  return { kind: 'slug', slug: trimmed.toLowerCase() };
}
