import { join } from 'node:path';
import { unwrapResolverError } from '@apollo/server/errors';
import { ApolloDriver, type ApolloDriverConfig } from '@nestjs/apollo';
import { HttpException, HttpStatus, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { GraphQLModule } from '@nestjs/graphql';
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
  createMaxComplexityRule,
  createMaxDepthRule,
} from './validation-rules.js';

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
  'BAD_REQUEST',
  'UNAUTHENTICATED',
  'FORBIDDEN',
  'NOT_FOUND',
  'RATE_LIMITED',
]);

export function formatGraphQLError(
  formattedError: GraphQLFormattedError,
  error: unknown,
): GraphQLFormattedError {
  const unwrapped = unwrapResolverError(error);
  const existingExtensions = { ...formattedError.extensions };
  delete existingExtensions.stacktrace;
  delete existingExtensions.originalError;

  if (unwrapped instanceof HttpException) {
    const httpStatus = unwrapped.getStatus();
    const responseBody = unwrapped.getResponse();
    let message = unwrapped.message;
    if (typeof responseBody === 'string') {
      message = responseBody;
    } else if (responseBody && typeof responseBody === 'object') {
      const record = responseBody as Record<string, unknown>;
      if (Array.isArray(record.message)) {
        message = record.message.join('; ');
      } else if (typeof record.message === 'string') {
        message = record.message;
      }
    }

    return {
      message,
      locations: formattedError.locations,
      path: formattedError.path,
      extensions: {
        ...existingExtensions,
        code:
          STATUS_TO_GRAPHQL_CODE[httpStatus] ??
          existingExtensions.code ??
          'INTERNAL_SERVER_ERROR',
        httpStatus,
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
          introspection: true,
          validationRules: [
            createMaxDepthRule(graphqlMaxDepth),
            createMaxAliasesRule(graphqlMaxAliases),
            createMaxComplexityRule(graphqlMaxComplexity),
          ],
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
  providers: [
    LaunchesResolver,
    CompaniesResolver,
    VehiclesResolver,
    LocationsResolver,
    PadsResolver,
    MissionsResolver,
    TagsResolver,
  ],
})
export class RocketsGraphQLModule {}
