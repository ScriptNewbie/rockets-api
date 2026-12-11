export enum LaunchResult {
  NOT_SET = 'NOT_SET',
  FAILURE = 'FAILURE',
  SUCCESS = 'SUCCESS',
  PARTIAL_FAILURE = 'PARTIAL_FAILURE',
  IN_FLIGHT_ABORT = 'IN_FLIGHT_ABORT',
}

export enum LaunchScope {
  UPCOMING = 'UPCOMING',
  PAST = 'PAST',
  ALL = 'ALL',
}

export enum SortDirection {
  ASC = 'ASC',
  DESC = 'DESC',
}

export enum MediaPlatform {
  YOUTUBE = 'YOUTUBE',
  X = 'X',
  BILIBILI = 'BILIBILI',
  OTHER = 'OTHER',
}

export interface Country {
  code: string | null;
  name: string;
}

export interface RegionState {
  code: string | null;
  name: string;
}

export interface Coordinates {
  latitude: number;
  longitude: number;
}

export interface PaginationMeta {
  page: number;
  limit: number;
  count: number;
  total: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPreviousPage: boolean;
}

export interface PaginatedResult<T> {
  items: T[];
  pagination: PaginationMeta;
  attribution: string;
}

export interface CompanySummary {
  id: number;
  name: string;
  slug: string;
  active?: boolean;
  country?: Country | null;
}

export interface Company {
  id: number;
  name: string;
  slug: string;
  active: boolean;
  country: Country | null;
}

export interface Vehicle {
  id: number;
  name: string;
  slug: string;
  companyId: number | null;
  company: CompanySummary | null;
}

export interface PadRef {
  id: number;
  name: string;
}

export interface LocationSummary {
  id: number;
  name: string;
  slug: string;
  country: Country | null;
  state: RegionState | null;
  coordinates?: Coordinates | null;
  utcOffset?: number | null;
  pads?: PadRef[];
}

export interface Location {
  id: number;
  name: string;
  slug: string;
  country: Country | null;
  state: RegionState | null;
  coordinates: Coordinates | null;
  utcOffset: number | null;
  pads: PadRef[];
}

export interface PadSummary {
  id: number;
  name: string;
  slug: string;
  fullName: string;
  location: LocationSummary;
}

export interface Pad {
  id: number;
  name: string;
  slug: string;
  fullName: string;
  location: LocationSummary;
}

export interface MissionSummary {
  id: number;
  name: string;
  description: string | null;
  launchId: number | null;
  company: CompanySummary | null;
}

export interface Mission {
  id: number;
  name: string;
  description: string | null;
  launchId: number | null;
  company: CompanySummary | null;
}

export interface Tag {
  id: number;
  text: string;
  slug: string;
}

export interface EstimatedDate {
  year: number | null;
  month: number | null;
  day: number | null;
  quarter: number | null;
}

export interface LaunchTiming {
  sortTimestamp: number | null;
  sortDate: string | null;
  windowOpen: string | null;
  t0: string | null;
  windowClose: string | null;
  dateDisplay: string | null;
  estimatedDate: EstimatedDate | null;
}

export interface LaunchWeather {
  condition: string | null;
  summary: string | null;
  temperatureF: number | null;
  temperatureC: number | null;
  windSpeedMph: number | null;
  windSpeedKph: number | null;
  icon: string | null;
  updatedAt: string | null;
}

export interface LaunchMedia {
  id: number;
  platform: MediaPlatform;
  url: string | null;
  youtubeVideoId: string | null;
  xPostId: string | null;
  xAccountId: string | null;
  bilibiliRoomId: string | null;
  featured: boolean;
  launchDayFeatured: boolean;
  approved: boolean;
  liveStatus: boolean | null;
}

export interface Launch {
  id: number;
  slug: string;
  name: string;
  url: string;
  cosparId: string | null;
  result: LaunchResult;
  suborbital: boolean;
  hasLaunched: boolean;
  timing: LaunchTiming;
  launchDescription: string | null;
  missionDescription: string | null;
  quicktext: string | null;
  provider: CompanySummary;
  vehicle: Vehicle;
  pad: PadSummary;
  missions: MissionSummary[];
  tags: Tag[];
  weather: LaunchWeather | null;
  media: LaunchMedia[];
  modifiedAt: string | null;
}
