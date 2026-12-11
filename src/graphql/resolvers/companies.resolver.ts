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
import type { CompanySummary } from '../../domain/models.js';
import { slugify } from '../../domain/slugify.js';
import { CompaniesService } from '../../modules/companies/companies.service.js';
import { LaunchesService } from '../../modules/launches/launches.service.js';
import { VehiclesService } from '../../modules/vehicles/vehicles.service.js';
import type { GraphQLContext } from '../graphql.context.js';
import {
  assertExactlyOneLookup,
  gqlCompaniesFilterSchema,
  gqlNonEmptySlugSchema,
  gqlPaginationSchema,
  gqlPositiveIdSchema,
  parseGraphqlInput,
  parseLaunchesFilterInput,
} from '../graphql.validation.js';
import { CountryModel } from '../types/common.types.js';
import {
  CompanyModel,
  PaginatedCompaniesModel,
  PaginatedLaunchesModel,
  PaginatedVehiclesModel,
} from '../types/entities.types.js';
import {
  CompaniesFilterInput,
  LaunchesFilterInput,
} from '../types/inputs.types.js';

@Resolver(() => CompanyModel)
export class CompaniesResolver {
  constructor(
    private readonly companiesService: CompaniesService,
    private readonly vehiclesService: VehiclesService,
    private readonly launchesService: LaunchesService,
  ) {}

  @Query(() => PaginatedCompaniesModel, {
    description: 'List aerospace launch provider companies.',
  })
  companies(
    @Args('filter', { type: () => CompaniesFilterInput, nullable: true })
    filter: CompaniesFilterInput | undefined,
    @ApiKey() apiKey: string,
  ) {
    const parsed = parseGraphqlInput(gqlCompaniesFilterSchema, filter ?? {});
    return this.companiesService.findAll(parsed, apiKey);
  }

  @Query(() => CompanyModel, {
    nullable: true,
    description: 'Fetch a single company by id or slug.',
  })
  company(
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
      return this.companiesService.findById(
        parseGraphqlInput(gqlPositiveIdSchema, id),
        apiKey,
      );
    }
    return this.companiesService.findBySlug(
      parseGraphqlInput(gqlNonEmptySlugSchema, slug),
      apiKey,
    );
  }

  @ResolveField(() => String)
  async slug(
    @Parent() company: CompanySummary,
    @Context() ctx: GraphQLContext,
  ): Promise<string> {
    if (company.slug) {
      return company.slug;
    }
    const hydrated = await ctx.loaders.companyById.load(company.id);
    return hydrated?.slug ?? slugify(company.name);
  }

  @ResolveField(() => Boolean, { nullable: true })
  async active(
    @Parent() company: CompanySummary,
    @Context() ctx: GraphQLContext,
  ): Promise<boolean | null> {
    if (typeof company.active === 'boolean') {
      return company.active;
    }
    const hydrated = await ctx.loaders.companyById.load(company.id);
    return hydrated?.active ?? null;
  }

  @ResolveField(() => CountryModel, { nullable: true })
  async country(
    @Parent() company: CompanySummary,
    @Context() ctx: GraphQLContext,
  ): Promise<CountryModel | null> {
    if (company.country !== undefined) {
      return company.country;
    }
    const hydrated = await ctx.loaders.companyById.load(company.id);
    return hydrated?.country ?? null;
  }

  @ResolveField(() => PaginatedVehiclesModel, {
    nullable: true,
    description:
      'Null (with an error) when this nested list cannot be fetched, e.g. once the request exceeds its upstream call budget.',
  })
  vehicles(
    @Parent() company: CompanySummary,
    @Args('page', { type: () => Int, nullable: true })
    page: number | undefined,
    @Args('limit', { type: () => Int, nullable: true })
    limit: number | undefined,
    @ApiKey() apiKey: string,
  ) {
    const pagination = parseGraphqlInput(gqlPaginationSchema, {
      ...(page !== undefined ? { page } : {}),
      ...(limit !== undefined ? { limit } : {}),
    });
    return this.vehiclesService.findAll(
      { ...pagination, companyId: company.id },
      apiKey,
    );
  }

  @ResolveField(() => PaginatedLaunchesModel, {
    nullable: true,
    description:
      'Null (with an error) when this nested list cannot be fetched, e.g. once the request exceeds its upstream call budget.',
  })
  launches(
    @Parent() company: CompanySummary,
    @Args('filter', { type: () => LaunchesFilterInput, nullable: true })
    filter: LaunchesFilterInput | undefined,
    @ApiKey() apiKey: string,
  ) {
    const parsed = parseLaunchesFilterInput(filter);
    return this.launchesService.findAll(
      { ...parsed, providerId: company.id },
      apiKey,
    );
  }
}
