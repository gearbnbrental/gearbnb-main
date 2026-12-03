import { describe, expect, it } from 'vitest';
import { basketPromoState, bestBasketState, evaluateBasketPromo, packageRangePromo, type PromoLine, type VisitorPromo } from './promo';
import { decideCheckoutSaving } from './promoDisplay';
import { PROMO_FIXTURES, SPLIT_PROMOS } from './promoFixtures';
import {
  offersForPage,
  pagePromoState,
  promoCoversPage,
  promoForOfferLabel,
  promoTitle,
  promoTone,
} from './promoMarketing';
import type { RmsPromoQuote } from './rmsApi';

const [gear5, packages15] = SPLIT_PROMOS;
const both = PROMO_FIXTURES.percent;
const offers: VisitorPromo[] = SPLIT_PROMOS.map((promo) => ({ promo, eligibleForYou: true }));
const PICKUP = '2099-12-20T02:00:00.000Z';
const states = (lines: PromoLine[], list = offers) => list.map((o) => evaluateBasketPromo(o.promo, o.eligibleForYou, lines, PICKUP, 0));
const line = (scopeKey: string, pesos: number): PromoLine => ({ scopeKey, unitPriceCentavos: pesos * 100, quantity: 1 });
const title = (state: ReturnType<typeof bestBasketState>) => (state.kind === 'hidden' ? null : promoTitle(state.promo));

describe('telling promos apart', () => {
  it('names each from what the RMS says it covers', () => {
    expect(promoTitle(packages15)).toBe('15% off packages');
    expect(promoTitle(gear5)).toBe('5% off Build Your Own gear');
    expect(promoTitle(both)).toBe('15% off packages and gear');
    expect(promoTitle({ ...both, scopeKeys: ['LIGHTS', 'FAN'] })).toBe('15% off fans and lights');
    expect(promoTitle({ ...PROMO_FIXTURES.flat, scopeKeys: ['PACKAGES', 'TENT'] })).toBe('₱300 off packages and tents');
  });

  it('gives each its own colour', () => {
    expect(promoTone(packages15)).toBe('packages');
    expect(promoTone(gear5)).toBe('gear');
    expect(promoTone(both)).toBe('all');
  });
});

describe('each page speaks for its own promo', () => {
  it('an empty cart: packages on Packages, gear on Build Your Own, whichever is newer', () => {
    for (const list of [offers, [...offers].reverse()]) {
      expect(title(pagePromoState(states([], list), 'packages'))).toBe('15% off packages');
      expect(title(pagePromoState(states([], list), 'gear'))).toBe('5% off Build Your Own gear');
    }
  });

  it('shows nothing on a page no running promo covers', () => {
    const onlyPackages = offers.filter((o) => promoCoversPage(o.promo, 'packages'));
    expect(pagePromoState(states([], onlyPackages), 'gear')).toEqual({ kind: 'hidden' });
    expect(offersForPage(onlyPackages, 'gear')).toEqual([]);
  });

  it('a package with gear added gets the promo that saves the most, as the RMS charges it', () => {
    const basket = states([line('PACKAGES', 3000), line('TENT', 1500)]);
    expect(title(pagePromoState(basket, 'packages'))).toBe('15% off packages');
    expect(pagePromoState(basket, 'packages')).toEqual(bestBasketState(basket));
  });
});

describe('the cart explains the promo that matches what is in it', () => {
  const late = '2100-02-01T02:00:00.000Z';
  it('a package past its promo dates says so, even while a gear promo still covers them', () => {
    expect(basketPromoState(offers, [line('PACKAGES', 3000)], late, 0)).toMatchObject({ kind: 'outside-window', promo: packages15 });
    expect(basketPromoState(offers, [line('TENT', 3000)], late, 0)).toMatchObject({ kind: 'unlocked', promo: gear5 });
  });
  it('an empty cart, or nothing running', () => {
    expect(basketPromoState(offers, [], PICKUP, 0)).toMatchObject({ kind: 'below-minimum' });
    expect(basketPromoState([], [line('TENT', 3000)], PICKUP, 0)).toEqual({ kind: 'hidden' });
  });
});

describe('package price range', () => {
  it('discounts both ends with one promo, or shows the plain range', () => {
    expect(packageRangePromo(offers, 300_000, 320_000, null, 0)).toEqual({ promo: packages15, now48Centavos: 255_000, now72Centavos: 272_000 });
    expect(packageRangePromo(offers, 90_000, 120_000, null, 0)).toBeNull();
    expect(packageRangePromo(offers.slice(0, 1), 300_000, 320_000, null, 0)).toBeNull();
  });
});

describe('the checkout names the promo the RMS applied', () => {
  const quote = { applied: true, reason: null, eligibility: 'NOT_REQUIRED', offerLabel: '15% off', discountCentavos: 45_000 } as RmsPromoQuote;

  it('even if the site had worked out the other one', () => {
    const basket = states([line('TENT', 1500)])[0];
    expect(decideCheckoutSaving(basket, { status: 'success', quote }, true, offers)).toMatchObject({ kind: 'confirmed', promo: packages15 });
  });

  it('matches the RMS label formats, and keeps the basket promo when nothing matches', () => {
    const fallback = { promo: gear5, audience: 'everyone' as const };
    const half = { ...packages15, percentOffBasisPoints: 1250 };
    expect(promoForOfferLabel([{ promo: half, eligibleForYou: true }], '12.50% off', fallback)).toBe(half);
    expect(promoForOfferLabel(offers, '₱5 off', fallback)).toBe(gear5);
    expect(promoForOfferLabel(offers, null, fallback)).toBe(gear5);
  });
});
