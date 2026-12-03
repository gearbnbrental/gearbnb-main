import { useCallback, useState } from 'react';
import { PROMO_COPY } from '../../config/promoCopy';
import { describePromoDates } from '../../utils/promo';
import { promoTitle } from '../../utils/promoMarketing';
import type { RmsPublicPromo } from '../../utils/rmsApi';
import PromoDialog from './PromoDialog';

/** The promo's terms: both dates in plain words (when it has any), then the RMS's terms text as
 *  PLAIN text (line breaks kept, never rendered as HTML), or a short default when there is none. */
export function PromoTermsContent({ promo }: { promo: RmsPublicPromo }) {
  const dates = describePromoDates(promo);
  return (
    <div className="flex flex-col gap-2 text-sm text-ink-muted">
      {dates && <p className="font-medium text-ink">{dates}</p>}
      <p className="whitespace-pre-line break-words">{promo.termsText ?? PROMO_COPY.termsDefault}</p>
    </div>
  );
}

/** A small "See terms" link that opens the terms in a dialog. */
export default function PromoTermsLink({ promo, className = '' }: { promo: RmsPublicPromo; className?: string }) {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  return (
    <>
      <button
        type="button"
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setOpen(true);
        }}
        className={`font-medium underline underline-offset-2 ${className}`}
      >
        {PROMO_COPY.seeTerms}
      </button>
      {open && (
        <PromoDialog title={`${PROMO_COPY.termsTitle}: ${promoTitle(promo)}`} onClose={close}>
          <PromoTermsContent promo={promo} />
        </PromoDialog>
      )}
    </>
  );
}
