import { describe, expect, it } from 'vitest';
import {
  DEPOSIT_CONFIRMED_AT_BOOKING,
  depositExplanation,
  depositTierCentavos,
  depositTierLabel,
  depositTierRows,
  depositTierSentence,
  parseDepositTiers,
  requiredDeposit,
  type DepositTier,
} from './securityDeposit';

// A made-up ladder that is NOT the one GearBnB uses, so a hidden constant can't make these tests pass.
const LADDER: DepositTier[] = [
  { minTotalCentavos: 0, maxTotalCentavos: 249_999, depositCentavos: 11_100 },
  { minTotalCentavos: 250_000, maxTotalCentavos: 500_000, depositCentavos: 22_200 },
  { minTotalCentavos: 500_001, maxTotalCentavos: 812_345, depositCentavos: 33_350 },
  { minTotalCentavos: 812_346, maxTotalCentavos: null, depositCentavos: 44_400 },
];

describe('depositTierCentavos picks the tier whose closed range contains the total', () => {
  it.each(LADDER.flatMap((tier, index) => {
    const cases: [string, number, number][] = [[`tier ${index + 1} min`, tier.minTotalCentavos, tier.depositCentavos]];
    if (tier.maxTotalCentavos !== null) {
      cases.push([`tier ${index + 1} max`, tier.maxTotalCentavos, tier.depositCentavos]);
      cases.push([`tier ${index + 1} max + 1 centavo`, tier.maxTotalCentavos + 1, LADDER[index + 1].depositCentavos]);
    }
    return cases;
  }))('%s (%i centavos)', (_, total, deposit) => {
    expect(depositTierCentavos(total, LADDER)).toBe(deposit);
  });

  it('uses the open-ended top tier for any total above it', () => {
    expect(depositTierCentavos(812_346, LADDER)).toBe(44_400);
    expect(depositTierCentavos(99_999_999, LADDER)).toBe(44_400);
  });

  it('follows whatever ladder it is given (a single open tier)', () => {
    expect(depositTierCentavos(123_456, [{ minTotalCentavos: 0, maxTotalCentavos: null, depositCentavos: 7_700 }])).toBe(7_700);
  });
});

describe('requiredDeposit', () => {
  it('Build Your Own pays the tier', () => {
    expect(requiredDeposit({ packageDepositCentavos: null, hasExtras: false, rentalBeforePromoCentavos: 600_000 }, LADDER)).toEqual({
      depositCentavos: 33_350,
      reason: 'TIER',
    });
  });

  it('a package on its own pays its own deposit, whatever the total (and needs no tiers)', () => {
    const input = { packageDepositCentavos: 25_000, hasExtras: false, rentalBeforePromoCentavos: 900_000 };
    expect(requiredDeposit(input, LADDER)).toEqual({ depositCentavos: 25_000, reason: 'PACKAGE' });
    expect(requiredDeposit(input, null)).toEqual({ depositCentavos: 25_000, reason: 'PACKAGE' });
  });

  it('a package with extras pays the tier when the tier is higher than its own deposit', () => {
    expect(requiredDeposit({ packageDepositCentavos: 25_000, hasExtras: true, rentalBeforePromoCentavos: 900_000 }, LADDER)).toEqual({
      depositCentavos: 44_400,
      reason: 'TIER',
    });
  });

  it('a package with extras keeps its own deposit when that is higher than the tier', () => {
    expect(requiredDeposit({ packageDepositCentavos: 30_000, hasExtras: true, rentalBeforePromoCentavos: 300_000 }, LADDER)).toEqual({
      depositCentavos: 30_000,
      reason: 'PACKAGE',
    });
  });

  it('gives no amount at all when it needs the tiers and they are not loaded', () => {
    expect(requiredDeposit({ packageDepositCentavos: null, hasExtras: false, rentalBeforePromoCentavos: 600_000 }, null)).toBeNull();
    expect(requiredDeposit({ packageDepositCentavos: 25_000, hasExtras: true, rentalBeforePromoCentavos: 600_000 }, null)).toBeNull();
  });
});

