/**
 * The `#type=signup&…` part of the address an email link opened /login with. Supabase's client reads it and removes it
 * from the address bar, sometimes before the (separately loaded) login page has rendered, so it's remembered here first:
 * supabase.ts imports this file, which makes it run before the client exists. Only for a visit that STARTED on /login.
 */
let loginLandingHash = typeof window !== 'undefined' && window.location.pathname.replace(/\/$/, '') === '/login' ? window.location.hash : '';

export const getLoginLandingHash = (): string => loginLandingHash;

/** Once the login page has shown what the link was about, so it never comes back on a later visit to /login. */
export function forgetLoginLandingHash(): void {
  loginLandingHash = '';
}
