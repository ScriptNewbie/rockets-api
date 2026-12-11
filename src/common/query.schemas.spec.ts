import { describe, expect, it } from 'vitest';
import { idParamSchema } from './query.schemas.js';

describe('idParamSchema', () => {
  it('accepts plain positive integers as strings or numbers', () => {
    expect(idParamSchema.parse('1000')).toBe(1000);
    expect(idParamSchema.parse(' 42 ')).toBe(42);
    expect(idParamSchema.parse(7)).toBe(7);
  });

  it.each(['1e3', '0x10', '1.0', '007', '0', '-1', '', '9007199254740993'])(
    'rejects %j instead of coercing it',
    (raw) => {
      expect(idParamSchema.safeParse(raw).success).toBe(false);
    },
  );
});
