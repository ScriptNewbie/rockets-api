import { UnauthorizedException } from '@nestjs/common';

export type HeaderMap = Record<string, string | string[] | undefined>;

function readHeader(headers: HeaderMap, name: string): string | undefined {
  const target = name.toLowerCase();
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() !== target || value === undefined) {
      continue;
    }
    if (Array.isArray(value)) {
      return value[0];
    }
    return value;
  }
  return undefined;
}

/**
 * Extracts a RocketLaunch.Live API key from HTTP headers without checking query parameters.
 * Checks `Authorization: Bearer <key>` first, then `X-API-Key: <key>`.
 */
export function extractApiKeyFromHeaders(headers: HeaderMap): string | null {
  const authorization = readHeader(headers, 'authorization');
  if (authorization) {
    const match = /^Bearer\s+(.+)$/i.exec(authorization.trim());
    const token = match?.[1]?.trim();
    if (token) {
      return token;
    }
  }

  const apiKeyHeader = readHeader(headers, 'x-api-key');
  if (apiKeyHeader) {
    const token = apiKeyHeader.trim();
    if (token) {
      return token;
    }
  }

  return null;
}

export const MISSING_API_KEY_MESSAGE =
  'Missing RocketLaunch.Live API key. Pass Authorization: Bearer <key> or X-API-Key: <key>.';

/**
 * Returns the caller's passthrough key (cached on the request by ApiKeyGuard, or read from
 * headers), throwing 401 when none was supplied.
 */
export function requireApiKey(
  request: { headers?: HeaderMap; rocketApiKey?: string } | undefined,
): string {
  const key =
    request?.rocketApiKey ?? extractApiKeyFromHeaders(request?.headers ?? {});
  if (!key) {
    throw new UnauthorizedException(MISSING_API_KEY_MESSAGE);
  }
  return key;
}
