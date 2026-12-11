import { vi } from 'vitest';
import {
  BadGatewayException,
  BadRequestException,
  HttpException,
  HttpStatus,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { CircuitOpenError, ResilienceTimeoutError } from '@nestjs/resilience';
import { GraphQLError } from 'graphql';
import { formatGraphQLError } from './graphql.module.js';

describe('formatGraphQLError', () => {
  it('masks unexpected non-HttpException error messages while stripping stacktraces', () => {
    const logSpy = vi
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);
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
    // The masked cause is still logged server-side.
    expect(logSpy).toHaveBeenCalledWith(
      expect.stringContaining('SQLITE_ERROR: syntax error near secret table'),
      expect.any(String),
    );
    logSpy.mockRestore();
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
    const timeoutErr = new ResilienceTimeoutError(100, 'rocketLaunchLive:launches');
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

  it('preserves UPSTREAM_INVALID_RESPONSE and UPSTREAM_UNREACHABLE codes and strips redundant status extension', () => {
    const invalidResponse = formatGraphQLError(
      {
        message: 'Bad Gateway',
        extensions: {
          code: 'INTERNAL_SERVER_ERROR',
          status: 502,
          stacktrace: ['at RocketLaunchClient'],
        },
      },
      new BadGatewayException({
        statusCode: HttpStatus.BAD_GATEWAY,
        code: 'UPSTREAM_INVALID_RESPONSE',
        message:
          'RocketLaunch.Live /vehicles unexpectedly returned an HTML page instead of JSON.',
      }),
    );

    expect(invalidResponse.message).toBe(
      'RocketLaunch.Live /vehicles unexpectedly returned an HTML page instead of JSON.',
    );
    expect(invalidResponse.extensions).toEqual({
      code: 'UPSTREAM_INVALID_RESPONSE',
      httpStatus: 502,
    });

    const unreachable = formatGraphQLError(
      {
        message: 'Bad Gateway',
        extensions: { code: 'INTERNAL_SERVER_ERROR', status: 502 },
      },
      new BadGatewayException({
        statusCode: HttpStatus.BAD_GATEWAY,
        code: 'UPSTREAM_UNREACHABLE',
        message: 'Failed to communicate with RocketLaunch.Live upstream.',
      }),
    );

    expect(unreachable.extensions).toEqual({
      code: 'UPSTREAM_UNREACHABLE',
      httpStatus: 502,
    });
  });

  it('passes Apollo persisted-query codes through without logging them as server errors', () => {
    const logSpy = vi
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);
    const formatted = formatGraphQLError(
      {
        message: 'PersistedQueryNotFound',
        extensions: { code: 'PERSISTED_QUERY_NOT_FOUND' },
      },
      new GraphQLError('PersistedQueryNotFound', {
        extensions: { code: 'PERSISTED_QUERY_NOT_FOUND' },
      }),
    );

    expect(formatted.message).toBe('PersistedQueryNotFound');
    expect(formatted.extensions).toEqual({ code: 'PERSISTED_QUERY_NOT_FOUND' });
    expect(logSpy).not.toHaveBeenCalled();
    logSpy.mockRestore();
  });
});
