import { DATA_ATTRIBUTION } from '../common/attribution.js';
import type {
  UpstreamCompany,
  UpstreamCountryObj,
  UpstreamEnvelope,
  UpstreamEstimatedDate,
  UpstreamLaunch,
  UpstreamLaunchMedia,
  UpstreamLocation,
  UpstreamLocationState,
  UpstreamMission,
  UpstreamPad,
  UpstreamTag,
  UpstreamVehicle,
} from '../upstream/upstream.types.js';
import {
  lookupCountryCode,
  lookupUsStateCode,
  lookupUsStateName,
} from './geo.js';
import {
  LaunchResult,
  MediaPlatform,
  type Company,
  type CompanySummary,
  type Coordinates,
  type Country,
  type EstimatedDate,
  type Launch,
  type LaunchMedia,
  type LaunchWeather,
  type Location,
  type LocationSummary,
  type Mission,
  type Pad,
  type PaginatedResult,
  type PaginationMeta,
  type RegionState,
  type Tag,
  type Vehicle,
} from './models.js';
import { buildPadSlug, slugify } from './slugify.js';

function normalizeNonEmptyString(
  value: string | null | undefined,
): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function parseFiniteFloat(value: string | number | null | undefined): number | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  const str = normalizeNonEmptyString(value);
  if (!str) {
    return null;
  }
  const num = Number(str);
  return Number.isFinite(num) ? num : null;
}

function parseOptionalInteger(
  value: string | number | null | undefined,
): number | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? Math.trunc(value) : null;
  }
  const str = normalizeNonEmptyString(value);
  if (!str) {
    return null;
  }
  const num = Number(str);
  return Number.isFinite(num) ? Math.trunc(num) : null;
}

