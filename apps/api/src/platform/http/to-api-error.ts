import { HttpException, HttpStatus } from '@nestjs/common';
import type { ApiError, ErrorCode } from '@pharmaplex/contracts';
import { AppError } from './app-error';

const CODE_BY_STATUS: Record<number, ErrorCode> = {
  400: 'BAD_REQUEST',
  401: 'UNAUTHORIZED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  409: 'CONFLICT',
  412: 'PRECONDITION_FAILED',
  413: 'PAYLOAD_TOO_LARGE',
  422: 'VALIDATION_FAILED',
  423: 'LOCKED',
  429: 'RATE_LIMITED',
  503: 'SERVICE_UNAVAILABLE',
};

/** Prisma errors we can explain to a client without leaking internals. */
const PRISMA_ERRORS: Record<string, { status: number; code: ErrorCode; message: string }> = {
  P2002: { status: 409, code: 'CONFLICT', message: 'That already exists' },
  P2025: { status: 404, code: 'NOT_FOUND', message: 'Not found' },
  P2034: { status: 409, code: 'CONFLICT', message: 'Another change happened at the same time; try again' },
};

export interface MappedError {
  status: number;
  body: ApiError;
  /** True for 5xx: log with the stack, show the client a generic message. */
  unexpected: boolean;
}

/** Turns anything thrown into the v1 error envelope. Pure, so it is unit-tested. */
export function toApiError(exception: unknown, requestId: string): MappedError {
  if (exception instanceof AppError) {
    return {
      status: exception.getStatus(),
      body: {
        error: {
          code: exception.code,
          message: exception.message,
          ...(exception.details !== undefined && { details: exception.details }),
          requestId,
        },
      },
      unexpected: exception.getStatus() >= 500,
    };
  }

  if (exception instanceof HttpException) {
    const status = exception.getStatus();
    const response = exception.getResponse();
    const message =
      typeof response === 'string'
        ? response
        : typeof (response as { message?: unknown }).message === 'string'
          ? (response as { message: string }).message
          : exception.message;
    return {
      status,
      body: {
        error: { code: CODE_BY_STATUS[status] ?? (status >= 500 ? 'INTERNAL' : 'BAD_REQUEST'), message, requestId },
      },
      unexpected: status >= 500,
    };
  }

  const prismaCode = (exception as { code?: unknown } | null)?.code;
  if (typeof prismaCode === 'string' && PRISMA_ERRORS[prismaCode]) {
    const known = PRISMA_ERRORS[prismaCode];
    return {
      status: known.status,
      body: { error: { code: known.code, message: known.message, requestId } },
      unexpected: false,
    };
  }

  return {
    status: HttpStatus.INTERNAL_SERVER_ERROR,
    body: {
      error: {
        code: 'INTERNAL',
        message: 'Something went wrong on our side. Quote the request id if you report it.',
        requestId,
      },
    },
    unexpected: true,
  };
}
