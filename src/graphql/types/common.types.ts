import {
  Field,
  Float,
  Int,
  ObjectType,
  registerEnumType,
} from '@nestjs/graphql';
import {
  LaunchResult,
  LaunchScope,
  MediaPlatform,
  SortDirection,
} from '../../domain/models.js';

registerEnumType(LaunchResult, {
  name: 'LaunchResult',
  description: 'Outcome status of a rocket launch.',
});

registerEnumType(LaunchScope, {
  name: 'LaunchScope',
  description: 'Time window scope for querying launches.',
});

registerEnumType(SortDirection, {
  name: 'SortDirection',
  description: 'Sort order direction for launch results.',
});

registerEnumType(MediaPlatform, {
  name: 'MediaPlatform',
  description: 'Streaming or social platform hosting launch media.',
});

@ObjectType('Country')
export class CountryModel {
  @Field(() => String, { nullable: true })
  code: string | null;

  @Field(() => String)
  name: string;
}

@ObjectType('RegionState')
export class RegionStateModel {
  @Field(() => String, { nullable: true })
  code: string | null;

  @Field(() => String)
  name: string;
}

@ObjectType('Coordinates')
export class CoordinatesModel {
  @Field(() => Float)
  latitude: number;

  @Field(() => Float)
  longitude: number;
}

@ObjectType('PaginationMeta')
export class PaginationMetaModel {
  @Field(() => Int)
  page: number;

  @Field(() => Int)
  limit: number;

  @Field(() => Int)
  count: number;

  @Field(() => Int)
  total: number;

  @Field(() => Int)
  totalPages: number;

  @Field(() => Boolean)
  hasNextPage: boolean;

  @Field(() => Boolean)
  hasPreviousPage: boolean;
}
