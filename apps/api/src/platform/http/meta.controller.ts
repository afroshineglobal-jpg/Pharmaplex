import { Get, Inject } from '@nestjs/common';
import type { RequestContextInfo, ServiceInfo } from '@pharmaplex/contracts';
import { Public } from '../../auth/decorators';
import { APP_CONFIG, type AppConfig } from '../../config';
import { RequestContext } from '../context/request-context';
import { ApiController } from './api-version';

/**
 * The first v1 resource. It shows the v1 standards working end to end and
 * gives clients and smoke tests a cheap call.
 */
@ApiController('meta')
export class MetaController {
  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {}

  /** GET /api/v1/meta: service name, version and server time. */
  @Public()
  @Get()
  info(): ServiceInfo {
    return {
      service: 'pharmaplex-api',
      version: this.config.serviceVersion,
      environment: this.config.environment,
      time: new Date().toISOString(),
    };
  }

  /** GET /api/v1/meta/context: the tenant, user and location the server sees for this token. */
  @Get('context')
  context(): RequestContextInfo {
    const ctx = RequestContext.requireTenant();
    return {
      requestId: ctx.requestId,
      tenantId: ctx.tenantId,
      userId: ctx.userId,
      role: ctx.role ?? '',
      locationId: ctx.locationId,
    };
  }
}
