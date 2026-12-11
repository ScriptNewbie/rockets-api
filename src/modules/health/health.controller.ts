import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { HealthCheck, HealthCheckService } from '@nestjs/terminus';
import { SkipThrottle } from '@nestjs/throttler';
import { Public } from '../../auth/public.decorator.js';
import { IndexDbHealthIndicator } from './index-db.health.js';

@ApiTags('Health')
@Public()
@SkipThrottle({ default: true, ip: true })
@Controller('health')
export class HealthController {
  constructor(
    private readonly health: HealthCheckService,
    private readonly indexDbHealth: IndexDbHealthIndicator,
  ) {}

  @Get()
  @HealthCheck()
  @ApiOperation({ summary: 'Service and SQLite identifier index health check' })
  check() {
    return this.health.check([() => this.indexDbHealth.isHealthy('database')]);
  }
}
