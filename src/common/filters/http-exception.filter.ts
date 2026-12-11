import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Request, Response } from 'express';

const STATUS_TO_CODE: Record<number, string> = {
  [HttpStatus.BAD_REQUEST]: 'BAD_REQUEST',
  [HttpStatus.UNAUTHORIZED]: 'UNAUTHORIZED',
  [HttpStatus.FORBIDDEN]: 'FORBIDDEN',
  [HttpStatus.NOT_FOUND]: 'NOT_FOUND',
  [HttpStatus.UNPROCESSABLE_ENTITY]: 'VALIDATION_ERROR',
  [HttpStatus.TOO_MANY_REQUESTS]: 'RATE_LIMITED',
  [HttpStatus.BAD_GATEWAY]: 'UPSTREAM_ERROR',
  [HttpStatus.SERVICE_UNAVAILABLE]: 'SERVICE_UNAVAILABLE',
  [HttpStatus.GATEWAY_TIMEOUT]: 'TIMEOUT',
  [HttpStatus.INTERNAL_SERVER_ERROR]: 'INTERNAL_SERVER_ERROR',
};

const STATUS_TO_LABEL: Record<number, string> = {
  [HttpStatus.BAD_REQUEST]: 'Bad Request',
  [HttpStatus.UNAUTHORIZED]: 'Unauthorized',
  [HttpStatus.FORBIDDEN]: 'Forbidden',
  [HttpStatus.NOT_FOUND]: 'Not Found',
  [HttpStatus.UNPROCESSABLE_ENTITY]: 'Unprocessable Entity',
  [HttpStatus.TOO_MANY_REQUESTS]: 'Too Many Requests',
  [HttpStatus.BAD_GATEWAY]: 'Bad Gateway',
  [HttpStatus.SERVICE_UNAVAILABLE]: 'Service Unavailable',
  [HttpStatus.GATEWAY_TIMEOUT]: 'Gateway Timeout',
  [HttpStatus.INTERNAL_SERVER_ERROR]: 'Internal Server Error',
};

function isGraphqlRequest(request: Request): boolean {
  const rawPath = (request.path || request.originalUrl || request.url || '')
    .split(/[?#]/)[0]
    .replace(/\/+$/, '');
  // Express routing is case-insensitive, so /GraphQL reaches Apollo too.
  return rawPath.toLowerCase() === '/graphql';
}

/**
 * Formats HTTP exceptions into a uniform REST JSON envelope (or GraphQL errors envelope on /graphql).
 */
@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(HttpExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    if (host.getType() !== 'http') {
      throw exception;
    }

    const ctx = host.switchToHttp();
    const request = ctx.getRequest<Request>();
    const response = ctx.getResponse<Response>();

    if (response.headersSent) {
      return;
    }

    let statusCode = HttpStatus.INTERNAL_SERVER_ERROR;
    let code = 'INTERNAL_SERVER_ERROR';
    let error = 'Internal Server Error';
    let message: string | string[] = 'An unexpected error occurred';
    let retryAfter: number | undefined;

    if (exception instanceof HttpException) {
      statusCode = exception.getStatus();
      code = STATUS_TO_CODE[statusCode] ?? `HTTP_${statusCode}`;
      error = STATUS_TO_LABEL[statusCode] ?? 'Error';

      const body = exception.getResponse();
      if (
        statusCode === HttpStatus.SERVICE_UNAVAILABLE &&
        body &&
        typeof body === 'object' &&
        'status' in body &&
        'details' in body &&
        ('info' in body || 'error' in body)
      ) {
        response.status(statusCode).json(body);
        return;
      }

      if (typeof body === 'string') {
        message = body;
      } else if (body && typeof body === 'object') {
        const record = body as Record<string, unknown>;
        if (typeof record.code === 'string') {
          code = record.code;
        }
        if (typeof record.error === 'string') {
          error = record.error;
        }
        if (
          typeof record.message === 'string' ||
          Array.isArray(record.message)
        ) {
          message = record.message as string | string[];
        }
        if (
          typeof record.retryAfter === 'number' &&
          Number.isFinite(record.retryAfter)
        ) {
          retryAfter = record.retryAfter;
          if (
            !response.headersSent &&
            (typeof response.getHeader !== 'function' ||
              !response.getHeader('Retry-After'))
          ) {
            response.setHeader('Retry-After', String(record.retryAfter));
          }
        }
      }
    } else if (exception instanceof Error) {
      this.logger.error(
        `Unhandled HTTP exception on ${request.method} ${request.url}: ${exception.message}`,
        exception.stack,
      );
    } else {
      this.logger.error(
        `Unhandled non-Error exception on ${request.method} ${request.url}`,
      );
    }

    if (isGraphqlRequest(request)) {
      const gqlCode = code === 'UNAUTHORIZED' ? 'UNAUTHENTICATED' : code;
      response.status(statusCode).json({
        errors: [
          {
            message: Array.isArray(message) ? message.join('; ') : message,
            extensions: {
              code: gqlCode,
              httpStatus: statusCode,
              ...(retryAfter !== undefined ? { retryAfter } : {}),
            },
          },
        ],
      });
      return;
    }

    response.status(statusCode).json({
      statusCode,
      code,
      error,
      message,
      timestamp: new Date().toISOString(),
      path: request.url,
    });
  }
}
