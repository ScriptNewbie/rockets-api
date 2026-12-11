import { extractApiKeyFromHeaders } from './api-key.util.js';

describe('extractApiKeyFromHeaders', () => {
  it('extracts Bearer token from authorization header case-insensitively', () => {
    expect(
      extractApiKeyFromHeaders({ authorization: 'Bearer secret-key-123' }),
    ).toBe('secret-key-123');
    expect(
      extractApiKeyFromHeaders({ Authorization: 'bearer  abc-def  ' }),
    ).toBe('abc-def');
  });

  it('falls back to X-API-Key when Authorization is absent or empty', () => {
    expect(extractApiKeyFromHeaders({ 'x-api-key': 'header-key-456' })).toBe(
      'header-key-456',
    );
    expect(
      extractApiKeyFromHeaders({
        authorization: 'Bearer   ',
        'X-API-Key': '  fallback-key  ',
      }),
    ).toBe('fallback-key');
  });

  it('prefers Bearer token when both headers are provided', () => {
    expect(
      extractApiKeyFromHeaders({
        authorization: 'Bearer primary-key',
        'x-api-key': 'secondary-key',
      }),
    ).toBe('primary-key');
  });

  it('returns null when no valid key header is present', () => {
    expect(extractApiKeyFromHeaders({})).toBeNull();
    expect(extractApiKeyFromHeaders({ authorization: 'Basic abc' })).toBeNull();
    expect(extractApiKeyFromHeaders({ 'x-api-key': '   ' })).toBeNull();
  });
});
