import { useEffect, useState, type ReactNode } from 'react';
import { fetchDepositTiersFromRms } from '../utils/rmsApi';
import { parseDepositTiers } from '../utils/securityDeposit';
import { DEPOSIT_TIERS_LOADING, DepositTiersContext, type DepositTiersState } from './depositTiersState';

/** How often the tiers are fetched again, so a change in the RMS shows on the site within about a minute. */
export const DEPOSIT_TIERS_REFRESH_MS = 60_000;

/**
 * Loads the deposit tiers from the RMS (GET /api/customer/catalog/deposit-tiers) and keeps them current: again every
 * 60 seconds, and as soon as the tab is shown again after being hidden. Nothing is cached anywhere else: no browser
 * storage, no build-time copy in the app.
 *
 * A later request that fails (offline, RMS busy) keeps the last ladder the RMS sent; a response that fails validation
 * is never used and makes the tiers unavailable. Until a first valid ladder arrives the state is 'loading', and if the first attempt fails
 * it is 'unavailable' (the next refresh tries again).
 */
export function DepositTiersProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<DepositTiersState>(DEPOSIT_TIERS_LOADING);

  useEffect(() => {
    let cancelled = false;
    let controller: AbortController | null = null;

    async function load() {
      controller?.abort();
      const current = new AbortController();
      controller = current;
      let response: unknown;
      try {
        response = await fetchDepositTiersFromRms(current.signal);
      } catch (error) {
        if (cancelled || current.signal.aborted) return;
        console.warn('[DepositTiers] could not load the deposit tiers:', error);
        // The request failed (offline, RMS busy): keep the last ladder the RMS sent, if any.
        setState((previous) => (previous.status === 'ready' ? previous : { status: 'unavailable', tiers: null }));
        return;
      }
      if (cancelled || current.signal.aborted) return;
      const tiers = parseDepositTiers(response);
      // The RMS answered with something that isn't a valid ladder: never use it, and drop any older one.
      if (!tiers) console.warn('[DepositTiers] the RMS sent an invalid deposit ladder; it is not used');
      setState(tiers ? { status: 'ready', tiers } : { status: 'unavailable', tiers: null });
    }

    void load();
    const timer = window.setInterval(() => void load(), DEPOSIT_TIERS_REFRESH_MS);
    const onVisible = () => {
      if (document.visibilityState === 'visible') void load();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    return () => {
      cancelled = true;
      controller?.abort();
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
    };
  }, []);

  return <DepositTiersContext.Provider value={state}>{children}</DepositTiersContext.Provider>;
}
