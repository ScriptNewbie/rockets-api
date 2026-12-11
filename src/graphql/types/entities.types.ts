import { Field, Float, Int, ObjectType } from '@nestjs/graphql';
import { LaunchResult, MediaPlatform } from '../../domain/models.js';
import {
  CoordinatesModel,
  CountryModel,
  PaginationMetaModel,
  RegionStateModel,
} from './common.types.js';

@ObjectType('EstimatedDate')
export class EstimatedDateModel {
  @Field(() => Int, { nullable: true })
  year: number | null;

  @Field(() => Int, { nullable: true })
  month: number | null;

  @Field(() => Int, { nullable: true })
  day: number | null;

  @Field(() => Int, { nullable: true })
  quarter: number | null;
}

@ObjectType('LaunchTiming')
export class LaunchTimingModel {
  @Field(() => Int, { nullable: true })
  sortTimestamp: number | null;

  @Field(() => String, { nullable: true })
  sortDate: string | null;

  @Field(() => String, { nullable: true })
  windowOpen: string | null;

  @Field(() => String, { nullable: true })
  t0: string | null;

  @Field(() => String, { nullable: true })
  windowClose: string | null;

  @Field(() => String, { nullable: true })
  dateDisplay: string | null;

  @Field(() => EstimatedDateModel, { nullable: true })
  estimatedDate: EstimatedDateModel | null;
}

@ObjectType('LaunchWeather')
export class LaunchWeatherModel {
  @Field(() => String, { nullable: true })
  condition: string | null;

  @Field(() => String, { nullable: true })
  summary: string | null;

  @Field(() => Float, { nullable: true })
  temperatureF: number | null;

  @Field(() => Float, { nullable: true })
  temperatureC: number | null;

  @Field(() => Float, { nullable: true })
  windSpeedMph: number | null;

  @Field(() => Float, { nullable: true })
  windSpeedKph: number | null;

  @Field(() => String, { nullable: true })
  icon: string | null;

  @Field(() => String, { nullable: true })
  updatedAt: string | null;
}

@ObjectType('LaunchMedia')
export class LaunchMediaModel {
  @Field(() => Int)
  id: number;

  @Field(() => MediaPlatform)
  platform: MediaPlatform;

  @Field(() => String, { nullable: true })
  url: string | null;

  @Field(() => String, { nullable: true })
  youtubeVideoId: string | null;

  @Field(() => String, { nullable: true })
  xPostId: string | null;

  @Field(() => String, { nullable: true })
  xAccountId: string | null;

  @Field(() => String, { nullable: true })
  bilibiliRoomId: string | null;

  @Field(() => Boolean)
  featured: boolean;

  @Field(() => Boolean)
  launchDayFeatured: boolean;

  @Field(() => Boolean)
  approved: boolean;

  @Field(() => Boolean, { nullable: true })
  liveStatus: boolean | null;
}

@ObjectType('PadRef')
export class PadRefModel {
  @Field(() => Int)
  id: number;

  @Field(() => String)
  name: string;
}

@ObjectType('Company')
export class CompanyModel {
  @Field(() => Int)
  id: number;

  @Field(() => String)
  name: string;

  @Field(() => String)
  slug: string;

  @Field(() => Boolean, { nullable: true })
  active?: boolean | null;

  @Field(() => CountryModel, { nullable: true })
  country?: CountryModel | null;
}

@ObjectType('Vehicle')
export class VehicleModel {
  @Field(() => Int)
  id: number;

  @Field(() => String)
  name: string;

  @Field(() => String)
  slug: string;

  @Field(() => Int, { nullable: true })
  companyId: number | null;

  @Field(() => CompanyModel, { nullable: true })
  company: CompanyModel | null;
}

@ObjectType('Location')
export class LocationModel {
  @Field(() => Int)
  id: number;

  @Field(() => String)
  name: string;

  @Field(() => String)
  slug: string;

  @Field(() => CountryModel, { nullable: true })
  country: CountryModel | null;

  @Field(() => RegionStateModel, { nullable: true })
  state: RegionStateModel | null;

  @Field(() => CoordinatesModel, { nullable: true })
  coordinates?: CoordinatesModel | null;

  @Field(() => Float, { nullable: true })
  utcOffset?: number | null;

  @Field(() => [PadRefModel])
  pads?: PadRefModel[];
}

