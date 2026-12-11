import { Module } from '@nestjs/common';
import { TerminusModule } from '@nestjs/terminus';
import { HealthController } from './health.controller.js';
import { IndexDbHealthIndicator } from './index-db.health.js';

@Module({
  imports: [TerminusModule],
  providers: [IndexDbHealthIndicator],
  controllers: [HealthController],
})
export class HealthModule {}
