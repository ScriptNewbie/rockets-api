import { Args, Int, Query, Resolver } from '@nestjs/graphql';
import { ApiKey } from '../../auth/api-key.decorator.js';
import { cosparParamSchema } from '../../common/query.schemas.js';
import { LaunchesService } from '../../modules/launches/launches.service.js';
import {
  assertExactlyOneLookup,
  gqlNonEmptySlugSchema,
  gqlPositiveIdSchema,
  parseGraphqlInput,
  parseLaunchesFilterInput,
} from '../graphql.validation.js';
import { LaunchModel, PaginatedLaunchesModel } from '../types/entities.types.js';
import { LaunchesFilterInput } from '../types/inputs.types.js';

@Resolver(() => LaunchModel)
export class LaunchesResolver {
  constructor(private readonly launchesService: LaunchesService) {}

  @Query(() => PaginatedLaunchesModel, {
    description:
      'List rocket launches with clean filtering across time windows, entities, geography, and search.',
  })
  launches(
    @Args('filter', { type: () => LaunchesFilterInput, nullable: true })
    filter: LaunchesFilterInput | undefined,
    @ApiKey() apiKey: string,
  ) {
    return this.launchesService.findAll(parseLaunchesFilterInput(filter), apiKey);
  }

  @Query(() => LaunchModel, {
    nullable: true,
    description:
      'Fetch a single launch by exactly one of id, slug, or cosparId.',
  })
  launch(
    @Args('id', { type: () => Int, nullable: true }) id: number | undefined,
    @Args('slug', { type: () => String, nullable: true })
    slug: string | undefined,
    @Args('cosparId', { type: () => String, nullable: true })
    cosparId: string | undefined,
    @ApiKey() apiKey: string,
  ) {
    const provided = [
      id !== undefined,
      slug !== undefined,
      cosparId !== undefined,
    ].filter(Boolean).length;
    assertExactlyOneLookup(
      provided,
      'Provide exactly one of id, slug, or cosparId.',
    );

    if (id !== undefined) {
      const validId = parseGraphqlInput(gqlPositiveIdSchema, id);
      return this.launchesService.findById(validId, apiKey);
    }
    if (slug !== undefined) {
      const validSlug = parseGraphqlInput(gqlNonEmptySlugSchema, slug);
      return this.launchesService.findBySlug(validSlug, apiKey);
    }
    const validCospar = parseGraphqlInput(cosparParamSchema, cosparId);
    return this.launchesService.findByCosparId(validCospar, apiKey);
  }
}
