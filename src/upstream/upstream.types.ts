export const UPSTREAM_ENDPOINTS = [
  'launches',
  'companies',
  'vehicles',
  'locations',
  'pads',
  'missions',
  'tags',
] as const;

export type UpstreamEndpoint = (typeof UPSTREAM_ENDPOINTS)[number];

export interface UpstreamEnvelope<T> {
  errors?: string[];
  valid_auth?: boolean;
  count: number;
  limit: number;
  total: number;
  last_page: number;
  result: T[];
}

export interface UpstreamCountryObj {
  name: string;
  code: string;
}

export interface UpstreamCompany {
  id: number;
  name: string;
  slug: string;
  inactive: boolean;
  country: UpstreamCountryObj | null;
}

export interface UpstreamCompanyRef {
  id: number;
  name: string;
}

export interface UpstreamVehicle {
  id: number;
  name: string;
  company: UpstreamCompanyRef | null;
}

export interface UpstreamLocationState {
  abbr?: string | null;
  name: string;
}

export interface UpstreamLocationPadRef {
  id: number;
  name: string;
}

export interface UpstreamLocation {
  id: number;
  name: string;
  latitute?: string | null;
  latitude?: string | null;
  longitude?: string | null;
  state: UpstreamLocationState | null;
  country: UpstreamCountryObj | null;
  pads?: UpstreamLocationPadRef[];
  utc_offset?: string | null;
}

export interface UpstreamPadLocation {
  id: number;
  name: string;
  latitude?: string | null;
  longitude?: string | null;
  state: UpstreamLocationState | null;
  country: UpstreamCountryObj | null;
}

export interface UpstreamPad {
  id: number;
  name: string;
  location: UpstreamPadLocation;
  full_name?: string | null;
}

export interface UpstreamMission {
  id: number;
  name: string;
  description: string | null;
  launch_id?: number | null;
  company: UpstreamCompanyRef | null;
}

export interface UpstreamTag {
  id: number;
  text: string;
  slug?: string | null;
}

export interface UpstreamLaunchProvider {
  id: number;
  name: string;
  slug: string;
}

export interface UpstreamLaunchVehicle {
  id: number;
  name: string;
  company_id: number;
  slug: string;
}

export interface UpstreamLaunchPadLocation {
  id: number;
  name: string;
  state: string | null;
  statename: string | null;
  country: string | null;
  slug: string;
}

export interface UpstreamLaunchPad {
  id: number;
  name: string;
  location: UpstreamLaunchPadLocation;
}

export interface UpstreamLaunchMission {
  id: number;
  name: string;
  description: string | null;
}

export interface UpstreamLaunchTag {
  id: number;
  text: string;
}

export interface UpstreamEstimatedDate {
  month: number | null;
  day: number | null;
  year: number | null;
  quarter: number | null;
}

export interface UpstreamLaunchMedia {
  id: number;
  media_url: string | null;
  youtube_vidid: string | null;
  x_postid: string | null;
  x_accountid: string | null;
  bilibili_roomid: string | null;
  featured: boolean;
  ldfeatured: boolean;
  approved: boolean;
  live_status: boolean | null;
}

export interface UpstreamLaunch {
  id: number;
  cospar_id: string | null;
  sort_date: string | number;
  name: string;
  provider: UpstreamLaunchProvider;
  vehicle: UpstreamLaunchVehicle;
  pad: UpstreamLaunchPad;
  missions: UpstreamLaunchMission[];
  mission_description: string | null;
  launch_description: string | null;
  win_open: string | null;
  t0: string | null;
  win_close: string | null;
  est_date: UpstreamEstimatedDate | null;
  date_str: string | null;
  tags: UpstreamLaunchTag[];
  slug: string;
  weather_summary: string | null;
  weather_temp: string | null;
  weather_condition?: string | null;
  weather_wind_mph?: string | null;
  weather_icon: string | null;
  weather_updated: string | null;
  quicktext: string | null;
  media: UpstreamLaunchMedia[];
  result: number | null;
  suborbital: boolean;
  modified: string | null;
}
