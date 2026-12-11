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
import { tagsQuerySchema, type TagsQuery } from './tags.schemas.js';
import { TagsService } from './tags.service.js';

@ApiTags('Tags')
@ApiBearerAuth()
@ApiSecurity('api-key')
@Controller('v1/tags')
export class TagsController {
  constructor(
    private readonly tagsService: TagsService,
    private readonly launchesService: LaunchesService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'List launch category tags' })
  @ApiResponse({ status: 200, description: 'Paginated list of tags.' })
  async findAll(
    @Query({ schema: tagsQuerySchema }) query: TagsQuery,
    @ApiKey() apiKey: string,
  ) {
    const result = await this.tagsService.findAll(query, apiKey);
    return toRestCollection(result);
  }

  @Get(':idOrSlug')
  @ApiOperation({
    summary: 'Get a single tag by ID or slug',
    description:
      'Solves the upstream quirk where /tags returns slug fields yet rejects ?slug= queries.',
  })
  @ApiParam({ name: 'idOrSlug', example: 'air-launch' })
  @ApiResponse({ status: 200, description: 'Matching tag.' })
  @ApiResponse({ status: 404, description: 'Tag not found.' })
  async findOne(
    @Param('idOrSlug', { schema: idOrSlugParamSchema }) idOrSlug: string,
    @ApiKey() apiKey: string,
  ) {
    const tag = await this.tagsService.getByIdOrSlugOrThrow(idOrSlug, apiKey);
    return toRestItem(tag);
  }

  @Get(':idOrSlug/launches')
  @ApiOperation({ summary: 'List launches matching a specific tag' })
  @ApiParam({ name: 'idOrSlug', example: 'air-launch' })
  @ApiResponse({ status: 200, description: 'Paginated launches for tag.' })
  @ApiResponse({ status: 404, description: 'Tag not found.' })
  async findLaunches(
    @Param('idOrSlug', { schema: idOrSlugParamSchema }) idOrSlug: string,
    @Query({ schema: launchesQuerySchema }) query: LaunchesQuery,
    @ApiKey() apiKey: string,
  ) {
    const tag = await this.tagsService.getByIdOrSlugOrThrow(idOrSlug, apiKey);
    const result = await this.launchesService.findAll(
      { ...query, tagId: tag.id },
      apiKey,
    );
    return toRestCollection(result);
  }
}
