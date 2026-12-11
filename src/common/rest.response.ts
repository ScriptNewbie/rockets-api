import { DATA_ATTRIBUTION } from './attribution.js';
import type { PaginatedResult, PaginationMeta } from '../domain/models.js';

export interface RestCollectionResponse<T> {
  data: T[];
  pagination: PaginationMeta;
  attribution: string;
}

export interface RestItemResponse<T> {
  data: T;
  attribution: string;
}

/**
 * Formats a paginated domain collection for REST v1 responses.
 */
export function toRestCollection<T>(
  result: PaginatedResult<T>,
): RestCollectionResponse<T> {
  return {
    data: result.items,
    pagination: result.pagination,
    attribution: result.attribution,
  };
}

/**
 * Formats a single domain entity for REST v1 responses.
 */
export function toRestItem<T>(item: T): RestItemResponse<T> {
  return {
    data: item,
    attribution: DATA_ATTRIBUTION,
  };
}

/**
 * Builds an empty paginated result when a resolved filter slug does not match any entity.
 */
export function emptyPaginatedResult<T>(
  page: number,
  limit: number,
): PaginatedResult<T> {
  const safePage = Math.max(1, page);
  return {
    items: [],
    pagination: {
      page: safePage,
      limit,
      count: 0,
      total: 0,
      totalPages: 1,
      hasNextPage: false,
      hasPreviousPage: safePage > 1,
    },
    attribution: DATA_ATTRIBUTION,
  };
}
