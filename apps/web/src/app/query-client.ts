import { ApiError, NetworkError } from '@pharmaplex/api-client';
import { QueryClient } from '@tanstack/react-query';

/**
 * One QueryClient for the app. Client errors (4xx) are not retried; network
 * failures and 5xx are retried twice. Data is fresh for 30 seconds unless a
 * screen asks for something else.
 */
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      refetchOnWindowFocus: true,
      retry: (count, error) => {
        if (error instanceof ApiError && error.status < 500) return false;
        return count < 2 || error instanceof NetworkError;
      },
    },
    mutations: { retry: false },
  },
});
