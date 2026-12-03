import type { BasketPromoState } from '../utils/promo';
import DepositAmount from './DepositAmount';
import { BarPromoNote, BarRentalFee } from './promo/PromoTotals';

/**
 * The totals in the sticky bottom bar of the catalog pages and the cart: two short lines, so on a phone the bar's button
 * fits beside them instead of underneath. A discount shows as the crossed-off fee; a promo note only takes a line of its
 * own when there's something to act on (how much more is needed, or dates the offer doesn't cover).
 */
export default function BarSummary({
  caption,
  depositPesos,
  rentalFeePesos,
  promoState,
  showNote = true,
}: {
  /** "2 items · 3-day rental" */
  caption: string;
  depositPesos: number | null;
  rentalFeePesos: number;
  promoState: BasketPromoState;
  showNote?: boolean;
}) {
  return (
    <div className="flex min-w-0 flex-col leading-snug">
      <span className="text-sm font-semibold text-ink">
        <BarRentalFee normalPesos={rentalFeePesos} state={promoState} />
      </span>
      <span className="text-xs text-ink-muted">
        Deposit <DepositAmount amount={depositPesos} /> &middot; {caption}
      </span>
      {showNote && promoState.kind !== 'unlocked' && <BarPromoNote state={promoState} />}
    </div>
  );
}
