import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { Observable } from 'rxjs';
import type { AuthContext } from '../../auth/auth.types';
import { RequestContext } from '@pharmaplex/platform';

/**
 * Runs each handler inside a RequestContext built from the request id and
 * the verified token (the auth guard has already run). Everything the handler
 * calls can then read RequestContext.current().
 */
@Injectable()
export class RequestContextInterceptor implements NestInterceptor {
  intercept(ctx: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (ctx.getType() !== 'http') return next.handle();
    const req = ctx.switchToHttp().getRequest<FastifyRequest & { auth?: AuthContext }>();
    const auth = req.auth;
    const data = {
      requestId: String(req.id),
      tenantId: auth?.tenantId ?? null,
      userId: auth?.userId ?? null,
      role: auth?.role ?? null,
      permissions: auth?.permissions ?? [],
      locationId: auth?.locationId ?? null,
    };
    // Subscribe inside run() so async work started by the handler keeps the context.
    return new Observable((subscriber) => RequestContext.run(data, () => next.handle().subscribe(subscriber)));
  }
}
