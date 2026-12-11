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
import { padsQuerySchema, type PadsQuery } from './pads.schemas.js';
import { PadsService } from './pads.service.js';

@ApiTags('Pads')
@ApiBearerAuth()
@ApiSecurity('api-key')
@Controller('v1/pads')
export class PadsController {
  constructor(
    private readonly padsService: PadsService,
    private readonly launchesService: LaunchesService,
  ) {}

  @Get()
  @ApiOperation({
    summary: 'List launch pads',
    description:
      'Supports filtering by name, state, country, locationId, and locationSlug with derived unique pad slugs.',
  })
  @ApiResponse({ status: 200, description: 'Paginated list of pads.' })
  async findAll(
    @Query({ schema: padsQuerySchema }) query: PadsQuery,
    @ApiKey() apiKey: string,
  ) {
    const result = await this.padsService.findAll(query, apiKey);
    return toRestCollection(result);
  }

  @Get(':idOrSlug')
  @ApiOperation({ summary: 'Get a single pad by ID or slug' })
  @ApiParam({ name: 'idOrSlug', example: 'slc-4e-vandenberg-sfb' })
  @ApiResponse({ status: 200, description: 'Matching pad.' })
  @ApiResponse({ status: 404, description: 'Pad not found.' })
  async findOne(
    @Param('idOrSlug', { schema: idOrSlugParamSchema }) idOrSlug: string,
    @ApiKey() apiKey: string,
  ) {
    const pad = await this.padsService.getByIdOrSlugOrThrow(idOrSlug, apiKey);
    return toRestItem(pad);
  }

  @Get(':idOrSlug/launches')
  @ApiOperation({ summary: 'List launches from a specific pad' })
  @ApiParam({ name: 'idOrSlug', example: '1' })
  @ApiResponse({ status: 200, description: 'Paginated launches for pad.' })
  @ApiResponse({ status: 404, description: 'Pad not found.' })
  async findLaunches(
    @Param('idOrSlug', { schema: idOrSlugParamSchema }) idOrSlug: string,
    @Query({ schema: launchesQuerySchema }) query: LaunchesQuery,
    @ApiKey() apiKey: string,
  ) {
    const pad = await this.padsService.getByIdOrSlugOrThrow(idOrSlug, apiKey);
    const result = await this.launchesService.findAll(
      { ...query, padId: pad.id },
      apiKey,
    );
    return toRestCollection(result);
  }
}
