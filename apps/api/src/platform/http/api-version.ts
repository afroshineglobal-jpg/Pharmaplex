import { Controller, applyDecorators } from '@nestjs/common';

/** Routes with this prefix follow the v1 API standards: envelopes and error codes. */
export const V1_PREFIX = '/api/v1/';

/** True when a request URL is a v1 route (envelope and v1 error format apply). */
export const isV1Url = (url: string | undefined) => !!url && (url.startsWith(V1_PREFIX) || url === '/api/v1');

/**
 * Controller for a v1 resource: `@ApiController('cd/dispense-authorisations')`
 * serves `/api/v1/cd/dispense-authorisations`. Responses are wrapped as
 * `{ data, meta }` and errors as `{ error: { code, message, details, requestId } }`.
 */
export const ApiController = (path: string) => applyDecorators(Controller({ path, version: '1' }));
