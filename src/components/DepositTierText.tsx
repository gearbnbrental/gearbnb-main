import { useDepositTierPhrase } from '../context/useDepositTiers';

/** The RMS's current deposit ladder as one phrase, for use inside JSX text (see useDepositTierPhrase). */
export default function DepositTierText() {
  return <>{useDepositTierPhrase()}</>;
}
