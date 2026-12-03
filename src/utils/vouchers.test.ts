import { describe, expect, it } from 'vitest';
import type { PromoLine, VisitorPromo } from './promo';
import { PROMO_FIXTURES, SPLIT_PROMOS } from './promoFixtures';
import { promoTitle } from './promoMarketing';
import { voucherList } from './vouchers';

const [gear5, packages15] = SPLIT_PROMOS;
const offers: VisitorPromo[] = SPLIT_PROMOS.map((promo) => ({ promo, eligibleForYou: true }));
const PICKUP = '2099-12-20T02:00:00.000Z';
const line = (scopeKey: string, pesos: number): PromoLine => ({ scopeKey, unitPriceCentavos: pesos * 100, quantity: 1 });
const list = (lines: PromoLine[], pickup: string | null = PICKUP, use = offers, confirmed?: Parameters<typeof voucherList>[4]) =>
  voucherList(use, lines, pickup, 0, confirmed).map((v) => [promoTitle(v.promo), v.appliedCentavos, v.reason]);

describe('voucherList', () => {
  it('a package: its voucher is applied and listed first, the gear one says what it is for', () => {
    expect(list([line('PACKAGES', 3200)])).toEqual([
      ['15% off packages', 48_000, null],
      ['5% off Build Your Own gear', null, 'Only for Build Your Own gear.'],
    ]);
  });

  it('gear below the minimum: nothing applied, says how much more', () => {
    expect(list([line('TENT', 400)])).toEqual([
      ['5% off Build Your Own gear', null, 'Add ₱600 more to use this.'],
      ['15% off packages', null, 'Only for packages.'],
    ]);
  });

  it('never two at once: a package with gear gets the bigger saving', () => {
    expect(list([line('PACKAGES', 3000), line('TENT', 1500)])).toEqual([
      ['15% off packages', 45_000, null],
      ['5% off Build Your Own gear', null, 'You already have a voucher that saves you more.'],
    ]);
  });

  it('no dates, dates outside the offer, and nothing selected', () => {
    expect(list([line('PACKAGES', 3000)], null)[1][2]).toBe('Choose your rental dates to use this.');
    expect(list([line('PACKAGES', 3000)], '2100-02-01T02:00:00.000Z')[1][2]).toBe('Only for trips picked up until Jan 10.');
    expect(list([]).map((v) => v[2])).toEqual(Array(2).fill('Select an item in your cart to use this.'));
  });

  it("checkout follows the RMS's answer, including when it applied none", () => {
    expect(list([line('PACKAGES', 3000)], PICKUP, offers, { promo: packages15, centavos: 12_300 })[0]).toEqual(['15% off packages', 12_300, null]);
    expect(list([line('PACKAGES', 3000)], PICKUP, offers, null)[1]).toEqual(['15% off packages', null, 'Not available for this booking.']);
  });

  it('leaves out a promo this customer cannot have, or that has ended', () => {
    expect(list([line('TENT', 2000)], PICKUP, [{ promo: gear5, eligibleForYou: false }])).toEqual([]);
    expect(voucherList([{ promo: PROMO_FIXTURES.expired, eligibleForYou: true }], [], PICKUP, Date.now())).toEqual([]);
  });
});
