import { QueryClientProvider } from '@tanstack/react-query';
import { createRootRoute, createRoute, createRouter, Outlet } from '@tanstack/react-router';
import { SiteShell } from '../layout/site-shell';
import { PreviewB2bPage } from '../preview/b2b';
import { PREVIEW_ENABLED } from '../preview/flag';
import { PreviewProvider } from '../preview/store';
import { AccountPage } from '../features/shop/account-page';
import { CartPage } from '../features/shop/cart-page';
import { CheckoutPage } from '../features/shop/checkout-page';
import { ProductPage } from '../features/shop/product-page';
import { ShopPage } from '../features/shop/shop-page';
import { TrackPage } from '../features/shop/track-page';
import { B2bPage } from '../routes/b2b';
import { HomePage } from '../routes/home';
import { NotFoundPage } from '../routes/not-found';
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

// The online shop is real (P6). Business ordering is still the clickable preview on
// staging (see preview/flag.ts) until distribution (P7) is built.
const page = <T,>(preview: T, placeholder: T) => (PREVIEW_ENABLED ? preview : placeholder);

// Each route is written out so its path stays a literal type: <Link to="/shop"> is then checked.
const homeRoute = createRoute({ getParentRoute: () => rootRoute, path: '/', component: HomePage });
const shopRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/shop',
  component: ShopPage,
});
const productRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/shop/$productId',
  component: ProductPage,
});
const cartRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/cart',
  component: CartPage,
});
const checkoutRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/checkout',
  component: CheckoutPage,
});
const accountRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/account',
  component: AccountPage,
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
  component: TrackPage,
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
