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
import { padsQuerySchema, type PadsQuery } from '../pads/pads.schemas.js';
import { PadsService } from '../pads/pads.service.js';
import {
  locationsQuerySchema,
  type LocationsQuery,
} from './locations.schemas.js';
import { LocationsService } from './locations.service.js';

@ApiTags('Locations')
@ApiBearerAuth()
@ApiSecurity('api-key')
@Controller('v1/locations')
export class LocationsController {
  constructor(
    private readonly locationsService: LocationsService,
    private readonly padsService: PadsService,
    private readonly launchesService: LaunchesService,
  ) {}

  @Get()
  @ApiOperation({
    summary: 'List launch sites and spaceport locations',
    description:
      'Normalizes coordinates (fixing the upstream latitute typo), UTC offsets, US state codes, and location slugs.',
  })
  @ApiResponse({ status: 200, description: 'Paginated list of locations.' })
  async findAll(
    @Query({ schema: locationsQuerySchema }) query: LocationsQuery,
    @ApiKey() apiKey: string,
  ) {
    const result = await this.locationsService.findAll(query, apiKey);
    return toRestCollection(result);
  }

  @Get(':idOrSlug')
  @ApiOperation({ summary: 'Get a single location by ID or slug' })
  @ApiParam({ name: 'idOrSlug', example: 'vandenberg-sfb' })
  @ApiResponse({ status: 200, description: 'Matching location.' })
  @ApiResponse({ status: 404, description: 'Location not found.' })
  async findOne(
    @Param('idOrSlug', { schema: idOrSlugParamSchema }) idOrSlug: string,
    @ApiKey() apiKey: string,
  ) {
    const location = await this.locationsService.getByIdOrSlugOrThrow(
      idOrSlug,
      apiKey,
    );
    return toRestItem(location);
  }

  @Get(':idOrSlug/pads')
  @ApiOperation({ summary: 'List launch pads at a specific location' })
  @ApiParam({ name: 'idOrSlug', example: 'vandenberg-sfb' })
  @ApiResponse({ status: 200, description: 'Paginated pads at location.' })
  @ApiResponse({ status: 404, description: 'Location not found.' })
  async findPads(
    @Param('idOrSlug', { schema: idOrSlugParamSchema }) idOrSlug: string,
    @Query({ schema: padsQuerySchema }) query: PadsQuery,
    @ApiKey() apiKey: string,
  ) {
    const location = await this.locationsService.getByIdOrSlugOrThrow(
      idOrSlug,
      apiKey,
    );
    const result = await this.padsService.findAll(
      { ...query, locationId: location.id },
      apiKey,
    );
    return toRestCollection(result);
  }

  @Get(':idOrSlug/launches')
  @ApiOperation({ summary: 'List launches from a specific location' })
  @ApiParam({ name: 'idOrSlug', example: 'vandenberg-sfb' })
  @ApiResponse({ status: 200, description: 'Paginated launches at location.' })
  @ApiResponse({ status: 404, description: 'Location not found.' })
  async findLaunches(
    @Param('idOrSlug', { schema: idOrSlugParamSchema }) idOrSlug: string,
    @Query({ schema: launchesQuerySchema }) query: LaunchesQuery,
    @ApiKey() apiKey: string,
  ) {
    const location = await this.locationsService.getByIdOrSlugOrThrow(
      idOrSlug,
      apiKey,
    );
    const result = await this.launchesService.findAll(
      { ...query, locationId: location.id },
      apiKey,
    );
    return toRestCollection(result);
  }
}
