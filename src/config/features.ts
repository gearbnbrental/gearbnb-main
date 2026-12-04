/**
 * Find A Campsite shows a "Coming Soon" screen until real campsites (with GearBnB-owned or
 * permitted photos) are in the RMS. While this is true, /campsites and every campsite address show
 * Coming Soon, the build fetches no campsites and makes no campsite pages, and /campsites stays out
 * of search results, the sitemap, llms.txt and the WebMCP tools. To launch, set LAUNCHED to true.
 *
 * The one exception: a local dev server started with VITE_CAMPSITE_SAMPLES=1 shows the real pages
 * with the sample campsites, for working on them. A build (`vite build`) is never a dev server, so
 * an uploaded site always follows LAUNCHED. import.meta.env is read defensively because
 * vite.config.ts imports config/pageMeta.ts (and so this file) outside Vite, where it doesn't exist.
 */
const LAUNCHED = false;
const env = (import.meta as { env?: { DEV?: boolean; VITE_CAMPSITE_SAMPLES?: string } }).env;
const DEV_PREVIEW = env?.DEV === true && env?.VITE_CAMPSITE_SAMPLES === '1';

export const CAMPSITES_COMING_SOON = !LAUNCHED && !DEV_PREVIEW;

/**
 * Guest checkout: booking without an account. Logging in stays the main choice; "Continue as a guest" is offered under it,
 * only on the way to checkout. Live since 2026-12-04. It needs the RMS to accept guest bookings, and "Allow anonymous
 * sign-ins" and "Allow manual linking" switched on in Supabase. If either ever goes off, set this to false and upload
 * again. A local dev server with VITE_GUEST_CHECKOUT=1 shows it even while this is false.
 */
const GUEST_CHECKOUT_LIVE = true;
const GUEST_DEV_PREVIEW = env?.DEV === true && (env as { VITE_GUEST_CHECKOUT?: string }).VITE_GUEST_CHECKOUT === '1';

export const GUEST_CHECKOUT = GUEST_CHECKOUT_LIVE || GUEST_DEV_PREVIEW;
