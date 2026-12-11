import { BadRequestException } from '@nestjs/common';
import { GraphQLError } from 'graphql';
import { formatGraphQLError } from './graphql.module.js';

describe('formatGraphQLError', () => {
  it('masks unexpected non-HttpException error messages while stripping stacktraces', () => {
    const formatted = formatGraphQLError(
      {
        message: 'SQLITE_ERROR: syntax error near secret table',
        extensions: {
          code: 'INTERNAL_SERVER_ERROR',
          stacktrace: ['at db.execute'],
          originalError: { message: 'secret' },
        },
      },
      new Error('SQLITE_ERROR: syntax error near secret table'),
    );

    expect(formatted.message).toBe('Internal server error');
    expect(formatted.extensions).toEqual({
      code: 'INTERNAL_SERVER_ERROR',
    });
  });

  it('preserves HttpException and safe validation error messages and maps status codes', () => {
    const badRequest = formatGraphQLError(
      {
        message: 'Validation failed',
        extensions: {},
      },
      new BadRequestException(['limit must be <= 25']),
    );
    expect(badRequest.message).toBe('limit must be <= 25');
    expect(badRequest.extensions).toEqual({
      code: 'BAD_USER_INPUT',
      httpStatus: 400,
    });

    const validationErr = formatGraphQLError(
      {
        message: 'Query depth exceeded',
        extensions: {
          code: 'BAD_USER_INPUT',
          stacktrace: ['line 1'],
        },
      },
      new GraphQLError('Query depth exceeded', {
        extensions: { code: 'BAD_USER_INPUT' },
      }),
    );
    expect(validationErr.message).toBe('Query depth exceeded');
    expect(validationErr.extensions).toEqual({ code: 'BAD_USER_INPUT' });
  });
});
