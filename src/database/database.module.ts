import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { createClient, type Client } from '@libsql/client';
import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DrizzleModule } from '@nestjs/drizzle';
import { drizzle, type LibSQLDatabase } from 'drizzle-orm/libsql';
import { getAppConfig } from '../config/app.config.js';
import * as schema from './schema.js';

export type DrizzleDb = LibSQLDatabase<typeof schema>;

const INDEX_DDL = `
CREATE TABLE IF NOT EXISTS entity_slugs (
  entity_type TEXT NOT NULL,
  entity_id INTEGER NOT NULL,
  slug TEXT NOT NULL,
  canonical_name TEXT NOT NULL,
  slug_source TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (entity_type, entity_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_entity_slugs_type_slug
  ON entity_slugs (entity_type, slug);

CREATE TABLE IF NOT EXISTS launch_index (
  id INTEGER PRIMARY KEY,
  slug TEXT NOT NULL,
  cospar_id TEXT,
  sort_timestamp INTEGER,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_launch_index_slug
  ON launch_index (slug);

CREATE TABLE IF NOT EXISTS index_sync_state (
  scope TEXT PRIMARY KEY,
  last_synced_at INTEGER NOT NULL,
  next_page INTEGER NOT NULL DEFAULT 1,
  total_pages INTEGER,
  complete INTEGER NOT NULL DEFAULT 0,
  started_at INTEGER
);
`;

/**
 * Columns added after the initial schema shipped; applied idempotently to existing databases.
 */
const ADDED_COLUMNS: ReadonlyArray<{
  table: string;
  column: string;
  definition: string;
}> = [{ table: 'index_sync_state', column: 'started_at', definition: 'INTEGER' }];

function isFileBackedDatabase(databaseUrl?: string): boolean {
  if (
    !databaseUrl ||
    !databaseUrl.startsWith('file:') ||
    databaseUrl === 'file::memory:' ||
    databaseUrl.startsWith('file::memory:')
  ) {
    return false;
  }

  const rawPath = databaseUrl.slice('file:'.length).split('?')[0];
  return Boolean(rawPath && rawPath !== ':memory:');
}

function ensureFileDirectory(databaseUrl: string): void {
  if (!isFileBackedDatabase(databaseUrl)) {
    return;
  }

  const rawPath = databaseUrl.slice('file:'.length).split('?')[0];
  mkdirSync(dirname(rawPath), { recursive: true });
}

/**
 * Ensures all lightweight identifier index tables and indexes exist in SQLite.
 */
export async function initializeIndexSchema(
  client: Client,
  databaseUrl?: string,
): Promise<void> {
  await client.execute('PRAGMA busy_timeout = 5000');
  if (isFileBackedDatabase(databaseUrl)) {
    await client.execute('PRAGMA journal_mode = WAL');
  }
  await client.executeMultiple(INDEX_DDL);

  for (const { table, column, definition } of ADDED_COLUMNS) {
    const info = await client.execute(`PRAGMA table_info(${table})`);
    if (!info.rows.some((row) => row.name === column)) {
      await client.execute(
        `ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`,
      );
    }
  }
}

/**
 * Provides the global Drizzle libsql database for lightweight ID/slug indexing.
 */
@Global()
@Module({
  imports: [
    DrizzleModule.forRootAsync({
      inject: [ConfigService],
      useFactory: async (configService: ConfigService) => {
        const { databaseUrl } = getAppConfig(configService);
        ensureFileDirectory(databaseUrl);
        const client = createClient({ url: databaseUrl });
        await initializeIndexSchema(client, databaseUrl);
        return {
          db: drizzle(client, { schema }),
        };
      },
    }),
  ],
})
export class DatabaseModule {}
