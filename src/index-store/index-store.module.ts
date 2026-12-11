import { Global, Module } from '@nestjs/common';
import { UpstreamModule } from '../upstream/upstream.module.js';
import { EntityIndexService } from './entity-index.service.js';
import { IndexRepository } from './index.repository.js';

@Global()
@Module({
  imports: [UpstreamModule],
  providers: [IndexRepository, EntityIndexService],
  exports: [IndexRepository, EntityIndexService],
})
export class IndexStoreModule {}
