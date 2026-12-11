import {
  Args,
  Context,
  Int,
  Parent,
  Query,
  ResolveField,
  Resolver,
} from '@nestjs/graphql';
import { ApiKey } from '../../auth/api-key.decorator.js';
import type { CompanySummary, Vehicle } from '../../domain/models.js';
import { LaunchesService } from '../../modules/launches/launches.service.js';
import { VehiclesService } from '../../modules/vehicles/vehicles.service.js';
import type { GraphQLContext } from '../graphql.context.js';
import {
  assertExactlyOneLookup,
  gqlNonEmptySlugSchema,
  gqlPositiveIdSchema,
  gqlVehiclesFilterSchema,
  parseGraphqlInput,
  parseLaunchesFilterInput,
} from '../graphql.validation.js';
import {
  CompanyModel,
  PaginatedLaunchesModel,
  PaginatedVehiclesModel,
  VehicleModel,
} from '../types/entities.types.js';
import {
  LaunchesFilterInput,
  VehiclesFilterInput,
} from '../types/inputs.types.js';

@Resolver(() => VehicleModel)
export class VehiclesResolver {
  constructor(
    private readonly vehiclesService: VehiclesService,
    private readonly launchesService: LaunchesService,
  ) {}

  @Query(() => PaginatedVehiclesModel, {
    description: 'List launch vehicles.',
  })
  vehicles(
    @Args('filter', { type: () => VehiclesFilterInput, nullable: true })
    filter: VehiclesFilterInput | undefined,
    @ApiKey() apiKey: string,
  ) {
    const parsed = parseGraphqlInput(gqlVehiclesFilterSchema, filter ?? {});
    return this.vehiclesService.findAll(parsed, apiKey);
  }

  @Query(() => VehicleModel, {
    nullable: true,
    description: 'Fetch a single vehicle by id or slug.',
  })
  vehicle(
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
      return this.vehiclesService.findById(
        parseGraphqlInput(gqlPositiveIdSchema, id),
        apiKey,
      );
    }
    return this.vehiclesService.findBySlug(
      parseGraphqlInput(gqlNonEmptySlugSchema, slug),
      apiKey,
    );
  }

  @ResolveField(() => CompanyModel, { nullable: true })
  async company(
    @Parent() vehicle: Vehicle,
    @Context() ctx: GraphQLContext,
  ): Promise<CompanySummary | null> {
    if (vehicle.company) {
      return vehicle.company;
    }
    if (vehicle.companyId) {
      return ctx.loaders.companyById.load(vehicle.companyId);
    }
    return null;
  }

  @ResolveField(() => PaginatedLaunchesModel, {
    nullable: true,
    description:
      'Null (with an error) when this nested list cannot be fetched, e.g. once the request exceeds its upstream call budget.',
  })
  launches(
    @Parent() vehicle: Vehicle,
    @Args('filter', { type: () => LaunchesFilterInput, nullable: true })
    filter: LaunchesFilterInput | undefined,
    @ApiKey() apiKey: string,
  ) {
    const parsed = parseLaunchesFilterInput(filter);
    return this.launchesService.findAll(
      { ...parsed, vehicleId: vehicle.id },
      apiKey,
    );
  }
}
