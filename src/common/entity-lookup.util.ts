import { NotFoundException } from '@nestjs/common';
import type { IndexedEntityType } from '../database/schema.js';
import type { EntityIndexService } from '../index-store/entity-index.service.js';
import { parseIdOrSlug } from './query.schemas.js';

export interface IndexedSlugLookupOptions<T> {
  entityType: IndexedEntityType;
  slug: string;
  apiKey: string;
  entityIndex: EntityIndexService;
  findById: (id: number, apiKey: string) => Promise<T | null>;
}

/**
 * Resolves a slug via the local SQLite identifier index, fetches the canonical entity by ID,
 * and invalidates stale index mappings when the upstream record no longer exists.
 */
export async function findIndexedEntityBySlug<T>(
  options: IndexedSlugLookupOptions<T>,
): Promise<T | null> {
  const normalizedSlug = options.slug.trim().toLowerCase();
  if (!normalizedSlug) {
    return null;
  }

  const id = await options.entityIndex.resolveEntityIdBySlug(
    options.entityType,
    normalizedSlug,
    options.apiKey,
  );
  if (id === null) {
    return null;
  }

  const entity = await options.findById(id, options.apiKey);
  if (!entity) {
    await options.entityIndex.invalidateEntity(options.entityType, id);
    return null;
  }

  return entity;
}

export interface IdOrSlugLookupOptions<T> {
  idOrSlug: string;
  entityLabel: string;
  apiKey: string;
  findById: (id: number, apiKey: string) => Promise<T | null>;
  findBySlug: (slug: string, apiKey: string) => Promise<T | null>;
}

/**
 * Resolves either a numeric ID or lowercase slug path segment, throwing 404 when absent.
 */
export async function getEntityByIdOrSlugOrThrow<T>(
  options: IdOrSlugLookupOptions<T>,
): Promise<T> {
  const parsed = parseIdOrSlug(options.idOrSlug);
  let entity: T | null;

  if (parsed.kind === 'id') {
    entity = await options.findById(parsed.id, options.apiKey);
    if (!entity) {
      entity = await options.findBySlug(
        options.idOrSlug.trim().toLowerCase(),
        options.apiKey,
      );
    }
  } else {
    entity = await options.findBySlug(parsed.slug, options.apiKey);
  }

  if (!entity) {
    throw new NotFoundException(
      `${options.entityLabel} "${options.idOrSlug}" was not found.`,
    );
  }
  return entity;
}
