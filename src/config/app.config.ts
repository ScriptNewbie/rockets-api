import { ConfigService } from '@nestjs/config';
import { z } from 'zod';

const booleanEnvSchema = z
  .union([z.boolean(), z.enum(['true', 'false', '1', '0'])])
  .transform((value) => value === true || value === 'true' || value === '1');

const trustProxyEnvSchema = z
  .union([z.boolean(), z.number(), z.string()])
  .optional()
  .transform((value): boolean | number | string => {
    if (value === undefined) {
      return false;
    }
    if (typeof value === 'boolean' || typeof value === 'number') {
      return value;
    }
    const trimmed = value.trim();
    if (!trimmed || trimmed === 'false' || trimmed === '0') {
      return false;
    }
    if (trimmed === 'true') {
      return true;
    }
    if (/^\d+$/.test(trimmed)) {
      return Number.parseInt(trimmed, 10);
    }
    return trimmed;
  });

export const appConfigSchema = z
  .object({
    port: z.coerce.number().int().min(1).max(65535).default(3000),
    upstreamBaseUrl: z
      .url()
      .default('https://fdo.rocketlaunch.live/json')
      .transform((url) => url.replace(/\/+$/, '')),
    databaseUrl: z.string().min(1).default('file:./data/index.sqlite'),
    upstreamTimeoutMs: z.coerce
      .number()
      .int()
      .min(100)
      .max(60000)
      .default(10000),
    entityIndexTtlMs: z.coerce.number().int().min(1000).default(21_600_000),
    launchUpcomingIndexTtlMs: z.coerce
      .number()
      .int()
      .min(1000)
      .default(900_000),
    launchBackfillTtlMs: z.coerce.number().int().min(1000).default(86_400_000),
    launchBackfillMaxPagesPerRequest: z.coerce
      .number()
      .int()
      .min(1)
      .max(100)
      .default(12),
    throttleTtlMs: z.coerce.number().int().min(1000).default(60_000),
    throttleLimit: z.coerce.number().int().min(1).default(120),
    throttleIpLimit: z.coerce.number().int().min(1).optional(),
    trustProxy: trustProxyEnvSchema,
    graphqlMaxDepth: z.coerce.number().int().min(1).max(30).default(6),
    graphqlMaxAliases: z.coerce.number().int().min(1).max(100).default(15),
    graphqlMaxComplexity: z.coerce
      .number()
      .int()
      .min(10)
      .max(5000)
      .default(150),
    graphqlMaxNestedLookups: z.coerce
      .number()
      .int()
      .min(1)
      .max(1000)
      .default(50),
    writeGraphqlSchema: booleanEnvSchema.default(false),
    enableDocs: booleanEnvSchema.optional(),
    enableGraphiql: booleanEnvSchema.optional(),
    enableGraphqlIntrospection: booleanEnvSchema.optional(),
    nodeEnv: z.string().default('development'),
  })
  .transform((config) => {
    const isProduction = config.nodeEnv === 'production';
    const enableGraphiql = config.enableGraphiql ?? !isProduction;
    return {
      ...config,
      throttleIpLimit: config.throttleIpLimit ?? config.throttleLimit * 2,
      enableDocs: config.enableDocs ?? !isProduction,
      enableGraphiql,
      // GraphiQL loads the schema via introspection, so enabling it without introspection
      // only yields INTROSPECTION_DISABLED errors. Follow GraphiQL unless set explicitly.
      enableGraphqlIntrospection:
        config.enableGraphqlIntrospection ?? enableGraphiql,
    };
  });

export type AppConfig = z.infer<typeof appConfigSchema>;

export const APP_CONFIG_KEY = 'app';

/**
 * Loads and validates runtime configuration from environment variables.
 * No upstream API key is loaded or stored here because keys are passed through per request.
 */
export function loadAppConfig(): { [APP_CONFIG_KEY]: AppConfig } {
  const parsed = appConfigSchema.parse({
    port: process.env.PORT,
    upstreamBaseUrl: process.env.UPSTREAM_BASE_URL,
    databaseUrl: process.env.DATABASE_URL,
    upstreamTimeoutMs: process.env.UPSTREAM_TIMEOUT_MS,
    entityIndexTtlMs: process.env.ENTITY_INDEX_TTL_MS,
    launchUpcomingIndexTtlMs: process.env.LAUNCH_UPCOMING_INDEX_TTL_MS,
    launchBackfillTtlMs: process.env.LAUNCH_BACKFILL_TTL_MS,
    launchBackfillMaxPagesPerRequest:
      process.env.LAUNCH_BACKFILL_MAX_PAGES_PER_REQUEST,
    throttleTtlMs: process.env.THROTTLE_TTL_MS,
    throttleLimit: process.env.THROTTLE_LIMIT,
    throttleIpLimit: process.env.THROTTLE_IP_LIMIT?.trim() || undefined,
    trustProxy: process.env.TRUST_PROXY,
    graphqlMaxDepth: process.env.GRAPHQL_MAX_DEPTH,
    graphqlMaxAliases: process.env.GRAPHQL_MAX_ALIASES,
    graphqlMaxComplexity: process.env.GRAPHQL_MAX_COMPLEXITY,
    graphqlMaxNestedLookups: process.env.GRAPHQL_MAX_NESTED_LOOKUPS,
    writeGraphqlSchema: process.env.WRITE_GRAPHQL_SCHEMA,
    enableDocs: process.env.ENABLE_DOCS?.trim() || undefined,
    enableGraphiql: process.env.ENABLE_GRAPHIQL?.trim() || undefined,
    enableGraphqlIntrospection:
      process.env.ENABLE_GRAPHQL_INTROSPECTION?.trim() || undefined,
    nodeEnv: process.env.NODE_ENV,
  });

  return { [APP_CONFIG_KEY]: parsed };
}

/**
 * Reads the validated application configuration from NestJS ConfigService.
 */
export function getAppConfig(configService: ConfigService): AppConfig {
  return configService.getOrThrow<AppConfig>(APP_CONFIG_KEY);
}