function toIsoUtc(value: string | null | undefined): string | null {
  const str = normalizeNonEmptyString(value);
  if (!str) {
    return null;
  }
  const date = new Date(str);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export function normalizeCountry(
  input: UpstreamCountryObj | string | null | undefined,
): Country | null {
  if (!input) {
    return null;
  }

  if (typeof input === 'string') {
    const name = normalizeNonEmptyString(input);
    if (!name) {
      return null;
    }
    return {
      code: lookupCountryCode(name),
      name,
    };
  }

  const name = normalizeNonEmptyString(input.name);
  if (!name) {
    return null;
  }
  const code =
    normalizeNonEmptyString(input.code)?.toUpperCase() ?? lookupCountryCode(name);

  return {
    code,
    name,
  };
}

export function normalizeRegionState(
  stateObj: UpstreamLocationState | null | undefined,
  countryCode: string | null,
): RegionState | null {
  if (!stateObj) {
    return null;
  }

  const name = normalizeNonEmptyString(stateObj.name);
  const abbr = normalizeNonEmptyString(stateObj.abbr)?.toUpperCase() ?? null;

  if (!name && !abbr) {
    return null;
  }

  const code =
    abbr ?? (countryCode === 'US' && name ? lookupUsStateCode(name) : null);

  return {
    code,
    name: name ?? (code ? lookupUsStateName(code) ?? code : ''),
  };
}

function normalizeLaunchState(
  abbrInput: string | null | undefined,
  nameInput: string | null | undefined,
): RegionState | null {
  const code = normalizeNonEmptyString(abbrInput)?.toUpperCase() ?? null;
  const name = normalizeNonEmptyString(nameInput);

  if (!code && !name) {
    return null;
  }

  return {
    code,
    name: name ?? (code ? lookupUsStateName(code) ?? code : ''),
  };
}

function normalizeCoordinates(
  latitudeInput: string | null | undefined,
  latituteTypoInput: string | null | undefined,
  longitudeInput: string | null | undefined,
): Coordinates | null {
  const latitude = parseFiniteFloat(latitudeInput ?? latituteTypoInput);
  const longitude = parseFiniteFloat(longitudeInput);

  if (latitude === null || longitude === null) {
    return null;
  }

  return { latitude, longitude };
}

export function normalizePagination(
  envelope: Pick<UpstreamEnvelope<unknown>, 'count' | 'limit' | 'total' | 'last_page'>,
  requestedPage: number,
): PaginationMeta {
  const page = Math.max(1, requestedPage);
  const totalPages = Math.max(1, envelope.last_page || 1);
  return {
    page,
    limit: envelope.limit,
    count: envelope.count,
    total: envelope.total,
    totalPages,
    hasNextPage: page < totalPages,
    hasPreviousPage: page > 1,
  };
}

export function paginateResult<T>(
  items: T[],
  envelope: Pick<UpstreamEnvelope<unknown>, 'count' | 'limit' | 'total' | 'last_page'>,
  requestedPage: number,
): PaginatedResult<T> {
  return {
    items,
    pagination: normalizePagination(envelope, requestedPage),
    attribution: DATA_ATTRIBUTION,
  };
}

export function normalizeCompany(raw: UpstreamCompany): Company {
  return {
    id: raw.id,
    name: raw.name,
    slug: raw.slug,
    active: !raw.inactive,
    country: normalizeCountry(raw.country),
  };
}

export function normalizeVehicle(
  raw: UpstreamVehicle,
  slugOverride?: string,
  companySlugOverride?: string,
): Vehicle {
  const company: CompanySummary | null = raw.company
    ? {
        id: raw.company.id,
        name: raw.company.name,
        slug: companySlugOverride ?? slugify(raw.company.name),
      }
    : null;

  return {
    id: raw.id,
    name: raw.name,
    slug: slugOverride ?? slugify(raw.name),
    companyId: raw.company?.id ?? null,
    company,
  };
}

export function normalizeLocation(
  raw: UpstreamLocation,
  slugOverride?: string,
): Location {
  const country = normalizeCountry(raw.country);
  return {
    id: raw.id,
    name: raw.name,
    slug: slugOverride ?? slugify(raw.name),
    country,
    state: normalizeRegionState(raw.state, country?.code ?? null),
    coordinates: normalizeCoordinates(raw.latitude, raw.latitute, raw.longitude),
    utcOffset: parseFiniteFloat(raw.utc_offset),
    pads: Array.isArray(raw.pads)
      ? raw.pads.map((pad) => ({ id: pad.id, name: pad.name }))
      : [],
  };
}

export function normalizePad(
  raw: UpstreamPad,
  slugOverride?: string,
  locationSlugOverride?: string,
): Pad {
  const fullName =
    normalizeNonEmptyString(raw.full_name) ?? `${raw.name}, ${raw.location.name}`;
  const country = normalizeCountry(raw.location.country);

  const location: LocationSummary = {
    id: raw.location.id,
    name: raw.location.name,
    slug: locationSlugOverride ?? slugify(raw.location.name),
    country,
    state: normalizeRegionState(raw.location.state, country?.code ?? null),
    coordinates: normalizeCoordinates(
      raw.location.latitude,
      undefined,
      raw.location.longitude,
    ),
  };

  return {
    id: raw.id,
    name: raw.name,
    slug: slugOverride ?? buildPadSlug(raw.name, raw.location.name),
    fullName,
    location,
  };
}

export function normalizeMission(
  raw: UpstreamMission,
  companySlugOverride?: string,
): Mission {
  return {
    id: raw.id,
    name: raw.name,
    description: normalizeNonEmptyString(raw.description),
    launchId: typeof raw.launch_id === 'number' ? raw.launch_id : null,
    company: raw.company
      ? {
          id: raw.company.id,
          name: raw.company.name,
          slug: companySlugOverride ?? slugify(raw.company.name),
        }
      : null,
  };
}

export function normalizeTag(raw: UpstreamTag, slugOverride?: string): Tag {
  return {
    id: raw.id,
    text: raw.text,
    slug: slugOverride ?? normalizeNonEmptyString(raw.slug) ?? slugify(raw.text),
  };
}

export function normalizeLaunchResult(
  value: number | null | undefined,
): LaunchResult {
  switch (value) {
    case 0:
      return LaunchResult.FAILURE;
    case 1:
      return LaunchResult.SUCCESS;
    case 2:
      return LaunchResult.PARTIAL_FAILURE;
    case 3:
      return LaunchResult.IN_FLIGHT_ABORT;
    case -1:
    case null:
    case undefined:
    default:
      return LaunchResult.NOT_SET;
  }
}

function normalizeEstimatedDate(
  estDate: UpstreamEstimatedDate | null | undefined,
): EstimatedDate | null {
  if (!estDate) {
    return null;
  }
  const hasAny =
    estDate.year !== null ||
    estDate.month !== null ||
    estDate.day !== null ||
    estDate.quarter !== null;

  if (!hasAny) {
    return null;
  }

  return {
    year: estDate.year ?? null,
    month: estDate.month ?? null,
    day: estDate.day ?? null,
    quarter: estDate.quarter ?? null,
  };
}

function normalizeWeather(raw: UpstreamLaunch): LaunchWeather | null {
  const condition = normalizeNonEmptyString(raw.weather_condition);
  const summary = normalizeNonEmptyString(raw.weather_summary);
  const temperatureF = parseFiniteFloat(raw.weather_temp);
  const windSpeedMph = parseFiniteFloat(raw.weather_wind_mph);
  const icon = normalizeNonEmptyString(raw.weather_icon);
  const updatedAt = toIsoUtc(raw.weather_updated);

  if (
    condition === null &&
    summary === null &&
    temperatureF === null &&
    windSpeedMph === null &&
    icon === null &&
    updatedAt === null
  ) {
    return null;
  }

  const temperatureC =
    temperatureF !== null
      ? Math.round((((temperatureF - 32) * 5) / 9) * 10) / 10
      : null;
  const windSpeedKph =
    windSpeedMph !== null
      ? Math.round(windSpeedMph * 1.60934 * 10) / 10
      : null;

  return {
    condition,
    summary,
    temperatureF,
    temperatureC,
    windSpeedMph,
    windSpeedKph,
    icon,
    updatedAt,
  };
}

function normalizeMediaItem(raw: UpstreamLaunchMedia): LaunchMedia {
  const youtubeVideoId = normalizeNonEmptyString(raw.youtube_vidid);
  const xPostId = normalizeNonEmptyString(raw.x_postid);
  const xAccountId = normalizeNonEmptyString(raw.x_accountid);
  const bilibiliRoomId = normalizeNonEmptyString(raw.bilibili_roomid);
  let url = normalizeNonEmptyString(raw.media_url);

  if (!url) {
    if (youtubeVideoId) {
      url = `https://www.youtube.com/watch?v=${youtubeVideoId}`;
    } else if (bilibiliRoomId) {
      url = `https://live.bilibili.com/${bilibiliRoomId}`;
    } else if (xPostId) {
      url = `https://x.com/${xAccountId ?? 'i/web'}/status/${xPostId}`;
    }
  }

  let platform = MediaPlatform.OTHER;
  if (
    youtubeVideoId ||
    (url && /(?:youtube\.com|youtu\.be)/i.test(url))
  ) {
    platform = MediaPlatform.YOUTUBE;
  } else if (
    xPostId ||
    (url && /(?:x\.com|twitter\.com)/i.test(url))
  ) {
    platform = MediaPlatform.X;
  } else if (bilibiliRoomId || (url && /bilibili\.com/i.test(url))) {
    platform = MediaPlatform.BILIBILI;
  }

  return {
    id: raw.id,
    platform,
    url,
    youtubeVideoId,
    xPostId,
    xAccountId,
    bilibiliRoomId,
    featured: Boolean(raw.featured),
    launchDayFeatured: Boolean(raw.ldfeatured),
    approved: Boolean(raw.approved),
    liveStatus: raw.live_status ?? null,
  };
}

export function normalizeLaunch(
  raw: UpstreamLaunch,
  nowMs: number = Date.now(),
  padSlugOverride?: string,
): Launch {
  const sortTimestamp = parseOptionalInteger(raw.sort_date);
  const sortDate =
    sortTimestamp !== null
      ? new Date(sortTimestamp * 1000).toISOString()
      : null;
  const providerSummary: CompanySummary = {
    id: raw.provider.id,
    name: raw.provider.name,
    slug: raw.provider.slug,
  };

  const padFullName = `${raw.pad.name}, ${raw.pad.location.name}`;
  const result = normalizeLaunchResult(raw.result);

  return {
    id: raw.id,
    slug: raw.slug,
    name: raw.name,
    url: `https://www.rocketlaunch.live/launch/${raw.slug}`,
    cosparId: normalizeNonEmptyString(raw.cospar_id),
    result,
    suborbital: Boolean(raw.suborbital),
    // Scheduled time passed, or upstream already recorded an outcome. Not a confirmation of
    // lift-off: a scrub reads true until upstream moves sort_date (see README).
    hasLaunched:
      result !== LaunchResult.NOT_SET ||
      (sortTimestamp !== null && sortTimestamp * 1000 <= nowMs),
    timing: {
      sortTimestamp,
      sortDate,
      windowOpen: toIsoUtc(raw.win_open),
      t0: toIsoUtc(raw.t0),
      windowClose: toIsoUtc(raw.win_close),
      dateDisplay: normalizeNonEmptyString(raw.date_str),
      estimatedDate: normalizeEstimatedDate(raw.est_date),
    },
    launchDescription: normalizeNonEmptyString(raw.launch_description),
    missionDescription: normalizeNonEmptyString(raw.mission_description),
    quicktext: normalizeNonEmptyString(raw.quicktext),
    provider: providerSummary,
    vehicle: {
      id: raw.vehicle.id,
      name: raw.vehicle.name,
      slug: raw.vehicle.slug,
      companyId: raw.vehicle.company_id ?? null,
      company:
        raw.vehicle.company_id === raw.provider.id ? providerSummary : null,
    },
    pad: {
      id: raw.pad.id,
      name: raw.pad.name,
      slug: padSlugOverride ?? buildPadSlug(raw.pad.name, raw.pad.location.name),
      fullName: padFullName,
      location: {
        id: raw.pad.location.id,
        name: raw.pad.location.name,
        slug: raw.pad.location.slug,
        country: normalizeCountry(raw.pad.location.country),
        state: normalizeLaunchState(
          raw.pad.location.state,
          raw.pad.location.statename,
        ),
      },
    },
    missions: Array.isArray(raw.missions)
      ? raw.missions.map((mission) => ({
          id: mission.id,
          name: mission.name,
          description: normalizeNonEmptyString(mission.description),
          launchId: raw.id,
          company: null,
        }))
      : [],
    tags: Array.isArray(raw.tags)
      ? raw.tags.map((tag) => ({
          id: tag.id,
          text: tag.text,
          slug: slugify(tag.text),
        }))
      : [],
    weather: normalizeWeather(raw),
    media: Array.isArray(raw.media)
      ? raw.media.map(normalizeMediaItem)
      : [],
    modifiedAt: toIsoUtc(raw.modified),
  };
}
