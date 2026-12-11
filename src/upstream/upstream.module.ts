import { Module } from '@nestjs/common';
import { RocketLaunchClient } from './rocket-launch.client.js';

@Module({
  providers: [RocketLaunchClient],
  exports: [RocketLaunchClient],
})
export class UpstreamModule {}
