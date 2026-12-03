/**
 * The "Vouchers" row and list in the cart and checkout: every promo running for this visitor, which one is applied to
 * the basket, and in plain words why each of the others isn't. Nothing is picked by hand: a booking gets one promo, the
 * one that takes the most off (see basketPromoState), exactly as the RMS decides it.
 */
import { PROMO_COPY } from '../config/promoCopy';
import {
  basketPromoState,
  describeTripWindow,
  evaluateBasketPromo,
  formatCentavos,
  isLineCovered,
  type PromoAudience,
  type PromoLine,
  type VisitorPromo,
} from './promo';
import { promoScopeLabel } from './promoMarketing';
import type { RmsPublicPromo } from './rmsApi';

export interface Voucher {
  promo: RmsPublicPromo;
  audience: PromoAudience;
  /** What it takes off this basket; null when it isn't the applied one. */
  appliedCentavos: number | null;
  /** Why it isn't applied; null when it is. */
  reason: string | null;
}

export interface AppliedPromo {
  promo: RmsPublicPromo;
  centavos: number;
}

/**
 * The vouchers for a basket, the applied one first. `confirmed` is the RMS's own answer at checkout: the promo it
 * applied, or null when it applied none; leave it out (the cart) to use the site's matching calculation.
 */
export function voucherList(
  offers: readonly VisitorPromo[],
  lines: PromoLine[],
  pickupAtIso: string | null,
  nowMs: number,
  confirmed?: AppliedPromo | null,
): Voucher[] {
  const best = basketPromoState(offers, lines, pickupAtIso, nowMs);
  const own: AppliedPromo | null = best.kind === 'unlocked' ? { promo: best.promo, centavos: best.computation.discountCentavos } : null;
  const applied = confirmed === undefined ? own : confirmed;

  const vouchers = offers.flatMap(({ promo, eligibleForYou }): Voucher[] => {
    const state = evaluateBasketPromo(promo, eligibleForYou, lines, pickupAtIso, nowMs);
    if (state.kind === 'hidden') return [];
    if (applied?.promo === promo) return [{ promo, audience: state.audience, appliedCentavos: applied.centavos, reason: null }];
    let reason: string;
    if (lines.length === 0) reason = PROMO_COPY.voucherNothingSelected;
    else if (!lines.some((line) => isLineCovered(promo, line))) reason = PROMO_COPY.voucherNotCovered(promoScopeLabel(promo));
    else if (state.kind === 'needs-dates') reason = PROMO_COPY.voucherNeedsDates;
    else if (state.kind === 'outside-window') reason = PROMO_COPY.voucherOutsideDates(describeTripWindow(promo));
    else if (state.kind === 'below-minimum') reason = PROMO_COPY.voucherBelowMinimum(formatCentavos(state.computation.remainingToQualifyCentavos));
    else reason = applied ? PROMO_COPY.voucherSavesLess : PROMO_COPY.voucherNotForBooking;
    return [{ promo, audience: state.audience, appliedCentavos: null, reason }];
  });
  return vouchers.sort((a, b) => Number(b.appliedCentavos !== null) - Number(a.appliedCentavos !== null));
}
