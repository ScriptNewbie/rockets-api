import {
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';

export type IndexedEntityType =
  | 'company'
  | 'vehicle'
  | 'location'
  | 'pad'
  | 'tag';

export type SlugSource = 'upstream' | 'generated';

export type SyncScope =
  | IndexedEntityType
  | 'launch_upcoming'
  | 'launch_backfill'
  | 'launch_backfill_refresh';

export const entitySlugs = sqliteTable(
  'entity_slugs',
  {
    entityType: text('entity_type').$type<IndexedEntityType>().notNull(),
    entityId: integer('entity_id').notNull(),
    slug: text('slug').notNull(),
    canonicalName: text('canonical_name').notNull(),
    slugSource: text('slug_source').$type<SlugSource>().notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.entityType, table.entityId] }),
    uniqueIndex('idx_entity_slugs_type_slug').on(table.entityType, table.slug),
  ],
);

export const launchIndex = sqliteTable(
  'launch_index',
  {
    id: integer('id').primaryKey(),
    slug: text('slug').notNull(),
    cosparId: text('cospar_id'),
    sortTimestamp: integer('sort_timestamp'),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [index('idx_launch_index_slug').on(table.slug)],
);

export const indexSyncState = sqliteTable('index_sync_state', {
  scope: text('scope').$type<SyncScope>().primaryKey(),
  lastSyncedAt: integer('last_synced_at').notNull(),
  nextPage: integer('next_page').notNull().default(1),
  totalPages: integer('total_pages'),
  complete: integer('complete').notNull().default(0),
  /** When the current multi-request run began; used as the modified_since watermark once it completes. */
  startedAt: integer('started_at'),
});

export type EntitySlugRow = typeof entitySlugs.$inferSelect;
export type LaunchIndexRow = typeof launchIndex.$inferSelect;
export type IndexSyncStateRow = typeof indexSyncState.$inferSelect;
