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
import { idParamSchema } from '../../common/query.schemas.js';
import { toRestCollection, toRestItem } from '../../common/rest.response.js';
import { missionsQuerySchema, type MissionsQuery } from './missions.schemas.js';
import { MissionsService } from './missions.service.js';

@ApiTags('Missions')
@ApiBearerAuth()
@ApiSecurity('api-key')
@Controller('v1/missions')
export class MissionsController {
  constructor(private readonly missionsService: MissionsService) {}

  @Get()
  @ApiOperation({ summary: 'List payload missions' })
  @ApiResponse({ status: 200, description: 'Paginated list of missions.' })
  async findAll(
    @Query({ schema: missionsQuerySchema }) query: MissionsQuery,
    @ApiKey() apiKey: string,
  ) {
    const result = await this.missionsService.findAll(query, apiKey);
    return toRestCollection(result);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get a single mission by numeric ID' })
  @ApiParam({ name: 'id', type: Number, example: 10075 })
  @ApiResponse({ status: 200, description: 'Matching mission.' })
  @ApiResponse({ status: 400, description: 'Invalid numeric mission ID.' })
  @ApiResponse({ status: 404, description: 'Mission not found.' })
  async findOne(
    @Param('id', { schema: idParamSchema }) id: number,
    @ApiKey() apiKey: string,
  ) {
    const mission = await this.missionsService.getByIdOrThrow(id, apiKey);
    return toRestItem(mission);
  }
}
