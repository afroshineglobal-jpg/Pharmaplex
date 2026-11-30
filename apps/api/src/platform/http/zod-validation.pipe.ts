import { PipeTransform } from '@nestjs/common';
import type { FieldIssue } from '@pharmaplex/contracts';
import type { ZodSchema } from 'zod';
import { AppError } from './app-error';

/**
 * Validates a v1 body, query or param with its contract schema.
 * Failure is 422 VALIDATION_FAILED with one entry per field problem.
 *
 *   create(@Body(new ZodValidationPipe(createShipmentSchema)) body: CreateShipment)
 *
 * Existing /api routes keep using common/zod.pipe.ts (400), as the web app expects.
 */
export class ZodValidationPipe<T> implements PipeTransform<unknown, T> {
  constructor(private readonly schema: ZodSchema<T>) {}

  transform(value: unknown): T {
    const result = this.schema.safeParse(value);
    if (result.success) return result.data;
    const issues: FieldIssue[] = result.error.issues.map((i) => ({ path: i.path, message: i.message, code: i.code }));
    throw AppError.validation({ issues });
  }
}
