import { InjectDrizzle } from '@nestjs/drizzle';
import { Injectable } from '@nestjs/common';
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { DrizzleDb } from '../database/database.module.js';
import {
  entitySlugs,
  indexSyncState,
  launchIndex,
  type IndexedEntityType,
  type IndexSyncStateRow,
  type SlugSource,
  type SyncScope,
} from '../database/schema.js';

export interface EntitySlugUpsert {
  entityType: IndexedEntityType;
  entityId: number;
  slug: string;
  canonicalName: string;
  slugSource: SlugSource;
  updatedAt?: number;
}

export interface LaunchIndexUpsert {
  id: number;
  slug: string;
  cosparId?: string | null;
  sortTimestamp?: number | null;
  updatedAt?: number;
}

export interface SyncStateUpsert {
  scope: SyncScope;
  lastSyncedAt: number;
  nextPage: number;
  totalPages: number | null;
  complete: boolean;
  startedAt?: number | null;
}

/**
 * Custom Drizzle repository storing only identifier mappings (id <-> slug) and sync cursors.
 * Full entity payloads are never mirrored here.
 */
@Injectable()
export class IndexRepository {
  private queue: Promise<void> = Promise.resolve();

  constructor(@InjectDrizzle() private readonly db: DrizzleDb) {}

