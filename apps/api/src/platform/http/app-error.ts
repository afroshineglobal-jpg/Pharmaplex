import { HttpException } from '@nestjs/common';
import type { ErrorCode } from '@pharmaplex/contracts';

/**
 * The one error type new code throws. It carries a stable code from
 * @pharmaplex/contracts (or a module code such as CD_LOCKED), an HTTP status
 * and an optional `details` payload for the client.
 *
 *   throw new AppError('NOT_FOUND', 404, 'No such shipment');
 *   throw AppError.conflict('VERSION_CONFLICT', 'The order changed; reload it');
 */
export class AppError extends HttpException {
  constructor(
    readonly code: ErrorCode,
    status: number,
    message: string,
    readonly details?: unknown,
  ) {
    super({ code, message, details }, status);
    this.name = 'AppError';
  }

  static badRequest(message: string, details?: unknown) {
    return new AppError('BAD_REQUEST', 400, message, details);
  }
  static validation(details: unknown, message = 'Some fields are not valid') {
    return new AppError('VALIDATION_FAILED', 422, message, details);
  }
  static unauthorized(message = 'Sign in to continue') {
    return new AppError('UNAUTHORIZED', 401, message);
  }
  static forbidden(message = 'You do not have permission to do this', code: ErrorCode = 'FORBIDDEN') {
    return new AppError(code, 403, message);
  }
  static notFound(message = 'Not found', code: ErrorCode = 'NOT_FOUND') {
    return new AppError(code, 404, message);
  }
  static conflict(code: ErrorCode, message: string, details?: unknown) {
    return new AppError(code, 409, message, details);
  }
  static locked(code: ErrorCode, message: string) {
    return new AppError(code, 423, message);
  }
}
