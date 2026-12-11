import { Injectable, Logger } from '@nestjs/common';
import {
  type HealthIndicatorResult,
  HealthIndicatorService,
} from '@nestjs/terminus';
import { IndexRepository } from '../../index-store/index.repository.js';

/**
 * Terminus health indicator checking connectivity to the local SQLite identifier index.
 */
@Injectable()
export class IndexDbHealthIndicator {
  private readonly logger = new Logger(IndexDbHealthIndicator.name);

  constructor(
    private readonly healthIndicatorService: HealthIndicatorService,
    private readonly indexRepository: IndexRepository,
  ) {}

  async isHealthy(key: string): Promise<HealthIndicatorResult> {
    const indicator = this.healthIndicatorService.check(key);
    try {
      const ok = await this.indexRepository.ping();
      if (!ok) {
        return indicator.down({ message: 'Index database unavailable' });
      }
      return indicator.up();
    } catch (error) {
      this.logger.error(
        'Index database health check failed',
        error instanceof Error ? error.stack : String(error),
      );
      return indicator.down({
        message: 'Index database unavailable',
      });
    }
  }
}
