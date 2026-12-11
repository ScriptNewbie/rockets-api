import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ResilienceModule } from '@nestjs/resilience';
import { ThrottlerModule } from '@nestjs/throttler';
import { ApiKeyGuard } from './auth/api-key.guard.js';
import { AppThrottlerGuard } from './auth/app-throttler.guard.js';
import { getAppConfig, loadAppConfig } from './config/app.config.js';
import { DatabaseModule } from './database/database.module.js';
import { IndexStoreModule } from './index-store/index-store.module.js';
import { CompaniesModule } from './modules/companies/companies.module.js';
import { HealthModule } from './modules/health/health.module.js';
import { LaunchesModule } from './modules/launches/launches.module.js';
import { LocationsModule } from './modules/locations/locations.module.js';
import { MissionsModule } from './modules/missions/missions.module.js';
import { PadsModule } from './modules/pads/pads.module.js';
import { TagsModule } from './modules/tags/tags.module.js';
import { VehiclesModule } from './modules/vehicles/vehicles.module.js';
import { RocketsGraphQLModule } from './graphql/graphql.module.js';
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
        const { throttleTtlMs, throttleLimit } = getAppConfig(configService);
        return {
          throttlers: [
            {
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
          presets: {
            rocketLaunchLive: {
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
            },
          },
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
    {
      provide: APP_GUARD,
      useClass: AppThrottlerGuard,
    },
    {
      provide: APP_GUARD,
      useClass: ApiKeyGuard,
    },
  ],
})
export class AppModule {}
