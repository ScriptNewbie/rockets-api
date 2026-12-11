import {
  BadRequestException,
  HttpException,
  HttpStatus,
  ServiceUnavailableException,
} from '@nestjs/common';
import { CircuitOpenError, ResilienceTimeoutError } from '@nestjs/resilience';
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

  it('maps ResilienceTimeoutError and CircuitOpenError with retryAfter and safe messages', () => {
    const timeoutErr = new ResilienceTimeoutError('rocketLaunchLive:launches', 100);
    const wrappedTimeout = new GraphQLError('The operation timed out', {
      originalError: timeoutErr,
      path: ['launches'],
      extensions: {
        code: 'TIMEOUT',
        httpStatus: 504,
      },
    });
    const formattedTimeout = formatGraphQLError(
      {
        message: wrappedTimeout.message,
        path: ['launches'],
        extensions: {
          code: 'TIMEOUT',
          httpStatus: 504,
          stacktrace: ['at policy'],
        },
      },
      wrappedTimeout,
    );
    expect(formattedTimeout).toEqual({
      message: 'The operation timed out',
      locations: undefined,
      path: ['launches'],
      extensions: {
        code: 'TIMEOUT',
        httpStatus: 504,
      },
    });

    const rawTimeoutFormatted = formatGraphQLError(
      {
        message: timeoutErr.message,
        path: ['launches'],
        extensions: { code: 'INTERNAL_SERVER_ERROR' },
      },
      new GraphQLError(timeoutErr.message, {
        originalError: timeoutErr,
        path: ['launches'],
      }),
    );
    expect(rawTimeoutFormatted.message).toBe('The operation timed out');
    expect(rawTimeoutFormatted.extensions).toEqual({
      code: 'TIMEOUT',
      httpStatus: 504,
    });

    const circuitErr = new CircuitOpenError('rocketLaunchLive:launches', 4200);
    const wrappedCircuit = new GraphQLError(circuitErr.message, {
      originalError: circuitErr,
      path: ['launches'],
    });
    const formattedCircuit = formatGraphQLError(
      {
        message: circuitErr.message,
        path: ['launches'],
        extensions: { code: 'INTERNAL_SERVER_ERROR' },
      },
      wrappedCircuit,
    );
    expect(formattedCircuit.message).toBe('Service temporarily unavailable');
    expect(formattedCircuit.extensions).toEqual({
      code: 'CIRCUIT_OPEN',
      httpStatus: 503,
      retryAfter: 5,
    });
  });

  it('preserves explicit INDEX_WARMING_UP, UPSTREAM_RATE_LIMITED, and RATE_LIMITED codes with retryAfter', () => {
    const warming = formatGraphQLError(
      { message: 'Warming up', extensions: {} },
      new ServiceUnavailableException({
        statusCode: HttpStatus.SERVICE_UNAVAILABLE,
        code: 'INDEX_WARMING_UP',
        message: 'Launch identifier index is still syncing historical launches.',
        retryAfter: 2,
      }),
    );
    expect(warming.extensions).toEqual({
      code: 'INDEX_WARMING_UP',
      httpStatus: 503,
      retryAfter: 2,
    });

    const upstream429 = formatGraphQLError(
      { message: 'Upstream limit', extensions: {} },
      new HttpException(
        {
          statusCode: HttpStatus.TOO_MANY_REQUESTS,
          code: 'UPSTREAM_RATE_LIMITED',
          message: 'Upstream RocketLaunch.Live rate limit exceeded.',
        },
        HttpStatus.TOO_MANY_REQUESTS,
      ),
    );
    expect(upstream429.extensions).toEqual({
      code: 'UPSTREAM_RATE_LIMITED',
      httpStatus: 429,
    });

    const local429 = formatGraphQLError(
      { message: 'Rate limit exceeded', extensions: {} },
      new HttpException(
        {
          statusCode: HttpStatus.TOO_MANY_REQUESTS,
          code: 'RATE_LIMITED',
          message: 'Rate limit exceeded. Please retry later.',
          retryAfter: 60,
        },
        HttpStatus.TOO_MANY_REQUESTS,
      ),
    );
    expect(local429.extensions).toEqual({
      code: 'RATE_LIMITED',
      httpStatus: 429,
      retryAfter: 60,
    });
  });
});
