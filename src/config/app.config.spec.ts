import { describe, expect, it } from 'vitest';
import { appConfigSchema } from './app.config.js';

describe('appConfigSchema GraphiQL/introspection defaults', () => {
  it('keeps both off in production by default', () => {
    const config = appConfigSchema.parse({ nodeEnv: 'production' });
    expect(config.enableGraphiql).toBe(false);
    expect(config.enableGraphqlIntrospection).toBe(false);
  });

  it('enables introspection when GraphiQL is enabled in production', () => {
    const config = appConfigSchema.parse({
      nodeEnv: 'production',
      enableGraphiql: 'true',
    });
    expect(config.enableGraphiql).toBe(true);
    expect(config.enableGraphqlIntrospection).toBe(true);
  });

  it('honors an explicit introspection opt-out even with GraphiQL on', () => {
    const config = appConfigSchema.parse({
      nodeEnv: 'production',
      enableGraphiql: 'true',
      enableGraphqlIntrospection: 'false',
    });
    expect(config.enableGraphqlIntrospection).toBe(false);
  });
});
