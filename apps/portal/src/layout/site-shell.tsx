import { Button, cn } from '@pharmaplex/ui';
import { Link, useRouterState } from '@tanstack/react-router';
import { ShoppingCart, User } from 'lucide-react';
import type { ReactNode } from 'react';
import { useServiceStatus } from '../features/status/use-service-status';
import { useCart } from '../features/shop/cart';
import { PREVIEW_ENABLED } from '../preview/flag';
import { PreviewBanner } from '../preview/parts';
import { isActive, SITE_NAV } from './site-nav';

/**
 * The storefront frame: header with navigation, cart and account, the page,
 * and a footer. Built mobile-first: most customers will order from a phone.
 */
export function SiteShell({ children }: { children: ReactNode }) {
  const path = useRouterState({ select: (s) => s.location.pathname });
  const status = useServiceStatus();
  const cartCount = useCart().reduce((n, l) => n + l.packs, 0);
  // Only business ordering is still a preview (P7).
  const preview = PREVIEW_ENABLED && path.startsWith('/b2b');

  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-10 border-b border-border bg-background/95 backdrop-blur">
        {preview && <PreviewBanner />}
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3">
          <Link to="/" className="flex items-center gap-2 font-bold tracking-tight">
            <span
              className="grid size-8 place-items-center rounded-lg bg-primary text-lg font-black text-primary-foreground"
              aria-hidden
            >
              ℞
            </span>
            PharmaPlex
          </Link>
          <nav className="hidden items-center gap-1 md:flex" aria-label="Main">
            {SITE_NAV.map((link) => (
              <Link
                key={link.to}
                to={link.to}
                className={cn(
                  'rounded-md px-3 py-2 text-sm hover:bg-accent',
                  isActive(link.to, path) && 'bg-accent font-semibold text-accent-foreground',
                )}
              >
                {link.label}
              </Link>
            ))}
          </nav>
          <div className="flex items-center gap-1">
            <Button variant="ghost" size="icon" asChild aria-label="Account">
              <Link to="/account">
                <User />
              </Link>
            </Button>
            <Button variant="outline" size="sm" asChild>
              <Link to="/cart">
                <ShoppingCart /> Cart
                {cartCount > 0 && (
                  <span className="rounded-full bg-primary px-1.5 text-xs text-primary-foreground tabular-nums">
                    {cartCount}
                  </span>
                )}
              </Link>
            </Button>
          </div>
        </div>
        <nav className="flex gap-1 overflow-x-auto px-2 pb-2 md:hidden" aria-label="Main (mobile)">
          {SITE_NAV.map((link) => (
            <Link
              key={link.to}
              to={link.to}
              className={cn(
                'flex items-center gap-1 rounded-full px-3 py-1.5 text-sm whitespace-nowrap',
                isActive(link.to, path) ? 'bg-primary text-primary-foreground' : 'bg-muted',
              )}
            >
              <link.icon className="size-4" aria-hidden /> {link.label}
            </Link>
          ))}
        </nav>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8">{children}</main>

      <footer className="border-t border-border bg-muted/40">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-4 py-6 text-sm text-muted-foreground">
          <p>Prescription medicines are dispensed only against a valid prescription, checked by a pharmacist.</p>
          <p className="flex items-center gap-2" aria-live="polite">
            <span
              className={cn(
                'size-2 rounded-full',
                status.isSuccess ? 'bg-success' : status.isError ? 'bg-destructive' : 'bg-warning',
              )}
            />
            {status.isSuccess ? 'Service online' : status.isError ? 'Service unavailable' : 'Checking service…'}
          </p>
        </div>
      </footer>
    </div>
  );
}
