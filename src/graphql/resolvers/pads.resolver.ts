import {
  Args,
  Int,
  Parent,
  Query,
  ResolveField,
  Resolver,
} from '@nestjs/graphql';
import { ApiKey } from '../../auth/api-key.decorator.js';
import type { Pad } from '../../domain/models.js';
import { LaunchesService } from '../../modules/launches/launches.service.js';
import { PadsService } from '../../modules/pads/pads.service.js';
import {
  assertExactlyOneLookup,
  gqlNonEmptySlugSchema,
  gqlPadsFilterSchema,
  gqlPositiveIdSchema,
  parseGraphqlInput,
  parseLaunchesFilterInput,
} from '../graphql.validation.js';
import {
  PadModel,
  PaginatedLaunchesModel,
  PaginatedPadsModel,
} from '../types/entities.types.js';
import { LaunchesFilterInput, PadsFilterInput } from '../types/inputs.types.js';

@Resolver(() => PadModel)
export class PadsResolver {
  constructor(
    private readonly padsService: PadsService,
    private readonly launchesService: LaunchesService,
  ) {}

  @Query(() => PaginatedPadsModel, {
    description: 'List launch pads.',
  })
  pads(
    @Args('filter', { type: () => PadsFilterInput, nullable: true })
    filter: PadsFilterInput | undefined,
    @ApiKey() apiKey: string,
  ) {
    const parsed = parseGraphqlInput(gqlPadsFilterSchema, filter ?? {});
    return this.padsService.findAll(parsed, apiKey);
  }

  @Query(() => PadModel, {
    nullable: true,
    description: 'Fetch a single pad by id or slug.',
  })
  pad(
    @Args('id', { type: () => Int, nullable: true }) id: number | undefined,
    @Args('slug', { type: () => String, nullable: true })
    slug: string | undefined,
    @ApiKey() apiKey: string,
  ) {
    assertExactlyOneLookup(
      [id !== undefined, slug !== undefined].filter(Boolean).length,
      'Provide exactly one of id or slug.',
    );

    if (id !== undefined) {
      return this.padsService.findById(
        parseGraphqlInput(gqlPositiveIdSchema, id),
        apiKey,
      );
    }
    return this.padsService.findBySlug(
      parseGraphqlInput(gqlNonEmptySlugSchema, slug),
      apiKey,
    );
  }

  @ResolveField(() => PaginatedLaunchesModel, {
    nullable: true,
    description:
      'Null (with an error) when this nested list cannot be fetched, e.g. once the request exceeds its upstream call budget.',
  })
  launches(
    @Parent() pad: Pad,
    @Args('filter', { type: () => LaunchesFilterInput, nullable: true })
    filter: LaunchesFilterInput | undefined,
    @ApiKey() apiKey: string,
  ) {
    const parsed = parseLaunchesFilterInput(filter);
    return this.launchesService.findAll({ ...parsed, padId: pad.id }, apiKey);
  }
}
