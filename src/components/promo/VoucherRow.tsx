import { useCallback, useState } from 'react';
import { PROMO_COPY } from '../../config/promoCopy';
import { usePromo } from '../../context/PromoContext';
import { useRental } from '../../context/RentalContext';
import { formatCentavos, formatPromoOffer } from '../../utils/promo';
import { promoLinesForCart, promoPickupAt } from '../../utils/promoCart';
import { promoScopeLabel, promoTitle, promoTone } from '../../utils/promoMarketing';
import { voucherList, type AppliedPromo, type Voucher } from '../../utils/vouchers';
import { CheckCircleIcon, ChevronIcon, TicketIcon } from '../icons';
import OffBadge from './OffBadge';
import PromoDialog from './PromoDialog';
import { PromoTermsContent } from './PromoTerms';

/** The list inside the Vouchers sheet: the applied one ticked, then the others with why they aren't. */
export function VoucherListContent({ vouchers }: { vouchers: Voucher[] }) {
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-ink-muted">{PROMO_COPY.vouchersIntro}</p>
      <ul className="flex flex-col gap-3">
        {vouchers.map((voucher, index) => {
          const applied = voucher.appliedCentavos !== null;
          // The badge already says how much off, so the title only says what it's for.
          const scope = promoScopeLabel(voucher.promo);
          return (
            <li key={index} className={`rounded-xl border p-3.5 ${applied ? 'border-brand-forest bg-brand-forest/5' : 'border-line'}`}>
              <div className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 flex-col items-start gap-1.5">
                  <OffBadge offer={formatPromoOffer(voucher.promo)} tone={promoTone(voucher.promo)} />
                  <p className="text-sm font-semibold text-ink">{scope.charAt(0).toUpperCase() + scope.slice(1)}</p>
                  {voucher.audience !== 'everyone' && <p className="text-xs text-ink-muted">{PROMO_COPY.voucherFirstRental}</p>}
                </div>
                {applied && (
                  <p className="flex shrink-0 items-center gap-1 text-sm font-semibold text-accent">
                    <CheckCircleIcon className="h-4 w-4" />
                    {PROMO_COPY.voucherApplied}
                  </p>
                )}
              </div>
              <p className={`mt-2 text-sm ${applied ? 'font-medium text-accent' : 'text-ink-muted'}`}>
                {voucher.appliedCentavos !== null ? PROMO_COPY.youSave(formatCentavos(voucher.appliedCentavos), null) : voucher.reason}
              </p>
              {applied && voucher.audience === 'first-time-unconfirmed' && (
                <p className="mt-1 text-xs text-ink-muted">{PROMO_COPY.voucherConfirmedAtLogin}</p>
              )}
              <details className="mt-2 text-xs">
                <summary className="cursor-pointer font-medium text-accent underline underline-offset-2">{PROMO_COPY.seeTerms}</summary>
                <div className="mt-2">
                  <PromoTermsContent promo={voucher.promo} />
                </div>
              </details>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/**
 * "Vouchers · 15% off packages −₱480 ›": which discount the basket got by itself, opening the list of every voucher
 * running for this customer. Nothing to pick: the best one is always applied. Hidden when no promo is running.
 */
export default function VoucherRow({
  confirmed,
  checking = false,
  className = '',
}: {
  /** The RMS's answer at checkout (null = it applied none); left out in the cart, which uses the same calculation. */
  confirmed?: AppliedPromo | null;
  /** The RMS is still working it out: don't claim anything yet. */
  checking?: boolean;
  className?: string;
}) {
  const { offers, nowMs } = usePromo();
  const { cart } = useRental();
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);

  const vouchers = voucherList(offers, promoLinesForCart(cart), promoPickupAt(cart.tripDetails), nowMs, confirmed);
  if (vouchers.length === 0) return null;
  const applied = checking ? undefined : vouchers.find((voucher) => voucher.appliedCentavos !== null);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        disabled={checking}
        aria-haspopup="dialog"
        className={`flex min-h-9 w-full items-center gap-2 text-left text-xs sm:text-sm ${className}`}
      >
        <TicketIcon className="h-4 w-4 shrink-0 text-accent" />
        <span className="shrink-0 font-medium text-ink">{PROMO_COPY.vouchersTitle}</span>
        <span className={`ml-auto min-w-0 text-right ${applied ? 'font-semibold text-accent' : 'text-ink-muted'}`}>
          {checking ? (
            PROMO_COPY.vouchersChecking
          ) : applied ? (
            <>
              {promoTitle(applied.promo)} <span className="whitespace-nowrap">&minus;{formatCentavos(applied.appliedCentavos ?? 0)}</span>
            </>
          ) : (
            PROMO_COPY.vouchersNoneApplied
          )}
        </span>
        <ChevronIcon direction="right" className="h-4 w-4 shrink-0 text-ink-faint" />
      </button>
      {open && (
        <PromoDialog title={PROMO_COPY.vouchersTitle} onClose={close}>
          <VoucherListContent vouchers={vouchers} />
        </PromoDialog>
      )}
    </>
  );
}
