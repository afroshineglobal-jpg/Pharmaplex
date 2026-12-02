import { QueryClientProvider } from '@tanstack/react-query';
import {
  createHashHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  redirect,
} from '@tanstack/react-router';
import { App as LegacyApp } from '../App';
import { DiagnosticsPage } from '../features/diagnostics/diagnostics-page';
import { IMPORTS_PREVIEW } from '../features/imports-preview/data';
import { ImportDetailPage } from '../features/imports-preview/import-detail-page';
import { ImportsListPage } from '../features/imports-preview/imports-list-page';
import { NewImportPage } from '../features/imports-preview/new-import-page';
import { CataloguePage } from '../features/commerce/catalogue-page';
import { OnlineOrdersPage } from '../features/online-orders/online-orders-page';
import { RxReviewsPage } from '../features/online-orders/rx-reviews-page';
import { CategoriesPage } from '../features/settings/categories-page';
import { IntegrationsPage } from '../features/settings/integrations-page';
import { OnlineSellingPage } from '../features/settings/online-selling-page';
import { CompanyPage } from '../features/settings/company-page';
import { LocationsPage } from '../features/settings/locations-page';
import { PaymentsPage } from '../features/settings/payments-page';
import { TaxPage } from '../features/settings/tax-page';
import { RolesPage } from '../features/settings/roles-page';
import { UsersPage } from '../features/settings/users-page';
import { AppShell } from '../layout/app-shell';
import { getToken } from '../api';
import { setCompany } from '../format';
import { queryClient } from './query-client';
import { useSession } from './session';

/**
 * Typed routes for the admin app (implementation architecture, section 3).
 *
 * - /system/... : new screens inside the AppShell, built from features/.
 * - everything else: the existing back office and till (src/App.tsx), unchanged,
 *   with its own sign-in and hash routes (#/stock, #/till, ...).
 *
 * Hash history keeps every existing link and bookmark working, and lets the
 * offline till load from the service worker without server routes.
 */
const rootRoute = createRootRoute({
  component: () => (
    <QueryClientProvider client={queryClient}>
      <Outlet />
    </QueryClientProvider>
  ),
});

function SignedInShell() {
  const session = useSession();
  if (session.isPending) return <div className="p-6 text-sm text-muted-foreground">Loading…</div>;
  if (!session.data) {
    window.location.hash = '#/';
    return null;
  }
  setCompany(session.data.tenant);
  return (
    <AppShell user={session.data}>
      <Outlet />
    </AppShell>
  );
}

const systemRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/system',
  beforeLoad: () => {
    if (!getToken()) throw redirect({ to: '/' });
  },
  component: SignedInShell,
});

const systemIndexRoute = createRoute({
  getParentRoute: () => systemRoute,
  path: '/',
  beforeLoad: () => {
    throw redirect({ to: '/system/diagnostics' });
  },
});

const diagnosticsRoute = createRoute({
  getParentRoute: () => systemRoute,
  path: '/diagnostics',
  component: DiagnosticsPage,
});

const settingsRoute = createRoute({ getParentRoute: () => systemRoute, path: '/settings', component: CompanyPage });
const locationsRoute = createRoute({ getParentRoute: () => systemRoute, path: '/locations', component: LocationsPage });
const taxRoute = createRoute({ getParentRoute: () => systemRoute, path: '/tax', component: TaxPage });
const paymentsRoute = createRoute({ getParentRoute: () => systemRoute, path: '/payments', component: PaymentsPage });
const categoriesRoute = createRoute({
  getParentRoute: () => systemRoute,
  path: '/categories',
  component: CategoriesPage,
});
const onlineSellingRoute = createRoute({
  getParentRoute: () => systemRoute,
  path: '/online-selling',
  component: OnlineSellingPage,
});
const integrationsRoute = createRoute({
  getParentRoute: () => systemRoute,
  path: '/integrations',
  component: IntegrationsPage,
});
const onlineOrdersRoute = createRoute({
  getParentRoute: () => systemRoute,
  path: '/online-orders',
  component: OnlineOrdersPage,
});
const rxReviewsRoute = createRoute({
  getParentRoute: () => systemRoute,
  path: '/rx-reviews',
  component: RxReviewsPage,
});
const catalogueRoute = createRoute({ getParentRoute: () => systemRoute, path: '/catalogue', component: CataloguePage });
const usersRoute = createRoute({ getParentRoute: () => systemRoute, path: '/users', component: UsersPage });
const rolesRoute = createRoute({ getParentRoute: () => systemRoute, path: '/roles', component: RolesPage });

// Imports preview (staging build only, see features/imports-preview/data.ts).
const notFound = () => {
  throw redirect({ to: '/system/diagnostics' });
};
const importsRoute = createRoute({
  getParentRoute: () => systemRoute,
  path: '/imports',
  beforeLoad: IMPORTS_PREVIEW ? undefined : notFound,
  component: ImportsListPage,
});
const newImportRoute = createRoute({
  getParentRoute: () => systemRoute,
  path: '/imports/new',
  beforeLoad: IMPORTS_PREVIEW ? undefined : notFound,
  component: NewImportPage,
});
const importDetailRoute = createRoute({
  getParentRoute: () => systemRoute,
  path: '/imports/$importId',
  beforeLoad: IMPORTS_PREVIEW ? undefined : notFound,
  component: ImportDetailPage,
});

const legacyIndexRoute = createRoute({ getParentRoute: () => rootRoute, path: '/', component: LegacyApp });
const legacyRoute = createRoute({ getParentRoute: () => rootRoute, path: '$', component: LegacyApp });

const routeTree = rootRoute.addChildren([
  systemRoute.addChildren([
    systemIndexRoute,
    diagnosticsRoute,
    settingsRoute,
    locationsRoute,
    taxRoute,
    onlineSellingRoute,
    integrationsRoute,
    catalogueRoute,
    onlineOrdersRoute,
    rxReviewsRoute,
    paymentsRoute,
    categoriesRoute,
    usersRoute,
    rolesRoute,
    importsRoute,
    newImportRoute,
    importDetailRoute,
  ]),
  legacyIndexRoute,
  legacyRoute,
]);

export const router = createRouter({ routeTree, history: createHashHistory(), defaultPreload: 'intent' });

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
