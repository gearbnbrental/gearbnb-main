import { useContext } from 'react';
import { depositTierSentence } from '../utils/securityDeposit';
import { DepositTiersContext, type DepositTiersState } from './depositTiersState';

/** The deposit tiers from the RMS (see DepositTiersProvider). */
export function useDepositTiers(): DepositTiersState {
  return useContext(DepositTiersContext);
}

/** Said instead of the amounts whenever the RMS's deposit tiers aren't loaded. */
export const DEPOSIT_TIERS_NOT_LOADED =
  'we show the amount in your cart and at checkout, and confirm it when you submit your booking';

/**
 * The deposit ladder as one phrase, from the RMS's current tiers: "<deposit> below <total>; <deposit> from <total> to
 * below <total>; ..." (whatever the RMS has). Without loaded tiers, a phrase with no amounts in it.
 */
export function useDepositTierPhrase(): string {
  const { tiers } = useDepositTiers();
  return tiers ? depositTierSentence(tiers) : DEPOSIT_TIERS_NOT_LOADED;
}
