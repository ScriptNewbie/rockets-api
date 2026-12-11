import { Module } from '@nestjs/common';
import { UpstreamModule } from '../../upstream/upstream.module.js';
import { LaunchesModule } from '../launches/launches.module.js';
import { PadsController } from './pads.controller.js';
import { PadsService } from './pads.service.js';

@Module({
  imports: [UpstreamModule, LaunchesModule],
  controllers: [PadsController],
  providers: [PadsService],
  exports: [PadsService],
})
export class PadsModule {}
