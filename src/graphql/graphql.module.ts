import { join } from 'node:path';
import { unwrapResolverError } from '@apollo/server/errors';
import { ApolloDriver, type ApolloDriverConfig } from '@nestjs/apollo';
import { HttpException, HttpStatus, Logger, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { GraphQLModule } from '@nestjs/graphql';
import {
  BulkheadFullError,
  OutboundRateLimitError,
  RejectionError,
  ResilienceError,
  ResilienceTimeoutError,
} from '@nestjs/resilience';
import type { Request, Response } from 'express';
import type { GraphQLFormattedError } from 'graphql';
import type { AuthenticatedRequest } from '../auth/api-key.guard.js';
import { getAppConfig } from '../config/app.config.js';
import { CompaniesModule } from '../modules/companies/companies.module.js';
import { LaunchesModule } from '../modules/launches/launches.module.js';
import { LocationsModule } from '../modules/locations/locations.module.js';
import { MissionsModule } from '../modules/missions/missions.module.js';
import { PadsModule } from '../modules/pads/pads.module.js';
import { TagsModule } from '../modules/tags/tags.module.js';
import { VehiclesModule } from '../modules/vehicles/vehicles.module.js';
import { DataLoaderFactory } from './dataloaders.js';
import { CompaniesResolver } from './resolvers/companies.resolver.js';
import { LaunchesResolver } from './resolvers/launches.resolver.js';
import { LocationsResolver } from './resolvers/locations.resolver.js';
import { MissionsResolver } from './resolvers/missions.resolver.js';
import { PadsResolver } from './resolvers/pads.resolver.js';
import { TagsResolver } from './resolvers/tags.resolver.js';
import { VehiclesResolver } from './resolvers/vehicles.resolver.js';
import {
  createMaxAliasesRule,
  createMaxComplexityPlugin,
  createMaxDepthRule,
} from './validation-rules.js';

export const GRAPHQL_RESOLVERS = [
  LaunchesResolver,
  CompaniesResolver,
  VehiclesResolver,
  LocationsResolver,
  PadsResolver,
  MissionsResolver,
  TagsResolver,
] as const;

const STATUS_TO_GRAPHQL_CODE: Record<number, string> = {
  [HttpStatus.BAD_REQUEST]: 'BAD_USER_INPUT',
  [HttpStatus.UNAUTHORIZED]: 'UNAUTHENTICATED',
  [HttpStatus.FORBIDDEN]: 'FORBIDDEN',
  [HttpStatus.NOT_FOUND]: 'NOT_FOUND',
  [HttpStatus.TOO_MANY_REQUESTS]: 'RATE_LIMITED',
  [HttpStatus.BAD_GATEWAY]: 'UPSTREAM_ERROR',
  [HttpStatus.SERVICE_UNAVAILABLE]: 'SERVICE_UNAVAILABLE',
  [HttpStatus.GATEWAY_TIMEOUT]: 'TIMEOUT',
};

const SAFE_GRAPHQL_ERROR_CODES = new Set([
  'BAD_USER_INPUT',
  'GRAPHQL_PARSE_FAILED',
  'GRAPHQL_VALIDATION_FAILED',
  // Apollo client-protocol errors: clients must see these to recover (e.g. APQ re-sends the
  // full query on PERSISTED_QUERY_NOT_FOUND), and they are not server faults worth logging.
  'PERSISTED_QUERY_NOT_FOUND',
  'PERSISTED_QUERY_NOT_SUPPORTED',
  'OPERATION_RESOLUTION_FAILURE',
  'BAD_REQUEST',
  'UNAUTHENTICATED',
  'FORBIDDEN',
  'NOT_FOUND',
  'RATE_LIMITED',
  'TIMEOUT',
  'CIRCUIT_OPEN',
  'BULKHEAD_FULL',
  'OUTBOUND_RATE_LIMITED',
  'SERVICE_UNAVAILABLE',
  'UPSTREAM_ERROR',
  'UPSTREAM_INVALID_RESPONSE',
  'UPSTREAM_UNREACHABLE',
  'UPSTREAM_RATE_LIMITED',
  'INDEX_WARMING_UP',
  'UPSTREAM_CALL_LIMIT_EXCEEDED',
]);

function unwrapError(error: unknown): unknown {
  const unwrapped = unwrapResolverError(error);
  if (unwrapped !== error) {
    return unwrapped;
  }
  if (
    error instanceof Error &&
    'path' in error &&
    error.path != null &&
    'cause' in error &&
    error.cause != null
  ) {
    return error.cause;
  }
  return error;
}

const graphqlErrorLogger = new Logger('GraphQLErrors');

export function formatGraphQLError(
  formattedError: GraphQLFormattedError,
  error: unknown,
): GraphQLFormattedError {
  const unwrapped = unwrapError(error);
  const existingExtensions = { ...formattedError.extensions };
  delete existingExtensions.stacktrace;
  delete existingExtensions.originalError;

  if (unwrapped instanceof ResilienceError) {
    const isTimeout = unwrapped instanceof ResilienceTimeoutError;
    const httpStatus = isTimeout
      ? HttpStatus.GATEWAY_TIMEOUT
      : HttpStatus.SERVICE_UNAVAILABLE;
    let message = 'Service temporarily unavailable';
    if (isTimeout) {
      message = 'The operation timed out';
    } else if (unwrapped instanceof BulkheadFullError) {
      message = 'Server is at capacity';
    } else if (unwrapped instanceof OutboundRateLimitError) {
      message = 'Rate limit of a dependency exceeded';
    }

    const retryAfterFromError =
      unwrapped instanceof RejectionError &&
      typeof unwrapped.retryAfterMs === 'number' &&
      Number.isFinite(unwrapped.retryAfterMs)
        ? Math.max(1, Math.ceil(unwrapped.retryAfterMs / 1000))
        : undefined;
    const retryAfter =
      typeof existingExtensions.retryAfter === 'number'
        ? existingExtensions.retryAfter
        : retryAfterFromError;

    return {
      message,
      locations: formattedError.locations,
      path: formattedError.path,
      extensions: {
        ...existingExtensions,
        code: unwrapped.code,
        httpStatus,
        ...(retryAfter !== undefined ? { retryAfter } : {}),
      },
    };
  }

  if (unwrapped instanceof HttpException) {
    delete existingExtensions.status;
    const httpStatus = unwrapped.getStatus();
    const responseBody = unwrapped.getResponse();
    let message = unwrapped.message;
    let explicitCode: string | undefined;
    let retryAfter: number | undefined;

    if (typeof responseBody === 'string') {
      message = responseBody;
    } else if (responseBody && typeof responseBody === 'object') {
      const record = responseBody as Record<string, unknown>;
      if (Array.isArray(record.message)) {
        message = record.message.join('; ');
      } else if (typeof record.message === 'string') {
        message = record.message;
      }
      if (
        typeof record.code === 'string' &&
        SAFE_GRAPHQL_ERROR_CODES.has(record.code)
      ) {
        explicitCode = record.code;
      }
      if (
        typeof record.retryAfter === 'number' &&
        Number.isFinite(record.retryAfter)
      ) {
        retryAfter = record.retryAfter;
      }
    }

    return {
      message,
      locations: formattedError.locations,
      path: formattedError.path,
      extensions: {
        ...existingExtensions,
        code:
          explicitCode ??
          STATUS_TO_GRAPHQL_CODE[httpStatus] ??
          existingExtensions.code ??
          'INTERNAL_SERVER_ERROR',
        httpStatus,
        ...(retryAfter !== undefined ? { retryAfter } : {}),
      },
    };
  }

  const errorCode =
    typeof existingExtensions.code === 'string'
      ? existingExtensions.code
      : undefined;
  if (errorCode && SAFE_GRAPHQL_ERROR_CODES.has(errorCode)) {
    return {
      ...formattedError,
      extensions: existingExtensions,
    };
  }

  // The client only sees a generic message, so keep the real cause in server logs (as REST does).
  const pathLabel = formattedError.path?.join('.') ?? '<operation>';
  if (unwrapped instanceof Error) {
    graphqlErrorLogger.error(
      `Unhandled GraphQL error at ${pathLabel}: ${unwrapped.message}`,
      unwrapped.stack,
    );
  } else {
    graphqlErrorLogger.error(
      `Unhandled GraphQL error at ${pathLabel}: ${formattedError.message}`,
    );
  }

  return {
    message: 'Internal server error',
    locations: formattedError.locations,
    path: formattedError.path,
    extensions: {
      code: 'INTERNAL_SERVER_ERROR',
    },
  };
}

@Module({
  imports: [
    LaunchesModule,
    CompaniesModule,
    VehiclesModule,
    LocationsModule,
    PadsModule,
    MissionsModule,
    TagsModule,
  ],
  providers: [DataLoaderFactory],
  exports: [DataLoaderFactory],
})
class GraphQLLoadersModule {}

@Module({
  imports: [
    LaunchesModule,
    CompaniesModule,
    VehiclesModule,
    LocationsModule,
    PadsModule,
    MissionsModule,
    TagsModule,
    GraphQLLoadersModule,
    GraphQLModule.forRootAsync<ApolloDriverConfig>({
      driver: ApolloDriver,
      imports: [GraphQLLoadersModule],
      inject: [ConfigService, DataLoaderFactory],
      useFactory: (
        configService: ConfigService,
        dataLoaderFactory: DataLoaderFactory,
      ): ApolloDriverConfig => {
        const {
          enableGraphiql,
          enableGraphqlIntrospection,
          writeGraphqlSchema,
          graphqlMaxDepth,
          graphqlMaxAliases,
          graphqlMaxComplexity,
        } = getAppConfig(configService);
        const shouldWriteSchema = writeGraphqlSchema && !process.env.VITEST;

        return {
          autoSchemaFile: shouldWriteSchema
            ? join(process.cwd(), 'src/schema.gql')
            : true,
          sortSchema: true,
          graphiql: enableGraphiql
            ? {
                isHeadersEditorEnabled: true,
                shouldPersistHeaders: false,
              }
            : false,
          introspection: enableGraphqlIntrospection,
          validationRules: [
            createMaxDepthRule(graphqlMaxDepth),
            createMaxAliasesRule(graphqlMaxAliases),
          ],
          plugins: [createMaxComplexityPlugin(graphqlMaxComplexity)],
          context: ({ req, res }: { req: Request; res: Response }) => ({
            req: req as unknown as AuthenticatedRequest,
            res,
            loaders: dataLoaderFactory.createForRequest(
              req as unknown as AuthenticatedRequest,
            ),
          }),
          formatError: formatGraphQLError,
        };
      },
    }),
  ],
  providers: [...GRAPHQL_RESOLVERS],
})
export class RocketsGraphQLModule {}
