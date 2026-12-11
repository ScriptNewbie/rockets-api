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
import type { CompanySummary, Launch, Mission } from '../../domain/models.js';
import { MissionsService } from '../../modules/missions/missions.service.js';
import type { GraphQLContext } from '../graphql.context.js';
import {
  gqlMissionsFilterSchema,
  gqlPositiveIdSchema,
  parseGraphqlInput,
} from '../graphql.validation.js';
import {
  CompanyModel,
  LaunchModel,
  MissionModel,
  PaginatedMissionsModel,
} from '../types/entities.types.js';
import { MissionsFilterInput } from '../types/inputs.types.js';

@Resolver(() => MissionModel)
export class MissionsResolver {
  constructor(private readonly missionsService: MissionsService) {}

  @Query(() => PaginatedMissionsModel, {
    description: 'List payload missions.',
  })
  missions(
    @Args('filter', { type: () => MissionsFilterInput, nullable: true })
    filter: MissionsFilterInput | undefined,
    @ApiKey() apiKey: string,
  ) {
    const parsed = parseGraphqlInput(gqlMissionsFilterSchema, filter ?? {});
    return this.missionsService.findAll(parsed, apiKey);
  }

  @Query(() => MissionModel, {
    nullable: true,
    description: 'Fetch a single mission by numeric id.',
  })
  mission(
    @Args('id', { type: () => Int }) id: number,
    @ApiKey() apiKey: string,
  ) {
    return this.missionsService.findById(
      parseGraphqlInput(gqlPositiveIdSchema, id),
      apiKey,
    );
  }

  @ResolveField(() => LaunchModel, { nullable: true })
  async launch(
    @Parent() mission: Mission,
    @Context() ctx: GraphQLContext,
  ): Promise<Launch | null> {
    if (!mission.launchId) {
      return null;
    }
    return ctx.loaders.launchById.load({
      id: mission.launchId,
      hintName: mission.name,
    });
  }

  @ResolveField(() => CompanyModel, { nullable: true })
  async company(
    @Parent() mission: Mission,
    @Context() ctx: GraphQLContext,
  ): Promise<CompanySummary | null> {
    if (mission.company !== null) {
      return mission.company;
    }
    const hydrated = await ctx.loaders.missionById.load(mission.id);
    return hydrated?.company ?? null;
  }
}
