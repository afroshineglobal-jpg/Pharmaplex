import { Building2, Home, type LucideIcon, PackageSearch, ShoppingBag, Truck } from 'lucide-react';

export interface SiteLink {
  label: string;
  to: '/' | '/shop' | '/b2b' | '/track' | '/cart' | '/account';
  icon: LucideIcon;
}

/** The storefront's main navigation, in display order. */
export const SITE_NAV: SiteLink[] = [
  { label: 'Home', to: '/', icon: Home },
  { label: 'Shop', to: '/shop', icon: ShoppingBag },
  { label: 'For businesses', to: '/b2b', icon: Building2 },
  { label: 'Track an order', to: '/track', icon: Truck },
];

/** Pages that exist in the portal; the router builds one route for each. */
export const PORTAL_PAGES = ['/', '/shop', '/cart', '/account', '/b2b', '/track'] as const;

/** True when the link should look active for the current path. */
export const isActive = (to: SiteLink['to'], path: string) =>
  to === '/' ? path === '/' : path === to || path.startsWith(`${to}/`);

export const SEARCH_ICON = PackageSearch;
