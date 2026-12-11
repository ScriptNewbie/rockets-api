import {
  type MiddlewareConsumer,
  Module,
  type NestModule,
} from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ResilienceModule } from '@nestjs/resilience';
import { ThrottlerModule } from '@nestjs/throttler';
import { ApiKeyGuard } from './auth/api-key.guard.js';
import { AppThrottlerGuard } from './auth/app-throttler.guard.js';
import { GraphQLThrottleMiddleware } from './auth/graphql-throttle.middleware.js';
import { GraphQLUpstreamBudgetMiddleware } from './graphql/upstream-budget.middleware.js';
import { getAppConfig, loadAppConfig } from './config/app.config.js';
import { DatabaseModule } from './database/database.module.js';
import { RocketsGraphQLModule } from './graphql/graphql.module.js';
import { IndexStoreModule } from './index-store/index-store.module.js';
import { CompaniesModule } from './modules/companies/companies.module.js';
import { HealthModule } from './modules/health/health.module.js';
import { LaunchesModule } from './modules/launches/launches.module.js';
import { LocationsModule } from './modules/locations/locations.module.js';
import { MissionsModule } from './modules/missions/missions.module.js';
import { PadsModule } from './modules/pads/pads.module.js';
import { TagsModule } from './modules/tags/tags.module.js';
import { VehiclesModule } from './modules/vehicles/vehicles.module.js';
import { buildUpstreamResiliencePresets } from './upstream/rocket-launch.client.js';
import { UpstreamModule } from './upstream/upstream.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      load: [loadAppConfig],
    }),
    ThrottlerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => {
        const { throttleTtlMs, throttleLimit, throttleIpLimit } =
          getAppConfig(configService);
        return {
          throttlers: [
            {
              name: 'ip',
              ttl: throttleTtlMs,
              limit: throttleIpLimit,
            },
            {
              name: 'default',
              ttl: throttleTtlMs,
              limit: throttleLimit,
            },
          ],
        };
      },
    }),
    ResilienceModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => {
        const { upstreamTimeoutMs } = getAppConfig(configService);
        return {
          presets: buildUpstreamResiliencePresets({
            timeout: upstreamTimeoutMs,
            retry: {
              attempts: 2,
              backoff: { delay: '250ms', maxDelay: '1.5s' },
            },
            circuitBreaker: {
              failureRateThreshold: 50,
              minimumCalls: 10,
              openDuration: '30s',
            },
          }),
        };
      },
    }),
    DatabaseModule,
    IndexStoreModule,
    UpstreamModule,
    HealthModule,
    LaunchesModule,
    CompaniesModule,
    VehiclesModule,
    LocationsModule,
    PadsModule,
    MissionsModule,
    TagsModule,
    RocketsGraphQLModule,
  ],
  providers: [
    AppThrottlerGuard,
    GraphQLThrottleMiddleware,
    {
      provide: APP_GUARD,
      useExisting: AppThrottlerGuard,
    },
    {
      provide: APP_GUARD,
      useClass: ApiKeyGuard,
    },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    // Throttle first, then open the per-request upstream call budget for execution.
    consumer
      .apply(GraphQLThrottleMiddleware, GraphQLUpstreamBudgetMiddleware)
      .forRoutes('graphql');
  }
}
