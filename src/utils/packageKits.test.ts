import { describe, expect, it } from 'vitest';
import {
  calculateDueBeforeStart,
  calculateSecurityDeposit,
  cartReducer,
} from '../context/RentalContext';
import type { CartState, PackageKit, PackageUpgradeKit, TripDetails } from '../types/gearbnb';
import {
  checkoutKitCodes,
  chosenKitsPrice,
  getUpgradeKitPrice,
  hasAestheticKit,
  nameWithPlusKit,
  packageDisplayName,
  sanitizeKitCodes,
  toggleKitCode,
  upgradeKitSellingLine,
} from './packageKits';
import { promoLinesForCart } from './promoCart';
import type { DepositTier } from './securityDeposit';

const trip = (startDate: string, returnDate: string): TripDetails => ({
  startDate,
  returnDate,
  fulfillmentType: 'pickup',
  deliveryAddress: '',
  preferredTime: '',
  destination: '',
});
const H48 = trip('2026-12-20', '2026-12-22');
const H72 = trip('2026-12-20', '2026-12-23');
const DAYS5 = trip('2026-12-20', '2026-12-25');

const kit = (overrides: Partial<PackageUpgradeKit>): PackageUpgradeKit => ({
  kitNumber: 'KIT-0001',
  type: 'PLUS',
  name: 'Stargazer Plus',
  tagline: 'complete cooking set',
  description: 'Everything to cook at camp.',
  pricing: { '48h': 500, '72h': 650 },
  extraPerDayPrice: 120,
  imageUrl: null,
  images: [],
  components: [],
  freeAccessories: [],
  canSelect: true,
  ...overrides,
});
const PLUS = kit({});
const OTHER_PLUS = kit({ kitNumber: 'KIT-0009', name: 'Cooking Plus' });
const AESTHETIC = kit({ kitNumber: 'KIT-0002', type: 'AESTHETIC', name: 'Aesthetic Kit', tagline: 'cozy mats and fairy lights', pricing: { '48h': 800, '72h': 900 }, extraPerDayPrice: 0 });
const AESTHETIC_2 = kit({ kitNumber: 'KIT-0003', type: 'AESTHETIC', name: 'Lights Kit', tagline: null, pricing: { '48h': 300, '72h': 350 }, extraPerDayPrice: 0 });

const pkg = (overrides: Partial<PackageKit> = {}): PackageKit => ({
  id: 'stargazer',
  name: 'The Stargazer Kit (BLACK)',
  description: '',
  packageNumber: 'PKG-0002',
  depositAmount: 500,
  pricing: { '48h': 3000, '72h': 3200 },
  extraPerDayPrice: 400,
  includedItems: [],
  paxRange: '',
  capacity: 0,
  imageUrl: '',
  upgradeKits: [PLUS, OTHER_PLUS, AESTHETIC, AESTHETIC_2],
  ...overrides,
});

function cart(overrides: Partial<CartState> = {}): CartState {
  return {
    selectedKits: [],
    entryDates: {},
    kitExtras: {},
    packageAddOns: {},
    selectedItems: [],
    itemExtras: {},
    byoGears: [],
    byoAddOns: {},
    tripDetails: H48,
    verificationDocs: {
      fullName: '',
      phone: '',
      email: '',
      documents: { idType1: null, idType2: null, verificationVideo: null, proofOfBilling: null },
      termsAccepted: false,
      byoAgreementAccepted: false,
      confirmed: false,
    },
    checkoutSelection: { kitIds: [], itemIds: [], byoGearKeys: [], packageAddOnKeys: {}, byoAddOnKeys: {} },
    removedItemNames: [],
    ...overrides,
  };
}

describe('kit price (same tiers as packages)', () => {
  it('48h, 72h and a 5-day rental (72h + 2 extra days)', () => {
    expect(getUpgradeKitPrice(PLUS, H48)).toBe(500);
    expect(getUpgradeKitPrice(PLUS, H72)).toBe(650);
    expect(getUpgradeKitPrice(PLUS, DAYS5)).toBe(650 + 2 * 120);
  });

  it('a kit with no extra-day rate costs its 72h price for longer rentals', () => {
    expect(getUpgradeKitPrice(AESTHETIC, DAYS5)).toBe(900);
  });
});

