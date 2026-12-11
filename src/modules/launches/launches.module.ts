import { Module } from '@nestjs/common';
import { UpstreamModule } from '../../upstream/upstream.module.js';
import { LaunchesController } from './launches.controller.js';
import { LaunchesService } from './launches.service.js';

@Module({
  imports: [UpstreamModule],
  controllers: [LaunchesController],
  providers: [LaunchesService],
  exports: [LaunchesService],
})
export class LaunchesModule {}
