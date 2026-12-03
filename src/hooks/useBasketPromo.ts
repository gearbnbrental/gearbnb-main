import { useMemo } from 'react';
import { usePromo } from '../context/PromoContext';
import { useRental } from '../context/RentalContext';
import { basketPromoState, evaluateBasketPromo, gearPromoState, pesosToCentavos, type BasketPromoState } from '../utils/promo';
import { promoLinesForCart, promoPickupAt } from '../utils/promoCart';
import { pagePromoState, type PromoPage } from '../utils/promoMarketing';

/** Every running promo's state for one page's half of what's currently checked for checkout. */
function useBasketPromoStates(page: PromoPage): BasketPromoState[] {
  const { offers, nowMs } = usePromo();
  const { cart } = useRental();
  return useMemo(() => {
    if (offers.length === 0) return [];
    const lines = promoLinesForCart(cart, page);
    const pickupAt = promoPickupAt(cart.tripDetails);
    return offers.map(({ promo, eligibleForYou }) => evaluateBasketPromo(promo, eligibleForYou, lines, pickupAt, nowMs));
  }, [offers, nowMs, cart, page]);
}

/**
 * The promo state for what's currently checked for checkout: of every running promo, the one that takes the most off
 * (a booking gets only one). Recomputed whenever the cart, the dates, the duration or the promos change, so every
 * screen shows the same numbers.
 */
export function useBasketPromo(): BasketPromoState {
  const { offers, nowMs } = usePromo();
  const { cart } = useRental();
  return useMemo(
    () => basketPromoState(offers, promoLinesForCart(cart), promoPickupAt(cart.tripDetails), nowMs),
    [offers, nowMs, cart],
  );
}

/** The promo a catalog page speaks for (see pagePromoState): its own, never the other page's. */
export function usePagePromo(page: PromoPage): BasketPromoState {
  const states = useBasketPromoStates(page);
  return useMemo(() => pagePromoState(states, page), [states, page]);
}

/** The promo state one gear card should show, which with several promos depends on the gear (see gearPromoState).
 *  `page` is the kind of booking the gear would go into: on its own, or on top of a package. */
export function useGearPromoState(page: PromoPage): (category: string, unitPricePesos: number | null) => BasketPromoState {
  const states = useBasketPromoStates(page);
  return (category, unitPricePesos) => gearPromoState(states, category, unitPricePesos === null ? 0 : pesosToCentavos(unitPricePesos));
}
