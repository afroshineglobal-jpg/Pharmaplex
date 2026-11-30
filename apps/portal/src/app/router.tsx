import { QueryClientProvider } from '@tanstack/react-query';
import { createRootRoute, createRoute, createRouter, Outlet } from '@tanstack/react-router';
import { SiteShell } from '../layout/site-shell';
import { PreviewAccountPage } from '../preview/account';
import { PreviewB2bPage } from '../preview/b2b';
import { PreviewCartPage } from '../preview/cart';
import { PreviewCheckoutPage } from '../preview/checkout';
import { PREVIEW_ENABLED } from '../preview/flag';
import { PreviewProductPage } from '../preview/product';
import { PreviewShopPage } from '../preview/shop';
import { PreviewProvider } from '../preview/store';
import { PreviewTrackPage } from '../preview/track';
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
      <PreviewProvider>
        <SiteShell>
          <Outlet />
        </SiteShell>
      </PreviewProvider>
    </QueryClientProvider>
  ),
  notFoundComponent: NotFoundPage,
});

// The staging build swaps in the clickable preview of the commerce flows (see preview/flag.ts).
const page = <T,>(preview: T, placeholder: T) => (PREVIEW_ENABLED ? preview : placeholder);

// Each route is written out so its path stays a literal type: <Link to="/shop"> is then checked.
const homeRoute = createRoute({ getParentRoute: () => rootRoute, path: '/', component: HomePage });
const shopRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/shop',
  component: page(PreviewShopPage, ShopPage),
});
const productRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/shop/$productId',
  component: page(PreviewProductPage, NotFoundPage),
});
const cartRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/cart',
  component: page(PreviewCartPage, CartPage),
});
const checkoutRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/checkout',
  component: page(PreviewCheckoutPage, NotFoundPage),
});
const accountRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/account',
  component: page(PreviewAccountPage, AccountPage),
});
const b2bRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/b2b',
  component: page(PreviewB2bPage, B2bPage),
});
const trackRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/track',
  validateSearch: (search: Record<string, unknown>): { order?: string } =>
    typeof search.order === 'string' && search.order ? { order: search.order } : {},
  component: page(PreviewTrackPage, TrackPage),
});

const routeTree = rootRoute.addChildren([
  homeRoute,
  shopRoute,
  productRoute,
  cartRoute,
  checkoutRoute,
  accountRoute,
  b2bRoute,
  trackRoute,
]);

// The storefront is served at "/" in production and under "/shop/" on the
// staging host; Vite's base (set at build time) tells the router which.
const basepath = import.meta.env.BASE_URL.replace(/\/$/, '') || '/';

export const router = createRouter({ routeTree, basepath, defaultPreload: 'intent', scrollRestoration: true });

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