describe('the selling line comes from the kit data', () => {
  it('Plus with a price for the chosen length', () => {
    expect(upgradeKitSellingLine(PLUS, 500)).toBe('Upgrade to Stargazer Plus for only ₱500 for complete cooking set');
  });

  it('Aesthetic with a price', () => {
    expect(upgradeKitSellingLine(AESTHETIC, 800)).toBe('Make it cozy: add the Aesthetic Kit for only ₱800 (cozy mats and fairy lights)');
  });

  it('without dates it shows the 48h price as "from"', () => {
    expect(upgradeKitSellingLine(PLUS, null)).toBe('Upgrade to Stargazer Plus from ₱500 for complete cooking set');
  });

  it('handles a missing tagline', () => {
    expect(upgradeKitSellingLine(kit({ tagline: null }), 500)).toBe('Upgrade to Stargazer Plus for only ₱500');
    expect(upgradeKitSellingLine(AESTHETIC_2, null)).toBe('Make it cozy: add the Lights Kit from ₱300');
  });
});

describe('the package name with a Plus kit', () => {
  it("uses the kit's own name when it starts with the package's name, keeping the colour", () => {
    expect(packageDisplayName(pkg({ selectedKitCodes: ['KIT-0001'] }))).toBe('Stargazer Plus (BLACK)');
    expect(nameWithPlusKit('The Stargazer Kit', 'Stargazer Plus')).toBe('Stargazer Plus');
  });

  it('otherwise "<package> + <kit>"', () => {
    expect(packageDisplayName(pkg({ selectedKitCodes: ['KIT-0009'] }))).toBe('The Stargazer Kit (BLACK) + Cooking Plus');
  });

  it('is unchanged with no Plus kit (an Aesthetic kit never renames it)', () => {
    expect(packageDisplayName(pkg({ selectedKitCodes: ['KIT-0002'] }))).toBe('The Stargazer Kit (BLACK)');
    expect(nameWithPlusKit('The Nomad Kit', null)).toBe('The Nomad Kit');
  });
});

describe('picking kits', () => {
  it('keeps only kits the package offers, each once, and one Plus kit', () => {
    expect(sanitizeKitCodes(['KIT-0002', 'KIT-0002', 'NOPE', 'KIT-0001', 'KIT-0009', 7], pkg().upgradeKits)).toEqual(['KIT-0002', 'KIT-0001']);
    expect(sanitizeKitCodes(['KIT-0001'], undefined)).toEqual([]);
  });

  it('picking another Plus kit replaces the first; Aesthetic kits add up; picking again removes', () => {
    let codes = toggleKitCode(pkg(), 'KIT-0001');
    codes = toggleKitCode(pkg({ selectedKitCodes: codes }), 'KIT-0002');
    codes = toggleKitCode(pkg({ selectedKitCodes: codes }), 'KIT-0003');
    codes = toggleKitCode(pkg({ selectedKitCodes: codes }), 'KIT-0009');
    expect(codes).toEqual(['KIT-0002', 'KIT-0003', 'KIT-0009']);
    expect(toggleKitCode(pkg({ selectedKitCodes: codes }), 'KIT-0002')).toEqual(['KIT-0003', 'KIT-0009']);
  });
});

