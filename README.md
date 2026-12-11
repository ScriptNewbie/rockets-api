# Rockets API

Clean REST (`/v1`) and GraphQL (`/graphql`) abstraction layer over the [RocketLaunch.Live API](https://www.rocketlaunch.live/api), built with NestJS 12, TypeScript, Zod (`StandardSchemaValidationPipe`), OpenAPI (`@nestjs/swagger`), Apollo GraphQL, `@nestjs/resilience`, and Drizzle ORM (`@nestjs/drizzle` + `@libsql/client`).

> **Attribution:** Data by RocketLaunch.Live. Every REST and GraphQL HTTP response sets the `X-Data-Attribution: Data by RocketLaunch.Live` header, and REST responses plus GraphQL paginated connections also include `"attribution": "Data by RocketLaunch.Live"` in the JSON payload.

---

## Why This Wrapper Exists

RocketLaunch.Live's raw JSON API has several sharp edges and missing query capabilities that make direct consumption fragile:

| Upstream Quirk / Blind Spot | How Rockets API Solves It |
| --- | --- |
| Non-launch endpoints return `200 OK` JSON on missing auth and `404` **HTML** on an invalid key; `/launches` returns `401` | Normalizes all missing/rejected auth failures into proper HTTP `401 Unauthorized` (REST) and `UNAUTHENTICATED` (GraphQL) |
| `/launches` wraps responses in `{ "response": { ... } }` when `Accept: application/json` is sent, while other endpoints do not; 6 of 7 endpoints send `Content-Type: text/html` for JSON | Transparently unwraps `{ response }` envelopes and parses text bodies regardless of mismatched `Content-Type` headers |
| `GET /launches?id=<id>` ignores `id` and returns all launches since 1958 | Resolves numeric launch IDs to canonical slugs via a lightweight SQLite index + resumable backfill, then queries live data |
| `/vehicles`, `/locations`, `/pads`, and `/tags` do not support `?slug=` filtering (even when returning slugs) | Indexes `(entity_type, id <-> slug)` mappings in SQLite and translates slug queries into upstream `?id=` lookups |
| `vehicles` lacks `slug`; `locations` has a `"latitute"` typo, empty string coords, and missing US state codes; `pads` has duplicate names | Normalizes slugs, fixes `"latitute"`, parses coordinates/UTC offsets/temperatures (F & C)/wind speeds (mph & kph), enriches US state codes, and disambiguates colliding pad slugs |
| Unauthenticated/invalid upstream parameter errors return `200` with `{ "errors": [...] }` | Rejects invalid parameters up front with strict Zod validation (`400` / `BAD_USER_INPUT`) and surfaces upstream errors consistently |
| Older YouTube `media` entries omit `media_url` and expose `youtube_vidid` instead | Synthesizes canonical `url` and `platform` (`YOUTUBE`, `X`, `BILIBILI`, `OTHER`) for every media item |

---

## Architecture: Passthrough Auth & Lightweight Identifier Index

- **Zero API key storage:** This service never configures or stores a RocketLaunch.Live API key. Every incoming REST or GraphQL request must provide its own RocketLaunch.Live API key, which is forwarded directly upstream.
- **No full data mirroring:** Launch schedules, weather, media, descriptions, and entity payloads are always fetched live from RocketLaunch.Live on demand.
- **Lightweight SQLite index (`@nestjs/drizzle`):** A small local SQLite database (`DATABASE_URL`, default `file:./data/index.sqlite`) stores **only**:
  1. `entity_slugs`: `(entity_type, entity_id, slug, canonical_name, slug_source)` — passively populated as live responses flow through and lazily synced on slug misses.
  2. `launch_index`: `(id, slug, cospar_id, sort_timestamp)` — passively indexed from launch queries, with a 1-shot search shortcut for `Mission.launch` and a resumable historical backfill when resolving an uncached numeric launch ID.
  3. `index_sync_state`: TTL and pagination cursor metadata to prevent redundant upstream scans and deduplicate concurrent syncs.

---

## Quick Start

### 1. Install dependencies

```bash
bun install
```

### 2. Configure environment (optional)

Copy `.env.example` to `.env` if you want to customize ports, timeouts, or index TTLs:

```bash
cp .env.example .env
```

Available settings (see [`.env.example`](file:///Users/marcin/Programowanie/rockets-api/.env.example)):

- `PORT` (default `3000`)
- `UPSTREAM_BASE_URL` (default `https://fdo.rocketlaunch.live/json`)
- `DATABASE_URL` (default `file:./data/index.sqlite`)
- `UPSTREAM_TIMEOUT_MS` (default `10000`)
- `ENTITY_INDEX_TTL_MS` (default `21600000` / 6h)
- `LAUNCH_UPCOMING_INDEX_TTL_MS` (default `900000` / 15m)
- `LAUNCH_BACKFILL_TTL_MS` (default `86400000` / 24h)
- `LAUNCH_BACKFILL_MAX_PAGES_PER_REQUEST` (default `12`)
- `THROTTLE_TTL_MS` (default `60000` / 1m)
- `THROTTLE_LIMIT` (default `120` requests per TTL window per caller key or IP)
- `GRAPHQL_MAX_DEPTH` (default `6`)
- `GRAPHQL_MAX_ALIASES` (default `15`)
- `GRAPHQL_MAX_COMPLEXITY` (default `150`)
- `WRITE_GRAPHQL_SCHEMA` (default `false` so boot works on read-only filesystems; run `bun run build && bun run schema:generate` after schema changes)
- `ENABLE_DOCS` (default `true`)
- `ENABLE_GRAPHIQL` (default `true`)

### 3. Run the server

```bash
# Development (watch mode)
bun run start:dev

# Production build & start
bun run build
bun run start:prod
```

Interactive documentation is available once running:

- **Swagger UI:** `http://localhost:3000/docs`
- **OpenAPI JSON:** `http://localhost:3000/docs-json`
- **GraphQL & GraphiQL:** `http://localhost:3000/graphql`
- **Health check:** `http://localhost:3000/health`

---

## Authentication

Pass your RocketLaunch.Live API key on every request using either header (query-string keys are intentionally unsupported):

```http
Authorization: Bearer <your_rocketlaunch_live_api_key>
```

or

```http
X-API-Key: <your_rocketlaunch_live_api_key>
```

GraphQL schema introspection (`__schema`, `__type`) and `GET /health` + `/docs` do not require an API key.

---

## REST API (`v1`)

All collection endpoints accept `page` (`>= 1`) and `limit` (`1..25`, upstream cap) and return `{ data, pagination, attribution }`. Single-entity endpoints return `{ data, attribution }`.

| Endpoint | Description |
| --- | --- |
| `GET /health` | `@nestjs/terminus` health check verifying service & SQLite index status (`status: "ok"`, `info.database.status: "up"`, public & exempt from throttling) |
| `GET /v1/launches` | Query launches (`scope=upcoming\|past\|all`, `direction`, `afterDate`, `beforeDate`, `modifiedSince`, `cosparId`, `providerId`, `providerSlug`, `vehicleId`, `vehicleSlug`, `locationId`, `locationSlug`, `padId`, `padSlug`, `tagId`, `tagSlug`, `state`, `country`, `search`) |
| `GET /v1/launches/upcoming` | Shortcut for upcoming launches |
| `GET /v1/launches/past` | Shortcut for past launches (defaults to reverse chronological order) |
| `GET /v1/launches/cospar/:cosparId` | Lookup launch by COSPAR ID (e.g., `1958-001`) |
| `GET /v1/launches/:idOrSlug` | Lookup launch by numeric ID (via index) or canonical slug |
| `GET /v1/companies` | List launch providers (`name`, `country`, `active=true\|false`) |
| `GET /v1/companies/:idOrSlug` | Lookup company by ID or slug |
| `GET /v1/companies/:idOrSlug/vehicles` | List vehicles operated by a company |
| `GET /v1/companies/:idOrSlug/launches` | List launches for a company |
| `GET /v1/vehicles` | List vehicles (`name`, `companyId`, `companySlug`) |
| `GET /v1/vehicles/:idOrSlug` | Lookup vehicle by ID or slug |
| `GET /v1/vehicles/:idOrSlug/launches` | List launches for a vehicle |
| `GET /v1/locations` | List launch sites (`name`, `state`, `country`) |
| `GET /v1/locations/:idOrSlug` | Lookup location by ID or slug |
| `GET /v1/locations/:idOrSlug/pads` | List pads at a location |
| `GET /v1/locations/:idOrSlug/launches` | List launches from a location |
| `GET /v1/pads` | List launch pads (`name`, `state`, `country`, `locationId`, `locationSlug`) |
| `GET /v1/pads/:idOrSlug` | Lookup pad by ID or slug |
| `GET /v1/pads/:idOrSlug/launches` | List launches from a pad |
| `GET /v1/missions` | List payload missions (`name`) |
| `GET /v1/missions/:id` | Lookup mission by numeric ID |
| `GET /v1/tags` | List launch category tags (`search`) |
| `GET /v1/tags/:idOrSlug` | Lookup tag by ID or slug |
| `GET /v1/tags/:idOrSlug/launches` | List launches with a tag |

### Example REST requests

```bash
# Upcoming SpaceX Falcon 9 launches
curl -H "Authorization: Bearer $RLL_KEY" \
  "http://localhost:3000/v1/launches?providerSlug=spacex&vehicleSlug=falcon-9&limit=5"

# Lookup a launch by numeric ID (handled seamlessly despite broken upstream ?id=)
curl -H "X-API-Key: $RLL_KEY" \
  "http://localhost:3000/v1/launches/6338"

# Lookup a vehicle by slug (handled seamlessly despite missing upstream slug support)
curl -H "Authorization: Bearer $RLL_KEY" \
  "http://localhost:3000/v1/vehicles/falcon-9"
```

---

## GraphQL API (`/graphql`)

The code-first GraphQL schema (`src/schema.gql`) exposes unified types with per-request `DataLoader` batching, lazy hydration, and query validation rules enforcing maximum depth (`GRAPHQL_MAX_DEPTH`), aliases (`GRAPHQL_MAX_ALIASES`), and complexity (`GRAPHQL_MAX_COMPLEXITY`) while exempting schema introspection (`__schema`, `__type`, `__typename`):

- Selecting summary fields (`provider { id name slug }`, `vehicle { id name slug }`, `pad { id name location { id name slug } }`) inside `launches` executes **zero extra upstream calls**.
- Selecting enriched fields (`provider { active country { code name } }`, `location { coordinates { latitude longitude } utcOffset pads { id name } }`, `mission { launch { ... } }`) automatically batches and deduplicates lookups per request.
- Per-caller rate limiting (`@nestjs/throttler`) tracks hashed API keys (or normalized IPs before auth) and counts each GraphQL HTTP request once regardless of how many root or nested fields it resolves.

### Example GraphQL queries

```graphql
query UpcomingLaunches {
  launches(filter: { scope: UPCOMING, providerSlug: "spacex", limit: 5 }) {
    attribution
    pagination {
      page
      total
      hasNextPage
    }
    items {
      id
      slug
      name
      hasLaunched
      timing {
        t0
        sortDate
      }
      weather {
        condition
        temperatureC
        windSpeedKph
      }
      provider {
        id
        name
        slug
        active
        country {
          code
          name
        }
      }
      vehicle {
        id
        name
        slug
      }
      pad {
        id
        fullName
        location {
          name
          coordinates {
            latitude
            longitude
          }
        }
      }
    }
  }
}
```

```graphql
query EntityTraversal {
  vehicle(slug: "falcon-9") {
    id
    name
    company {
      name
      active
    }
    launches(filter: { scope: PAST, limit: 3 }) {
      items {
        id
        name
        result
      }
    }
  }
  mission(id: 10075) {
    id
    name
    launch {
      id
      slug
      url
    }
  }
}
```

---

## Deploy on Coolify

This repository includes a multi-stage [Dockerfile](file:///Users/marcin/Programowanie/rockets-api/Dockerfile) and [.dockerignore](file:///Users/marcin/Programowanie/rockets-api/.dockerignore) ready for Coolify deployment.

1. **Application / Build Settings**
   - **Build Pack:** `Dockerfile`
   - **Port Exposes:** `3000` (the server binds to `0.0.0.0:$PORT`)
2. **Persistent Storage (Recommended)**
   - Add a **Volume Mount** (Docker named volume — leave **Source Path** empty in Coolify) with **Destination Path:** `/app/data`.
   - Mount the `/app/data` **directory** (not a single file) so SQLite WAL sidecar files (`index.sqlite-wal`, `index.sqlite-shm`) are persisted cleanly alongside `index.sqlite`.
   - If you use a host bind mount instead of a named volume, ensure the host directory is writable by UID/GID `1000` (`node` user in `node:24-slim`), e.g. `chown -R 1000:1000 /path/on/host`.
   - Because the SQLite database only caches `id <-> slug` mappings and sync cursors, deleting or resetting the volume loses zero data—the index simply warms back up on subsequent requests.
3. **Healthcheck**
   - The `Dockerfile` includes a built-in `HEALTHCHECK` calling `GET /health` on `127.0.0.1:${PORT}` every 30s. If you configure Coolify's UI healthcheck, set **Path:** `/health` and **Port:** `3000`.
4. **Environment Variables**
   - Defaults baked into the image work out of the box:
     - `NODE_ENV=production`
     - `PORT=3000`
     - `DATABASE_URL=file:/app/data/index.sqlite`
   - Optional overrides: `ENABLE_DOCS` (`true`/`false`), `ENABLE_GRAPHIQL` (`true`/`false`), `UPSTREAM_TIMEOUT_MS`, `ENTITY_INDEX_TTL_MS`, `LAUNCH_UPCOMING_INDEX_TTL_MS`, `LAUNCH_BACKFILL_TTL_MS`, `LAUNCH_BACKFILL_MAX_PAGES_PER_REQUEST`, `THROTTLE_TTL_MS`, `THROTTLE_LIMIT`, `GRAPHQL_MAX_DEPTH`, `GRAPHQL_MAX_ALIASES`, `GRAPHQL_MAX_COMPLEXITY`.
   - `WRITE_GRAPHQL_SCHEMA` defaults to `false`, so container filesystems remain read-only at runtime.
   - **Do not configure an upstream API key env var**—consumers pass their own RocketLaunch.Live API key per request via `Authorization: Bearer` or `X-API-Key`.
5. **Replicas / Scaling**
   - Keep **1 replica** while using local SQLite (`file:/app/data/index.sqlite`), since SQLite is single-writer per file.

---

## Testing & Verification

```bash
# Type-check & build
bun run build

# Lint (oxlint --type-aware)
bun run lint

# Unit tests (Vitest)
bun run test

# End-to-end tests (REST + GraphQL against in-process upstream simulator)
bun run test:e2e
```
