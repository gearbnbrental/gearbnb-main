import { useMemo } from 'react';
import { usePromo } from '../context/PromoContext';
import { useRental } from '../context/RentalContext';
import { bestBasketState, evaluateBasketPromo, gearPromoState, pesosToCentavos, type BasketPromoState } from '../utils/promo';
import { promoLinesForCart, promoPickupAt } from '../utils/promoCart';

/** Every running promo's state for what's currently checked for checkout. */
function useBasketPromoStates(): BasketPromoState[] {
  const { offers, nowMs } = usePromo();
  const { cart } = useRental();
  return useMemo(() => {
    if (offers.length === 0) return [];
    const lines = promoLinesForCart(cart);
    const pickupAt = promoPickupAt(cart.tripDetails);
    return offers.map(({ promo, eligibleForYou }) => evaluateBasketPromo(promo, eligibleForYou, lines, pickupAt, nowMs));
  }, [offers, nowMs, cart]);
}

/**
 * The promo state for what's currently checked for checkout: of every running promo, the one that takes the most off
 * (a booking gets only one). Recomputed whenever the cart, the dates, the duration or the promos change, so every
 * screen shows the same numbers.
 */
export function useBasketPromo(): BasketPromoState {
  const states = useBasketPromoStates();
  return useMemo(() => bestBasketState(states), [states]);
}

/** The promo state one gear card should show, which with several promos depends on the gear (see gearPromoState). */
export function useGearPromoState(): (category: string, unitPricePesos: number | null) => BasketPromoState {
  const states = useBasketPromoStates();
  return (category, unitPricePesos) => gearPromoState(states, category, unitPricePesos === null ? 0 : pesosToCentavos(unitPricePesos));
}