describe('kitCodes are sent only for a package booking', () => {
  const withKits = pkg({ selectedKitCodes: ['KIT-0001', 'KIT-0002'] });

  it('a package booking sends its picked kits, one of each', () => {
    expect(checkoutKitCodes({ selectedKits: [withKits], byoGears: [] })).toEqual(['KIT-0001', 'KIT-0002']);
    expect(checkoutKitCodes({ selectedKits: [pkg({ selectedKitCodes: ['KIT-0002', 'KIT-0002'] })], byoGears: [] })).toEqual(['KIT-0002']);
  });

  it('never for Build Your Own (or a mixed selection checkout refuses anyway)', () => {
    const gear = { category: 'Chair', brand: 'X', model: null, name: 'Chair', pricing: { '48h': 100, '72h': 150 }, extraPerDayPrice: 0, quantity: 1, availableCount: 3, canSelect: true, imageUrl: null, freeAccessories: [], compatibleAddOns: [] };
    expect(checkoutKitCodes({ selectedKits: [], byoGears: [gear] })).toEqual([]);
    expect(checkoutKitCodes({ selectedKits: [withKits], byoGears: [gear] })).toEqual([]);
  });

  it('kits belong to their package: adding it brings them, another package starts with none, removing it clears them', () => {
    let state = cartReducer(cart(), { type: 'ADD_KIT', kit: pkg({ selectedKitCodes: ['KIT-0001', 'NOPE'] }) });
    expect(state.selectedKits[0].selectedKitCodes).toEqual(['KIT-0001']);
    state = cartReducer(state, { type: 'ADD_KIT', kit: pkg({ id: 'nomad', name: 'The Nomad Kit', packageNumber: 'PKG-0001' }) });
    expect(state.selectedKits[1].selectedKitCodes).toBeUndefined();
    state = cartReducer(state, { type: 'SET_PACKAGE_KIT_CODES', kitId: 'stargazer', codes: ['KIT-0001', 'KIT-0003'] });
    expect(state.selectedKits[0].selectedKitCodes).toEqual(['KIT-0001', 'KIT-0003']);
    state = cartReducer(state, { type: 'REMOVE_KIT', kitId: 'stargazer' });
    state = cartReducer(state, { type: 'ADD_KIT', kit: pkg() });
    expect(state.selectedKits.find((k) => k.id === 'stargazer')?.selectedKitCodes).toBeUndefined();
  });

  it('a catalog refresh keeps picked kits the package still offers and drops the rest', () => {
    const state = cart({ selectedKits: [pkg({ selectedKitCodes: ['KIT-0001', 'KIT-0002'] })] });
    const live = pkg({ upgradeKits: [PLUS, AESTHETIC_2] });
    const next = cartReducer(state, { type: 'REVALIDATE_AGAINST_CATALOG', kits: [live], items: [], gearKinds: null });
    expect(next.selectedKits[0].selectedKitCodes).toEqual(['KIT-0001']);
  });
});

describe('money', () => {
  // A made-up deposit ladder (not GearBnB's).
  const ladder: DepositTier[] = [
    { minTotalCentavos: 0, maxTotalCentavos: 299_999, depositCentavos: 40_000 },
    { minTotalCentavos: 300_000, maxTotalCentavos: null, depositCentavos: 95_000 },
  ];
  const deposit = (selected: PackageKit, rental: number) => calculateSecurityDeposit(cart({ selectedKits: [selected] }), rental, ladder);

  it('the rental fee includes every picked kit', () => {
    const c = cart({ selectedKits: [pkg({ selectedKitCodes: ['KIT-0001', 'KIT-0002'] })], tripDetails: H72 });
    expect(calculateDueBeforeStart(c)).toBe(3200 + 650 + 900);
    expect(chosenKitsPrice(c.selectedKits[0], H72, 'PLUS')).toBe(650);
  });

  it('package + Plus keeps the package deposit, even with a total past a tier', () => {
    const plusOnly = pkg({ selectedKitCodes: ['KIT-0001'] });
    expect(hasAestheticKit(plusOnly)).toBe(false);
    expect(deposit(plusOnly, 3650)).toEqual({ amount: 500, reason: 'PACKAGE', packageAmount: 500 });
  });

  it('package (+ Plus) + Aesthetic pays the higher of its own deposit and the tier for the whole rental', () => {
    expect(deposit(pkg({ selectedKitCodes: ['KIT-0001', 'KIT-0002'] }), 4550)).toEqual({ amount: 950, reason: 'TIER', packageAmount: 500 });
    expect(deposit(pkg({ selectedKitCodes: ['KIT-0002'], depositAmount: 1000 }), 3800)).toEqual({ amount: 1000, reason: 'PACKAGE', packageAmount: 1000 });
  });

  it('promo lines: a Plus kit counts as the package, an Aesthetic kit as its own uncovered line', () => {
    const c = cart({ selectedKits: [pkg({ selectedKitCodes: ['KIT-0001', 'KIT-0002'] })], checkoutSelection: { kitIds: ['stargazer'], itemIds: [], byoGearKeys: [], packageAddOnKeys: {}, byoAddOnKeys: {} } });
    expect(promoLinesForCart(c)).toEqual([
      { scopeKey: 'PACKAGES', unitPriceCentavos: 300_000, quantity: 1 },
      { scopeKey: 'PACKAGES', unitPriceCentavos: 50_000, quantity: 1 },
      { scopeKey: null, unitPriceCentavos: 80_000, quantity: 1 },
    ]);
  });
});
