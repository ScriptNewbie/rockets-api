/**
 * Produces a deterministic, URL-safe lowercase slug for entities missing a native upstream slug.
 */
export function slugify(input: string): string {
  const normalized = input
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

  return normalized || 'unknown';
}

/**
 * Generates a consistent pad slug across both /pads and /launches responses.
 */
export function buildPadSlug(padName: string, locationName: string): string {
  return slugify(`${padName}, ${locationName}`);
}