  /**
   * Serializes every DB operation, reads included. Writes use transactions that span awaits,
   * and on a single-connection client (in-memory/embedded libsql) any read issued while a
   * transaction is open fails with TRANSACTION_ACTIVE. Index queries are tiny, so a single
   * queue costs nothing noticeable.
   */
  private runSerialized<T>(work: () => Promise<T>): Promise<T> {
    const run = this.queue.then(work, work);
    this.queue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  async findEntityIdBySlug(
    entityType: IndexedEntityType,
    slug: string,
  ): Promise<number | null> {
    const normalizedSlug = slug.trim().toLowerCase();
    if (!normalizedSlug) {
      return null;
    }

    const [row] = await this.runSerialized(() =>
      this.db
        .select({ entityId: entitySlugs.entityId })
        .from(entitySlugs)
        .where(
          and(
            eq(entitySlugs.entityType, entityType),
            eq(entitySlugs.slug, normalizedSlug),
          ),
        )
        .limit(1),
    );

    return row?.entityId ?? null;
  }

  async findEntitySlugById(
    entityType: IndexedEntityType,
    entityId: number,
  ): Promise<string | null> {
    const [row] = await this.runSerialized(() =>
      this.db
        .select({ slug: entitySlugs.slug })
        .from(entitySlugs)
        .where(
          and(
            eq(entitySlugs.entityType, entityType),
            eq(entitySlugs.entityId, entityId),
          ),
        )
        .limit(1),
    );

    return row?.slug ?? null;
  }

  async findEntitySlugsByIds(
    entityType: IndexedEntityType,
    entityIds: readonly number[],
  ): Promise<Map<number, string>> {
    const uniqueIds = [...new Set(entityIds)].filter(
      (id) => Number.isSafeInteger(id) && id > 0,
    );
    const result = new Map<number, string>();
    if (uniqueIds.length === 0) {
      return result;
    }

    const rows = await this.runSerialized(() =>
      this.db
        .select({ entityId: entitySlugs.entityId, slug: entitySlugs.slug })
        .from(entitySlugs)
        .where(
          and(
            eq(entitySlugs.entityType, entityType),
            inArray(entitySlugs.entityId, uniqueIds),
          ),
        ),
    );

    for (const row of rows) {
      result.set(row.entityId, row.slug);
    }
    return result;
  }

  async upsertEntitySlugs(entries: readonly EntitySlugUpsert[]): Promise<void> {
    if (entries.length === 0) {
      return;
    }

    const now = Date.now();
    const deduped = new Map<string, EntitySlugUpsert>();
    for (const entry of entries) {
      const normalizedSlug = entry.slug.trim().toLowerCase();
      if (!normalizedSlug || !Number.isSafeInteger(entry.entityId)) {
        continue;
      }

      const key = `${entry.entityType}:${entry.entityId}`;
      const existing = deduped.get(key);
      if (
        existing &&
        existing.slugSource === 'upstream' &&
        entry.slugSource === 'generated'
      ) {
        continue;
      }

      deduped.set(key, {
        ...entry,
        slug: normalizedSlug,
        updatedAt: entry.updatedAt ?? now,
      });
    }

    if (deduped.size === 0) {
      return;
    }

    return this.runSerialized(() =>
      this.db.transaction(async (tx) => {
        for (const entry of deduped.values()) {
          const [currentById] = await tx
            .select()
            .from(entitySlugs)
            .where(
              and(
                eq(entitySlugs.entityType, entry.entityType),
                eq(entitySlugs.entityId, entry.entityId),
              ),
            )
            .limit(1);

          // Preserve authoritative upstream slugs if an endpoint lacking native slugs proposes a generated one.
          let targetSlug =
            currentById?.slugSource === 'upstream' &&
            entry.slugSource === 'generated'
              ? currentById.slug
              : entry.slug;

          const targetSource: SlugSource =
            currentById?.slugSource === 'upstream' &&
            entry.slugSource === 'generated'
              ? 'upstream'
              : entry.slugSource;

          const [ownerOfSlug] = await tx
            .select()
            .from(entitySlugs)
            .where(
              and(
                eq(entitySlugs.entityType, entry.entityType),
                eq(entitySlugs.slug, targetSlug),
              ),
            )
            .limit(1);

          if (ownerOfSlug && ownerOfSlug.entityId !== entry.entityId) {
            if (
              targetSource === 'upstream' &&
              ownerOfSlug.slugSource === 'generated'
            ) {
              const relocatedSlug = await this.findAvailableSlug(
                tx,
                ownerOfSlug.entityType,
                `${ownerOfSlug.slug}-${ownerOfSlug.entityId}`,
                ownerOfSlug.entityId,
              );
              await tx
                .update(entitySlugs)
                .set({ slug: relocatedSlug, updatedAt: entry.updatedAt ?? now })
                .where(
                  and(
                    eq(entitySlugs.entityType, ownerOfSlug.entityType),
                    eq(entitySlugs.entityId, ownerOfSlug.entityId),
                  ),
                );
            } else {
              targetSlug = await this.findAvailableSlug(
                tx,
                entry.entityType,
                `${targetSlug}-${entry.entityId}`,
                entry.entityId,
              );
            }
          }

          await tx
            .insert(entitySlugs)
            .values({
              entityType: entry.entityType,
              entityId: entry.entityId,
              slug: targetSlug,
              canonicalName: entry.canonicalName,
              slugSource: targetSource,
              updatedAt: entry.updatedAt ?? now,
            })
            .onConflictDoUpdate({
              target: [entitySlugs.entityType, entitySlugs.entityId],
              set: {
                slug: targetSlug,
                canonicalName: entry.canonicalName,
                slugSource: targetSource,
                updatedAt: entry.updatedAt ?? now,
              },
            });
        }
      }),
    );
  }

  private async findAvailableSlug(
    tx: Pick<DrizzleDb, 'select'>,
    entityType: IndexedEntityType,
    baseSlug: string,
    entityId: number,
  ): Promise<string> {
    let candidate = baseSlug;
    let suffix = 1;
    while (true) {
      const [owner] = await tx
        .select({ entityId: entitySlugs.entityId })
        .from(entitySlugs)
        .where(
          and(
            eq(entitySlugs.entityType, entityType),
            eq(entitySlugs.slug, candidate),
          ),
        )
        .limit(1);

      if (!owner || owner.entityId === entityId) {
        return candidate;
      }

      suffix += 1;
      candidate = `${baseSlug}-${suffix}`;
    }
  }

  async deleteEntitySlug(
    entityType: IndexedEntityType,
    entityId: number,
  ): Promise<void> {
    await this.runSerialized(() =>
      this.db
        .delete(entitySlugs)
        .where(
          and(
            eq(entitySlugs.entityType, entityType),
            eq(entitySlugs.entityId, entityId),
          ),
        ),
    );
  }

  async findLaunchSlugById(id: number): Promise<string | null> {
    const [row] = await this.runSerialized(() =>
      this.db
        .select({ slug: launchIndex.slug })
        .from(launchIndex)
        .where(eq(launchIndex.id, id))
        .limit(1),
    );

    return row?.slug ?? null;
  }

  async upsertLaunchIndex(
    entries: readonly LaunchIndexUpsert[],
  ): Promise<void> {
    if (entries.length === 0) {
      return;
    }

    const now = Date.now();
    const deduped = new Map<number, LaunchIndexUpsert>();
    for (const entry of entries) {
      const slug = entry.slug.trim();
      if (!slug || !Number.isSafeInteger(entry.id)) {
        continue;
      }
      deduped.set(entry.id, {
        ...entry,
        slug,
        cosparId: entry.cosparId ?? null,
        sortTimestamp: entry.sortTimestamp ?? null,
        updatedAt: entry.updatedAt ?? now,
      });
    }

    if (deduped.size === 0) {
      return;
    }

    return this.runSerialized(() =>
      this.db.transaction(async (tx) => {
        for (const entry of deduped.values()) {
          await tx
            .insert(launchIndex)
            .values({
              id: entry.id,
              slug: entry.slug,
              cosparId: entry.cosparId ?? null,
              sortTimestamp: entry.sortTimestamp ?? null,
              updatedAt: entry.updatedAt ?? now,
            })
            .onConflictDoUpdate({
              target: launchIndex.id,
              set: {
                slug: entry.slug,
                cosparId: entry.cosparId ?? null,
                sortTimestamp: entry.sortTimestamp ?? null,
                updatedAt: entry.updatedAt ?? now,
              },
            });
        }
      }),
    );
  }

  async deleteLaunchIndex(id: number): Promise<void> {
    await this.runSerialized(() =>
      this.db.delete(launchIndex).where(eq(launchIndex.id, id)),
    );
  }

  async getSyncState(scope: SyncScope): Promise<{
    scope: SyncScope;
    lastSyncedAt: number;
    nextPage: number;
    totalPages: number | null;
    complete: boolean;
    startedAt: number | null;
  } | null> {
    const [row]: IndexSyncStateRow[] = await this.runSerialized(() =>
      this.db
        .select()
        .from(indexSyncState)
        .where(eq(indexSyncState.scope, scope))
        .limit(1),
    );

    if (!row) {
      return null;
    }

    return {
      scope: row.scope,
      lastSyncedAt: row.lastSyncedAt,
      nextPage: row.nextPage,
      totalPages: row.totalPages ?? null,
      complete: row.complete === 1,
      startedAt: row.startedAt ?? null,
    };
  }

  async upsertSyncState(state: SyncStateUpsert): Promise<void> {
    await this.runSerialized(() =>
      this.db
        .insert(indexSyncState)
        .values({
          scope: state.scope,
          lastSyncedAt: state.lastSyncedAt,
          nextPage: state.nextPage,
          totalPages: state.totalPages,
          complete: state.complete ? 1 : 0,
          startedAt: state.startedAt ?? null,
        })
        .onConflictDoUpdate({
          target: indexSyncState.scope,
          set: {
            lastSyncedAt: state.lastSyncedAt,
            nextPage: state.nextPage,
            totalPages: state.totalPages,
            complete: state.complete ? 1 : 0,
            startedAt: state.startedAt ?? null,
          },
        }),
    );
  }

  async ping(): Promise<boolean> {
    const rows = await this.runSerialized(() =>
      this.db.all<{ ok: number }>(sql`SELECT 1 AS ok`),
    );
    return rows.length > 0;
  }
}
