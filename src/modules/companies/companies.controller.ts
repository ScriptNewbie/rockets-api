import { Controller, Get, Param, Query } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiSecurity,
  ApiTags,
} from '@nestjs/swagger';
import { ApiKey } from '../../auth/api-key.decorator.js';
import {
  idOrSlugParamSchema,
  parseBooleanQuery,
} from '../../common/query.schemas.js';
import { toRestCollection, toRestItem } from '../../common/rest.response.js';
import {
  launchesQuerySchema,
  type LaunchesQuery,
} from '../launches/launches.schemas.js';
import { LaunchesService } from '../launches/launches.service.js';
import {
  vehiclesQuerySchema,
  type VehiclesQuery,
} from '../vehicles/vehicles.schemas.js';
import { VehiclesService } from '../vehicles/vehicles.service.js';
import {
  companiesQuerySchema,
  type CompaniesQuery,
} from './companies.schemas.js';
import { CompaniesService } from './companies.service.js';

@ApiTags('Companies')
@ApiBearerAuth()
@ApiSecurity('api-key')
@Controller('v1/companies')
export class CompaniesController {
  constructor(
    private readonly companiesService: CompaniesService,
    private readonly vehiclesService: VehiclesService,
    private readonly launchesService: LaunchesService,
  ) {}

  @Get()
  @ApiOperation({
    summary: 'List launch providers and aerospace companies',
    description:
      'Normalizes the inverted upstream inactive flag into an intuitive boolean active filter.',
  })
  @ApiResponse({ status: 200, description: 'Paginated list of companies.' })
  async findAll(
    @Query({ schema: companiesQuerySchema }) query: CompaniesQuery,
    @ApiKey() apiKey: string,
  ) {
    const result = await this.companiesService.findAll(
      {
        page: query.page,
        limit: query.limit,
        name: query.name,
        country: query.country,
        active: parseBooleanQuery(query.active),
      },
      apiKey,
    );
    return toRestCollection(result);
  }

  @Get(':idOrSlug')
  @ApiOperation({ summary: 'Get a single company by ID or slug' })
  @ApiParam({ name: 'idOrSlug', example: 'spacex' })
  @ApiResponse({ status: 200, description: 'Matching company.' })
  @ApiResponse({ status: 404, description: 'Company not found.' })
  async findOne(
    @Param('idOrSlug', { schema: idOrSlugParamSchema }) idOrSlug: string,
    @ApiKey() apiKey: string,
  ) {
    const company = await this.companiesService.getByIdOrSlugOrThrow(
      idOrSlug,
      apiKey,
    );
    return toRestItem(company);
  }

  @Get(':idOrSlug/vehicles')
  @ApiOperation({ summary: 'List vehicles operated by a company' })
  @ApiParam({ name: 'idOrSlug', example: 'spacex' })
  @ApiResponse({ status: 200, description: 'Paginated vehicles for company.' })
  @ApiResponse({ status: 404, description: 'Company not found.' })
  async findVehicles(
    @Param('idOrSlug', { schema: idOrSlugParamSchema }) idOrSlug: string,
    @Query({ schema: vehiclesQuerySchema }) query: VehiclesQuery,
    @ApiKey() apiKey: string,
  ) {
    const company = await this.companiesService.getByIdOrSlugOrThrow(
      idOrSlug,
      apiKey,
    );
    const result = await this.vehiclesService.findAll(
      { ...query, companyId: company.id },
      apiKey,
    );
    return toRestCollection(result);
  }

  @Get(':idOrSlug/launches')
  @ApiOperation({ summary: 'List launches operated by a company' })
  @ApiParam({ name: 'idOrSlug', example: 'spacex' })
  @ApiResponse({ status: 200, description: 'Paginated launches for company.' })
  @ApiResponse({ status: 404, description: 'Company not found.' })
  async findLaunches(
    @Param('idOrSlug', { schema: idOrSlugParamSchema }) idOrSlug: string,
    @Query({ schema: launchesQuerySchema }) query: LaunchesQuery,
    @ApiKey() apiKey: string,
  ) {
    const company = await this.companiesService.getByIdOrSlugOrThrow(
      idOrSlug,
      apiKey,
    );
    const result = await this.launchesService.findAll(
      { ...query, providerId: company.id },
      apiKey,
    );
    return toRestCollection(result);
  }
}
