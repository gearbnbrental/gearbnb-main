import { useDepositTiers } from '../context/useDepositTiers';
import { formatCurrency } from '../utils/format';

/**
 * A deposit figure for the compact totals bars (catalog pages and cart): the amount when it's known; while the deposit
 * tiers are loading, a short placeholder; if they could not be loaded, "confirmed at booking" (the RMS works out the
 * real deposit when the booking is created). Never a made-up amount.
 */
export default function DepositAmount({ amount }: { amount: number | null }) {
  const { status } = useDepositTiers();
  if (amount !== null) return <>{formatCurrency(amount)}</>;
  if (status === 'unavailable') return <span className="font-medium text-ink-muted">confirmed at booking</span>;
  return (
    <span
      role="status"
      aria-label="Loading the deposit"
      className="inline-block h-3.5 w-12 animate-pulse rounded bg-surface-strong align-middle"
    />
  );
}
