/**
 * The storefront preview: a clickable walk-through of the online-customer and
 * B2B flows (Commerce phases P5 to P7) with sample data held in the browser.
 * Nothing here calls the API or touches real stock, orders or accounts.
 *
 * It is switched on only in the staging build (VITE_PORTAL_PREVIEW=true, set in
 * infra/docker/gateway/Dockerfile). Production builds keep the placeholders.
 * The real features replace this folder when their phases are built.
 */
export const PREVIEW_ENABLED = import.meta.env.VITE_PORTAL_PREVIEW === 'true';
