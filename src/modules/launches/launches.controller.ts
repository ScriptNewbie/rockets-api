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
  cosparParamSchema,
  idOrSlugParamSchema,
} from '../../common/query.schemas.js';
import { toRestCollection, toRestItem } from '../../common/rest.response.js';
import {
  fixedScopeLaunchesQuerySchema,
  launchesQuerySchema,
  type FixedScopeLaunchesQuery,
  type LaunchesQuery,
} from './launches.schemas.js';
import { LaunchesService } from './launches.service.js';

@ApiTags('Launches')
@ApiBearerAuth()
@ApiSecurity('api-key')
@Controller('v1/launches')
export class LaunchesController {
  constructor(private readonly launchesService: LaunchesService) {}

  @Get()
  @ApiOperation({
    summary: 'List rocket launches',
    description:
      'Queries launches with clean filtering by scope (upcoming/past/all), date bounds, provider/vehicle/location/pad/tag IDs or slugs, state/country, COSPAR ID, and full-text search.',
  })
  @ApiResponse({ status: 200, description: 'Paginated list of launches.' })
  @ApiResponse({ status: 400, description: 'Invalid query parameters.' })
  @ApiResponse({ status: 401, description: 'Missing or invalid API key.' })
  async findAll(
    @Query({ schema: launchesQuerySchema }) query: LaunchesQuery,
    @ApiKey() apiKey: string,
  ) {
    const result = await this.launchesService.findAll(query, apiKey);
    return toRestCollection(result);
  }

  @Get('upcoming')
  @ApiOperation({ summary: 'List upcoming rocket launches' })
  @ApiResponse({ status: 200, description: 'Paginated upcoming launches.' })
  async findUpcoming(
    @Query({ schema: fixedScopeLaunchesQuerySchema })
    query: FixedScopeLaunchesQuery,
    @ApiKey() apiKey: string,
  ) {
    const result = await this.launchesService.findAll(
      { ...query, scope: 'upcoming' },
      apiKey,
    );
    return toRestCollection(result);
  }

  @Get('past')
  @ApiOperation({
    summary: 'List past rocket launches',
    description:
      'Defaults to reverse chronological order (most recent first) up to today UTC unless overridden.',
  })
  @ApiResponse({ status: 200, description: 'Paginated past launches.' })
  async findPast(
    @Query({ schema: fixedScopeLaunchesQuerySchema })
    query: FixedScopeLaunchesQuery,
    @ApiKey() apiKey: string,
  ) {
    const result = await this.launchesService.findAll(
      { ...query, scope: 'past' },
      apiKey,
    );
    return toRestCollection(result);
  }

  @Get('cospar/:cosparId')
  @ApiOperation({ summary: 'Get a single launch by COSPAR identifier' })
  @ApiParam({ name: 'cosparId', example: '1958-001' })
  @ApiResponse({ status: 200, description: 'Matching launch.' })
  @ApiResponse({ status: 404, description: 'Launch not found.' })
  async findByCosparId(
    @Param('cosparId', { schema: cosparParamSchema }) cosparId: string,
    @ApiKey() apiKey: string,
  ) {
    const launch = await this.launchesService.getByCosparIdOrThrow(
      cosparId,
      apiKey,
    );
    return toRestItem(launch);
  }

  @Get(':idOrSlug')
  @ApiOperation({
    summary: 'Get a single launch by numeric ID or canonical slug',
    description:
      'Solves the broken upstream ?id= parameter by resolving numeric IDs through the lightweight SQLite launch index.',
  })
  @ApiParam({
    name: 'idOrSlug',
    description: 'Numeric launch ID (e.g. 6338) or slug (e.g. nrol-53)',
    example: 'nrol-53',
  })
  @ApiResponse({ status: 200, description: 'Matching launch.' })
  @ApiResponse({ status: 404, description: 'Launch not found.' })
  async findOne(
    @Param('idOrSlug', { schema: idOrSlugParamSchema }) idOrSlug: string,
    @ApiKey() apiKey: string,
  ) {
    const launch = await this.launchesService.getByIdOrSlugOrThrow(
      idOrSlug,
      apiKey,
    );
    return toRestItem(launch);
  }
}
