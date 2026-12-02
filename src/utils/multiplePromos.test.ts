import { describe, expect, it } from 'vitest';
import { bestBasketState, bestPackageCardPromo, evaluateBasketPromo, gearPromoState, normalizePromoList, type PromoLine, type VisitorPromo } from './promo';
import { MULTIPLE_PROMOS, PROMO_FIXTURES, promoQuoteFixture, promoResponseFixture } from './promoFixtures';
import type { RmsAvailabilityRequest } from './rmsApi';

const PICKUP = '2099-10-20T02:00:00.000Z';
const [firstTime15, flat300, fans20] = MULTIPLE_PROMOS;
const newRenter: VisitorPromo[] = MULTIPLE_PROMOS.map((promo) => ({ promo, eligibleForYou: true }));
const returning: VisitorPromo[] = [flat300, fans20].map((promo) => ({ promo, eligibleForYou: true }));
const line = (scopeKey: string, pesos: number, quantity = 1): PromoLine => ({ scopeKey, unitPriceCentavos: pesos * 100, quantity });
const states = (offers: VisitorPromo[], lines: PromoLine[], pickup: string | null = PICKUP) =>
  offers.map((o) => evaluateBasketPromo(o.promo, o.eligibleForYou, lines, pickup, 0));
const best = (offers: VisitorPromo[], lines: PromoLine[], pickup?: string | null) => bestBasketState(states(offers, lines, pickup));

describe('several promos: the cart gets the one that saves the most', () => {
  it('picks the bigger saving and never adds them up', () => {
    expect(best(newRenter, [line('TENT', 5000)])).toMatchObject({ kind: 'unlocked', promo: firstTime15, computation: { discountCentavos: 75000 } });
    expect(best(newRenter, [line('TENT', 1500)])).toMatchObject({ kind: 'unlocked', promo: flat300, computation: { discountCentavos: 30000 } });
  });
  it('a returning renter gets the best of the promos they can have', () => {
    expect(best(returning, [line('TENT', 5000)])).toMatchObject({ kind: 'unlocked', promo: flat300 });
  });
  it('below every minimum: points at the closest one, counting covered gear first', () => {
    const lower = { ...flat300, minSpendCentavos: 60000, flatOffCentavos: 10000 };
    const offers = [{ promo: firstTime15, eligibleForYou: true }, { promo: lower, eligibleForYou: true }];
    expect(best(offers, [line('TENT', 500)])).toMatchObject({ kind: 'below-minimum', promo: lower, computation: { remainingToQualifyCentavos: 10000 } });
    const tents = { ...PROMO_FIXTURES.tentsOnly, minSpendCentavos: 1000 };
    expect(best([{ promo: tents, eligibleForYou: true }, { promo: firstTime15, eligibleForYou: true }], [line('BED', 500)])).toMatchObject({ promo: firstTime15 });
  });
  it('an empty cart advertises the newest promo, not the narrow one with no minimum', () => {
    expect(best(newRenter, [])).toMatchObject({ kind: 'below-minimum', promo: firstTime15 });
  });
  it('no dates, nothing running', () => {
    expect(best(newRenter, [line('TENT', 5000)], null)).toMatchObject({ kind: 'needs-dates' });
    expect(best([], [])).toEqual({ kind: 'hidden' });
  });
});

describe('several promos on cards', () => {
  it('a package card shows the lowest price', () => {
    expect(bestPackageCardPromo(newRenter, 500000, PICKUP, 0)).toMatchObject({ kind: 'discounted', promo: firstTime15, nowCentavos: 425000 });
    expect(bestPackageCardPromo(newRenter, 150000, PICKUP, 0)).toMatchObject({ kind: 'discounted', promo: flat300, nowCentavos: 120000 });
    expect(bestPackageCardPromo([{ promo: fans20, eligibleForYou: true }], 150000, PICKUP, 0)).toBeNull();
    expect(bestPackageCardPromo(newRenter, null, null, 0)).toMatchObject({ kind: 'tag', promo: firstTime15 });
  });
  it('a gear card shows the promo that covers it, then the one the cart got', () => {
    expect(gearPromoState(states(newRenter, []), 'Fan', 32000)).toMatchObject({ promo: fans20 });
    expect(gearPromoState(states(newRenter, []), 'Tent', 50000)).toMatchObject({ promo: firstTime15 });
    expect(gearPromoState(states(newRenter, [line('TENT', 5000)]), 'Fan', 32000)).toMatchObject({ kind: 'unlocked', promo: firstTime15 });
  });
});

describe('the RMS answer', () => {
  it('reads every promo, drops a broken one, and still understands an older RMS', () => {
    expect(normalizePromoList({ promo: firstTime15, promos: [firstTime15, { nonsense: true }, null, { ...flat300, eligibleForYou: true }] })).toEqual([
      { promo: firstTime15, eligibleForYou: undefined },
      { promo: flat300, eligibleForYou: true },
    ]);
    expect(normalizePromoList({ promo: firstTime15, eligibleForYou: false })).toEqual([{ promo: firstTime15, eligibleForYou: false }]);
    expect(normalizePromoList({ promo: null, promos: [] })).toEqual([]);
    expect(normalizePromoList('oops')).toEqual([]);
  });
  it('the sample quote makes the same choice as the cart', () => {
    const request = { pickupAt: PICKUP } as RmsAvailabilityRequest;
    const quote = (eligibility: 'eligible' | 'notEligible', pesos: number) => promoQuoteFixture(promoResponseFixture('multiple', eligibility), request, [line('TENT', pesos)]);
    expect(quote('eligible', 5000)).toMatchObject({ applied: true, discountCentavos: 75000 });
    expect(quote('notEligible', 5000)).toMatchObject({ applied: true, discountCentavos: 30000, eligibility: 'NOT_REQUIRED' });
  });
});