@ObjectType('Pad')
export class PadModel {
  @Field(() => Int)
  id: number;

  @Field(() => String)
  name: string;

  @Field(() => String)
  slug: string;

  @Field(() => String)
  fullName: string;

  @Field(() => LocationModel)
  location: LocationModel;
}

@ObjectType('Tag')
export class TagModel {
  @Field(() => Int)
  id: number;

  @Field(() => String)
  text: string;

  @Field(() => String)
  slug: string;
}

@ObjectType('Mission')
export class MissionModel {
  @Field(() => Int)
  id: number;

  @Field(() => String)
  name: string;

  @Field(() => String, { nullable: true })
  description: string | null;

  @Field(() => Int, { nullable: true })
  launchId: number | null;

  @Field(() => CompanyModel, { nullable: true })
  company: CompanyModel | null;
}

@ObjectType('Launch')
export class LaunchModel {
  @Field(() => Int)
  id: number;

  @Field(() => String)
  slug: string;

  @Field(() => String)
  name: string;

  @Field(() => String)
  url: string;

  @Field(() => String, { nullable: true })
  cosparId: string | null;

  @Field(() => LaunchResult)
  result: LaunchResult;

  @Field(() => Boolean)
  suborbital: boolean;

  @Field(() => Boolean, {
    description:
      'True once the scheduled launch time has passed (or a result is recorded). A scrubbed or delayed launch can read true until upstream reschedules it; use `result` for a confirmed outcome.',
  })
  hasLaunched: boolean;

  @Field(() => LaunchTimingModel)
  timing: LaunchTimingModel;

  @Field(() => String, { nullable: true })
  launchDescription: string | null;

  @Field(() => String, { nullable: true })
  missionDescription: string | null;

  @Field(() => String, { nullable: true })
  quicktext: string | null;

  @Field(() => CompanyModel)
  provider: CompanyModel;

  @Field(() => VehicleModel)
  vehicle: VehicleModel;

  @Field(() => PadModel)
  pad: PadModel;

  @Field(() => [MissionModel])
  missions: MissionModel[];

  @Field(() => [TagModel])
  tags: TagModel[];

  @Field(() => LaunchWeatherModel, { nullable: true })
  weather: LaunchWeatherModel | null;

  @Field(() => [LaunchMediaModel])
  media: LaunchMediaModel[];

  @Field(() => String, { nullable: true })
  modifiedAt: string | null;
}

@ObjectType('PaginatedLaunches')
export class PaginatedLaunchesModel {
  @Field(() => [LaunchModel])
  items: LaunchModel[];

  @Field(() => PaginationMetaModel)
  pagination: PaginationMetaModel;

  @Field(() => String)
  attribution: string;
}

@ObjectType('PaginatedCompanies')
export class PaginatedCompaniesModel {
  @Field(() => [CompanyModel])
  items: CompanyModel[];

  @Field(() => PaginationMetaModel)
  pagination: PaginationMetaModel;

  @Field(() => String)
  attribution: string;
}

@ObjectType('PaginatedVehicles')
export class PaginatedVehiclesModel {
  @Field(() => [VehicleModel])
  items: VehicleModel[];

  @Field(() => PaginationMetaModel)
  pagination: PaginationMetaModel;

  @Field(() => String)
  attribution: string;
}

@ObjectType('PaginatedLocations')
export class PaginatedLocationsModel {
  @Field(() => [LocationModel])
  items: LocationModel[];

  @Field(() => PaginationMetaModel)
  pagination: PaginationMetaModel;

  @Field(() => String)
  attribution: string;
}

@ObjectType('PaginatedPads')
export class PaginatedPadsModel {
  @Field(() => [PadModel])
  items: PadModel[];

  @Field(() => PaginationMetaModel)
  pagination: PaginationMetaModel;

  @Field(() => String)
  attribution: string;
}

@ObjectType('PaginatedMissions')
export class PaginatedMissionsModel {
  @Field(() => [MissionModel])
  items: MissionModel[];

  @Field(() => PaginationMetaModel)
  pagination: PaginationMetaModel;

  @Field(() => String)
  attribution: string;
}

@ObjectType('PaginatedTags')
export class PaginatedTagsModel {
  @Field(() => [TagModel])
  items: TagModel[];

  @Field(() => PaginationMetaModel)
  pagination: PaginationMetaModel;

  @Field(() => String)
  attribution: string;
}
