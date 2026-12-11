import {
  Args,
  Int,
  Parent,
  Query,
  ResolveField,
  Resolver,
} from '@nestjs/graphql';
import { ApiKey } from '../../auth/api-key.decorator.js';
import type { Tag } from '../../domain/models.js';
import { LaunchesService } from '../../modules/launches/launches.service.js';
import { TagsService } from '../../modules/tags/tags.service.js';
import {
  assertExactlyOneLookup,
  gqlNonEmptySlugSchema,
  gqlPositiveIdSchema,
  gqlTagsFilterSchema,
  parseGraphqlInput,
  parseLaunchesFilterInput,
} from '../graphql.validation.js';
import {
  PaginatedLaunchesModel,
  PaginatedTagsModel,
  TagModel,
} from '../types/entities.types.js';
import { LaunchesFilterInput, TagsFilterInput } from '../types/inputs.types.js';

@Resolver(() => TagModel)
export class TagsResolver {
  constructor(
    private readonly tagsService: TagsService,
    private readonly launchesService: LaunchesService,
  ) {}

  @Query(() => PaginatedTagsModel, {
    description: 'List launch category tags.',
  })
  tags(
    @Args('filter', { type: () => TagsFilterInput, nullable: true })
    filter: TagsFilterInput | undefined,
    @ApiKey() apiKey: string,
  ) {
    const parsed = parseGraphqlInput(gqlTagsFilterSchema, filter ?? {});
    return this.tagsService.findAll(parsed, apiKey);
  }

  @Query(() => TagModel, {
    nullable: true,
    description: 'Fetch a single tag by id or slug.',
  })
  tag(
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
      return this.tagsService.findById(
        parseGraphqlInput(gqlPositiveIdSchema, id),
        apiKey,
      );
    }
    return this.tagsService.findBySlug(
      parseGraphqlInput(gqlNonEmptySlugSchema, slug),
      apiKey,
    );
  }

  @ResolveField(() => PaginatedLaunchesModel, {
    nullable: true,
    description:
      'Null (with an error) when this nested list cannot be fetched, e.g. once the request exceeds its upstream call budget.',
  })
  launches(
    @Parent() tag: Tag,
    @Args('filter', { type: () => LaunchesFilterInput, nullable: true })
    filter: LaunchesFilterInput | undefined,
    @ApiKey() apiKey: string,
  ) {
    const parsed = parseLaunchesFilterInput(filter);
    return this.launchesService.findAll({ ...parsed, tagId: tag.id }, apiKey);
  }
}
