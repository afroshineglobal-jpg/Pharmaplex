import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import type { ApiSuccess, CursorPage } from '@pharmaplex/contracts';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { map, type Observable } from 'rxjs';
import { isV1Url } from './api-version';

const isCursorPage = (v: unknown): v is CursorPage<unknown> =>
  typeof v === 'object' && v !== null && Array.isArray((v as CursorPage<unknown>).items) && 'nextCursor' in v;

/**
 * Wraps v1 responses as `{ data, meta: { requestId, nextCursor? } }`.
 * A handler returning a CursorPage gets `data = items` and `meta.nextCursor`.
 * 204 responses and existing /api routes pass through untouched.
 */
@Injectable()
export class EnvelopeInterceptor implements NestInterceptor {
  intercept(ctx: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (ctx.getType() !== 'http') return next.handle();
    const req = ctx.switchToHttp().getRequest<FastifyRequest>();
    if (!isV1Url(req.url)) return next.handle();
    const reply = ctx.switchToHttp().getResponse<FastifyReply>();

    return next.handle().pipe(
      map((value): unknown => {
        if (reply.statusCode === 204) return undefined;
        const requestId = String(req.id);
        if (isCursorPage(value)) {
          return { data: value.items, meta: { requestId, nextCursor: value.nextCursor } } satisfies ApiSuccess<
            unknown[]
          >;
        }
        return { data: value ?? null, meta: { requestId } } satisfies ApiSuccess<unknown>;
      }),
    );
  }
}
