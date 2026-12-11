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
import { idOrSlugParamSchema } from '../../common/query.schemas.js';
import { toRestCollection, toRestItem } from '../../common/rest.response.js';
import {
  launchesQuerySchema,
  type LaunchesQuery,
} from '../launches/launches.schemas.js';
import { LaunchesService } from '../launches/launches.service.js';
import { vehiclesQuerySchema, type VehiclesQuery } from './vehicles.schemas.js';
import { VehiclesService } from './vehicles.service.js';

@ApiTags('Vehicles')
@ApiBearerAuth()
@ApiSecurity('api-key')
@Controller('v1/vehicles')
export class VehiclesController {
  constructor(
    private readonly vehiclesService: VehiclesService,
    private readonly launchesService: LaunchesService,
  ) {}

  @Get()
  @ApiOperation({
    summary: 'List launch vehicles',
    description:
      'Supports filtering by name, companyId, or companySlug and enriches vehicles with canonical slugs.',
  })
  @ApiResponse({ status: 200, description: 'Paginated list of vehicles.' })
  async findAll(
    @Query({ schema: vehiclesQuerySchema }) query: VehiclesQuery,
    @ApiKey() apiKey: string,
  ) {
    const result = await this.vehiclesService.findAll(query, apiKey);
    return toRestCollection(result);
  }

  @Get(':idOrSlug')
  @ApiOperation({
    summary: 'Get a single vehicle by ID or slug',
    description:
      'Supports slug lookup (not natively supported by RocketLaunch.Live /vehicles) via the lightweight SQLite slug index.',
  })
  @ApiParam({ name: 'idOrSlug', example: 'falcon-9' })
  @ApiResponse({ status: 200, description: 'Matching vehicle.' })
  @ApiResponse({ status: 404, description: 'Vehicle not found.' })
  async findOne(
    @Param('idOrSlug', { schema: idOrSlugParamSchema }) idOrSlug: string,
    @ApiKey() apiKey: string,
  ) {
    const vehicle = await this.vehiclesService.getByIdOrSlugOrThrow(
      idOrSlug,
      apiKey,
    );
    return toRestItem(vehicle);
  }

  @Get(':idOrSlug/launches')
  @ApiOperation({ summary: 'List launches for a specific vehicle' })
  @ApiParam({ name: 'idOrSlug', example: 'falcon-9' })
  @ApiResponse({ status: 200, description: 'Paginated launches for vehicle.' })
  @ApiResponse({ status: 404, description: 'Vehicle not found.' })
  async findLaunches(
    @Param('idOrSlug', { schema: idOrSlugParamSchema }) idOrSlug: string,
    @Query({ schema: launchesQuerySchema }) query: LaunchesQuery,
    @ApiKey() apiKey: string,
  ) {
    const vehicle = await this.vehiclesService.getByIdOrSlugOrThrow(
      idOrSlug,
      apiKey,
    );
    const result = await this.launchesService.findAll(
      { ...query, vehicleId: vehicle.id },
      apiKey,
    );
    return toRestCollection(result);
  }
}
