import { ApiClient } from '@pharmaplex/api-client';

/**
 * The portal's v1 API client. Customer sign-in (phone and one-time code,
 * portal token with aud=portal) arrives in P1; until then calls are anonymous.
 */
export const v1 = new ApiClient({ getToken: () => null });
