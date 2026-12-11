import {
  Args,
  Context,
  Float,
  Int,
  Parent,
  Query,
  ResolveField,
  Resolver,
} from '@nestjs/graphql';
import { ApiKey } from '../../auth/api-key.decorator.js';
import type { LocationSummary, PadRef } from '../../domain/models.js';
import { LaunchesService } from '../../modules/launches/launches.service.js';
import { LocationsService } from '../../modules/locations/locations.service.js';
import type { GraphQLContext } from '../graphql.context.js';
import {
  assertExactlyOneLookup,
  gqlLocationsFilterSchema,
  gqlNonEmptySlugSchema,
  gqlPositiveIdSchema,
  parseGraphqlInput,
  parseLaunchesFilterInput,
} from '../graphql.validation.js';
import { CoordinatesModel } from '../types/common.types.js';
import {
  LocationModel,
  PadRefModel,
  PaginatedLaunchesModel,
  PaginatedLocationsModel,
} from '../types/entities.types.js';
import {
  LaunchesFilterInput,
  LocationsFilterInput,
} from '../types/inputs.types.js';

@Resolver(() => LocationModel)
export class LocationsResolver {
  constructor(
    private readonly locationsService: LocationsService,
    private readonly launchesService: LaunchesService,
  ) {}

  @Query(() => PaginatedLocationsModel, {
    description: 'List spaceports and launch locations.',
  })
  locations(
    @Args('filter', { type: () => LocationsFilterInput, nullable: true })
    filter: LocationsFilterInput | undefined,
    @ApiKey() apiKey: string,
  ) {
    const parsed = parseGraphqlInput(gqlLocationsFilterSchema, filter ?? {});
    return this.locationsService.findAll(parsed, apiKey);
  }

  @Query(() => LocationModel, {
    nullable: true,
    description: 'Fetch a single location by id or slug.',
  })
  location(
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
      return this.locationsService.findById(
        parseGraphqlInput(gqlPositiveIdSchema, id),
        apiKey,
      );
    }
    return this.locationsService.findBySlug(
      parseGraphqlInput(gqlNonEmptySlugSchema, slug),
      apiKey,
    );
  }

  @ResolveField(() => CoordinatesModel, { nullable: true })
  async coordinates(
    @Parent() location: LocationSummary,
    @Context() ctx: GraphQLContext,
  ): Promise<CoordinatesModel | null> {
    if (location.coordinates !== undefined) {
      return location.coordinates;
    }
    const hydrated = await ctx.loaders.locationById.load(location.id);
    return hydrated?.coordinates ?? null;
  }

  @ResolveField(() => Float, { nullable: true })
  async utcOffset(
    @Parent() location: LocationSummary,
    @Context() ctx: GraphQLContext,
  ): Promise<number | null> {
    if (location.utcOffset !== undefined) {
      return location.utcOffset;
    }
    const hydrated = await ctx.loaders.locationById.load(location.id);
    return hydrated?.utcOffset ?? null;
  }

  @ResolveField(() => [PadRefModel])
  async pads(
    @Parent() location: LocationSummary,
    @Context() ctx: GraphQLContext,
  ): Promise<PadRef[]> {
    if (location.pads !== undefined) {
      return location.pads;
    }
    const hydrated = await ctx.loaders.locationById.load(location.id);
    return hydrated?.pads ?? [];
  }

  @ResolveField(() => PaginatedLaunchesModel, {
    nullable: true,
    description:
      'Null (with an error) when this nested list cannot be fetched, e.g. once the request exceeds its upstream call budget.',
  })
  launches(
    @Parent() location: LocationSummary,
    @Args('filter', { type: () => LaunchesFilterInput, nullable: true })
    filter: LaunchesFilterInput | undefined,
    @ApiKey() apiKey: string,
  ) {
    const parsed = parseLaunchesFilterInput(filter);
    return this.launchesService.findAll(
      { ...parsed, locationId: location.id },
      apiKey,
    );
  }
}
