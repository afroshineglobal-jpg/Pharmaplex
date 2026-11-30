import { describe, expect, it } from 'vitest';
import { isActive, PORTAL_PAGES, SITE_NAV } from './site-nav';

describe('site navigation', () => {
  it('links only to pages the portal has', () => {
    for (const link of SITE_NAV) expect(PORTAL_PAGES).toContain(link.to);
  });

  it('marks the home link active only on the home page', () => {
    expect(isActive('/', '/')).toBe(true);
    expect(isActive('/', '/shop')).toBe(false);
  });

  it('marks a section active on its own sub-pages', () => {
    expect(isActive('/shop', '/shop/paracetamol')).toBe(true);
    expect(isActive('/shop', '/shopping')).toBe(false);
  });
});
