import { createContext } from 'react';
import type { DepositTier } from '../utils/securityDeposit';

/**
 * The deposit tiers as the site knows them right now.
 *   loading:     not loaded yet (show the deposit as loading, never a made-up amount)
 *   ready:       the RMS's current ladder (refreshed about every 60 seconds)
 *   unavailable: never loaded, or the RMS answered with an invalid ladder (say the deposit is confirmed at booking)
 */
export type DepositTiersState =
  | { status: 'loading'; tiers: null }
  | { status: 'ready'; tiers: DepositTier[] }
  | { status: 'unavailable'; tiers: null };

export const DEPOSIT_TIERS_LOADING: DepositTiersState = { status: 'loading', tiers: null };

export const DepositTiersContext = createContext<DepositTiersState>(DEPOSIT_TIERS_LOADING);
