import { PROMO_COPY } from '../../config/promoCopy';
import { formatPromoOffer, promoAudience, type VisitorPromo } from '../../utils/promo';
import { promoScopeLabel, promoTone } from '../../utils/promoMarketing';
import { PROMO_TONE_SOLID } from './promoTones';

/**
 * "🎁 15% OFF PACKAGES" or "🎁 5% OFF FIRST RENTAL" on a photo's top-left corner (the client's own mockup), in the promo's colour. Always one
 * line: smaller, tighter text on the narrowest phones so it still fits inside the photo there.
 */
export default function PromoRibbon({ offer }: { offer: VisitorPromo }) {
  const everyone = promoAudience(offer.promo, offer.eligibleForYou) === 'everyone';
  return (
    <span
      className={`pointer-events-none absolute left-1.5 top-1.5 z-10 whitespace-nowrap rounded-full px-2 py-1 text-[8.5px] font-extrabold uppercase leading-tight tracking-normal shadow-md max-[359px]:px-1.5 max-[359px]:text-[7.5px] min-[400px]:left-2 min-[400px]:top-2 min-[400px]:px-2.5 min-[400px]:text-[9px] min-[400px]:tracking-wide sm:left-4 sm:top-4 sm:px-4 sm:py-1.5 sm:text-sm ${PROMO_TONE_SOLID[promoTone(offer.promo)]}`}
    >
      <span aria-hidden="true" className="mr-0.5 min-[400px]:mr-1">🎁</span>
      {PROMO_COPY.offBadge(formatPromoOffer(offer.promo))} {everyone ? promoScopeLabel(offer.promo) : PROMO_COPY.promoBannerFirstRental}
    </span>
  );
}
