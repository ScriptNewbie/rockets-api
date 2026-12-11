import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Public } from '../../auth/public.decorator.js';
import { IndexRepository } from '../../index-store/index.repository.js';

@ApiTags('Health')
@Controller('health')
export class HealthController {
  constructor(private readonly indexRepository: IndexRepository) {}

  @Public()
  @Get()
  @ApiOperation({ summary: 'Check service and index database health' })
  @ApiResponse({ status: 200, description: 'Service is healthy.' })
  @ApiResponse({ status: 503, description: 'Index database check failed.' })
  async check() {
    const dbOk = await this.indexRepository.ping().catch(() => false);
    if (!dbOk) {
      throw new ServiceUnavailableException('Index database unavailable.');
    }

    return {
      status: 'ok',
      database: 'ok',
      timestamp: new Date().toISOString(),
    };
  }
}
