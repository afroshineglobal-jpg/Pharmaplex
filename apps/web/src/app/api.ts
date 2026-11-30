import { ApiClient } from '@pharmaplex/api-client';
import { getToken } from '../api';

/**
 * The v1 API client for new feature code. It shares the sign-in token with
 * the existing pages (src/api.ts), so one sign-in covers both.
 */
export const v1 = new ApiClient({
  getToken,
  // The token expired or was revoked: the existing sign-in page takes over.
  onUnauthorized: () => {
    window.location.hash = '#/';
  },
});