describe('the wording is built from the ladder', () => {
  it('describes each range from its own boundaries', () => {
    expect(depositTierRows(LADDER)).toEqual([
      { range: 'below ₱2,500', deposit: '₱111' },
      { range: 'from ₱2,500 to ₱5,000', deposit: '₱222' },
      { range: 'from ₱5,000.01 to ₱8,123.45', deposit: '₱333.50' },
      { range: 'from ₱8,123.46', deposit: '₱444' },
    ]);
  });

  it('reads "below" and "above" when a range stops or starts at a whole peso', () => {
    const ladder: DepositTier[] = [
      { minTotalCentavos: 0, maxTotalCentavos: 69_999, depositCentavos: 1_500 },
      { minTotalCentavos: 70_000, maxTotalCentavos: 150_000, depositCentavos: 2_500 },
      { minTotalCentavos: 150_001, maxTotalCentavos: null, depositCentavos: 3_500 },
    ];
    expect(depositTierSentence(ladder)).toBe('₱15 below ₱700; ₱25 from ₱700 to ₱1,500; ₱35 above ₱1,500');
    expect(depositTierLabel(80_000, ladder)).toBe('for rentals from ₱700 to ₱1,500');
  });

  it('explains a Build Your Own deposit with its tier and a package raised by its extras', () => {
    expect(
      depositExplanation({ depositCentavos: 22_200, reason: 'TIER', packageDepositCentavos: null, rentalBeforePromoCentavos: 260_000, tiers: LADDER }),
    ).toBe('₱222 deposit for rentals from ₱2,500 to ₱5,000 (your rental: ₱2,600).');
    expect(
      depositExplanation({ depositCentavos: 44_400, reason: 'TIER', packageDepositCentavos: 25_000, rentalBeforePromoCentavos: 900_000, tiers: LADDER }),
    ).toBe("Your add-ons bring the rental to ₱9,000, so the deposit is ₱444 instead of the package's ₱250.");
  });
});

describe('unavailable tiers show no amount', () => {
  it('has no explanation and a message without any peso figure', () => {
    expect(
      depositExplanation({ depositCentavos: null, reason: 'TIER', packageDepositCentavos: null, rentalBeforePromoCentavos: 260_000, tiers: null }),
    ).toBeNull();
    expect(DEPOSIT_CONFIRMED_AT_BOOKING).toBe('Your security deposit will be confirmed once you submit your booking.');
    expect(DEPOSIT_CONFIRMED_AT_BOOKING).not.toMatch(/₱|\d/);
  });
});

describe('parseDepositTiers', () => {
  const valid = { tiers: LADDER };

  it('accepts a valid ladder', () => {
    expect(parseDepositTiers(valid)).toEqual(LADDER);
  });

  it.each([
    ['not an object', 'nope'],
    ['no tiers key', {}],
    ['an empty ladder', { tiers: [] }],
    ['a first tier that does not start at 0', { tiers: [{ minTotalCentavos: 1, maxTotalCentavos: null, depositCentavos: 100 }] }],
    ['a gap between tiers', { tiers: [{ minTotalCentavos: 0, maxTotalCentavos: 999, depositCentavos: 100 }, { minTotalCentavos: 1_001, maxTotalCentavos: null, depositCentavos: 200 }] }],
    ['overlapping tiers', { tiers: [{ minTotalCentavos: 0, maxTotalCentavos: 999, depositCentavos: 100 }, { minTotalCentavos: 999, maxTotalCentavos: null, depositCentavos: 200 }] }],
    ['tiers out of order', { tiers: [{ minTotalCentavos: 0, maxTotalCentavos: 999, depositCentavos: 100 }, { minTotalCentavos: 500, maxTotalCentavos: null, depositCentavos: 200 }] }],
    ['an open tier that is not last', { tiers: [{ minTotalCentavos: 0, maxTotalCentavos: null, depositCentavos: 100 }, { minTotalCentavos: 1_000, maxTotalCentavos: null, depositCentavos: 200 }] }],
    ['a last tier with an end', { tiers: [{ minTotalCentavos: 0, maxTotalCentavos: 999, depositCentavos: 100 }] }],
    ['a tier that ends before it starts', { tiers: [{ minTotalCentavos: 0, maxTotalCentavos: 999, depositCentavos: 100 }, { minTotalCentavos: 1_000, maxTotalCentavos: 10, depositCentavos: 200 }, { minTotalCentavos: 11, maxTotalCentavos: null, depositCentavos: 300 }] }],
    ['fractional centavos', { tiers: [{ minTotalCentavos: 0, maxTotalCentavos: null, depositCentavos: 100.5 }] }],
    ['a negative amount', { tiers: [{ minTotalCentavos: 0, maxTotalCentavos: null, depositCentavos: -100 }] }],
    ['an amount as text', { tiers: [{ minTotalCentavos: 0, maxTotalCentavos: null, depositCentavos: '100' }] }],
  ])('rejects %s', (_, response) => {
    expect(parseDepositTiers(response)).toBeNull();
  });
});
