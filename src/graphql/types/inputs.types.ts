import { Field, InputType, Int } from '@nestjs/graphql';
import { LaunchScope, SortDirection } from '../../domain/models.js';

@InputType()
export class LaunchesFilterInput {
  @Field(() => Int, { nullable: true, defaultValue: 1 })
  page?: number;

  @Field(() => Int, { nullable: true, defaultValue: 25 })
  limit?: number;

  @Field(() => LaunchScope, { nullable: true })
  scope?: LaunchScope;

  @Field(() => SortDirection, { nullable: true })
  direction?: SortDirection;

  @Field(() => String, { nullable: true })
  afterDate?: string;

  @Field(() => String, { nullable: true })
  beforeDate?: string;

  @Field(() => String, { nullable: true })
  modifiedSince?: string;

  @Field(() => String, { nullable: true })
  cosparId?: string;

  @Field(() => Int, { nullable: true })
  providerId?: number;

  @Field(() => String, { nullable: true })
  providerSlug?: string;

  @Field(() => Int, { nullable: true })
  vehicleId?: number;

  @Field(() => String, { nullable: true })
  vehicleSlug?: string;

  @Field(() => Int, { nullable: true })
  locationId?: number;

  @Field(() => String, { nullable: true })
  locationSlug?: string;

  @Field(() => Int, { nullable: true })
  padId?: number;

  @Field(() => String, { nullable: true })
  padSlug?: string;

  @Field(() => Int, { nullable: true })
  tagId?: number;

  @Field(() => String, { nullable: true })
  tagSlug?: string;

  @Field(() => String, { nullable: true })
  state?: string;

  @Field(() => String, { nullable: true })
  country?: string;

  @Field(() => String, { nullable: true })
  search?: string;
}

@InputType()
export class CompaniesFilterInput {
  @Field(() => Int, { nullable: true, defaultValue: 1 })
  page?: number;

  @Field(() => Int, { nullable: true, defaultValue: 25 })
  limit?: number;

  @Field(() => String, { nullable: true })
  name?: string;

  @Field(() => String, { nullable: true })
  country?: string;

  @Field(() => Boolean, { nullable: true })
  active?: boolean;
}

@InputType()
export class VehiclesFilterInput {
  @Field(() => Int, { nullable: true, defaultValue: 1 })
  page?: number;

  @Field(() => Int, { nullable: true, defaultValue: 25 })
  limit?: number;

  @Field(() => String, { nullable: true })
  name?: string;

  @Field(() => Int, { nullable: true })
  companyId?: number;

  @Field(() => String, { nullable: true })
  companySlug?: string;
}

@InputType()
export class LocationsFilterInput {
  @Field(() => Int, { nullable: true, defaultValue: 1 })
  page?: number;

  @Field(() => Int, { nullable: true, defaultValue: 25 })
  limit?: number;

  @Field(() => String, { nullable: true })
  name?: string;

  @Field(() => String, { nullable: true })
  state?: string;

  @Field(() => String, { nullable: true })
  country?: string;
}

@InputType()
export class PadsFilterInput {
  @Field(() => Int, { nullable: true, defaultValue: 1 })
  page?: number;

  @Field(() => Int, { nullable: true, defaultValue: 25 })
  limit?: number;

  @Field(() => String, { nullable: true })
  name?: string;

  @Field(() => String, { nullable: true })
  state?: string;

  @Field(() => String, { nullable: true })
  country?: string;

  @Field(() => Int, { nullable: true })
  locationId?: number;

  @Field(() => String, { nullable: true })
  locationSlug?: string;
}

@InputType()
export class MissionsFilterInput {
  @Field(() => Int, { nullable: true, defaultValue: 1 })
  page?: number;

  @Field(() => Int, { nullable: true, defaultValue: 25 })
  limit?: number;

  @Field(() => String, { nullable: true })
  name?: string;
}

@InputType()
export class TagsFilterInput {
  @Field(() => Int, { nullable: true, defaultValue: 1 })
  page?: number;

  @Field(() => Int, { nullable: true, defaultValue: 25 })
  limit?: number;

  @Field(() => String, { nullable: true })
  search?: string;
}
