import { QueryClientProvider } from '@tanstack/react-query';
import { createRootRoute, createRoute, createRouter, Outlet } from '@tanstack/react-router';
import { SiteShell } from '../layout/site-shell';
import { AccountPage } from '../routes/account';
import { B2bPage } from '../routes/b2b';
import { CartPage } from '../routes/cart';
import { HomePage } from '../routes/home';
import { NotFoundPage } from '../routes/not-found';
import { ShopPage } from '../routes/shop';
import { TrackPage } from '../routes/track';
import { queryClient } from './query-client';

/**
 * The storefront's routes. Unlike the admin app, the portal uses real paths
 * (/shop, /cart) so pages can be shared and indexed; the server sends
 * index.html for any unknown path (nginx.conf).
 */
const rootRoute = createRootRoute({
  component: () => (
    <QueryClientProvider client={queryClient}>
      <SiteShell>
        <Outlet />
      </SiteShell>
    </QueryClientProvider>
  ),
  notFoundComponent: NotFoundPage,
});

// Each route is written out so its path stays a literal type: <Link to="/shop"> is then checked.
const homeRoute = createRoute({ getParentRoute: () => rootRoute, path: '/', component: HomePage });
const shopRoute = createRoute({ getParentRoute: () => rootRoute, path: '/shop', component: ShopPage });
const cartRoute = createRoute({ getParentRoute: () => rootRoute, path: '/cart', component: CartPage });
const accountRoute = createRoute({ getParentRoute: () => rootRoute, path: '/account', component: AccountPage });
const b2bRoute = createRoute({ getParentRoute: () => rootRoute, path: '/b2b', component: B2bPage });
const trackRoute = createRoute({ getParentRoute: () => rootRoute, path: '/track', component: TrackPage });

const routeTree = rootRoute.addChildren([homeRoute, shopRoute, cartRoute, accountRoute, b2bRoute, trackRoute]);

// The storefront is served at "/" in production and under "/shop/" on the
// staging host; Vite's base (set at build time) tells the router which.
const basepath = import.meta.env.BASE_URL.replace(/\/$/, '') || '/';

export const router = createRouter({ routeTree, basepath, defaultPreload: 'intent', scrollRestoration: true });

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
