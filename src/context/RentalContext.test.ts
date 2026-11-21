import { describe, expect, it } from 'vitest';
import type { DepositTier } from '../utils/securityDeposit';
import {
  byoGearKey,
  byoLineKeyOf,
  calculateDueBeforeStart,
  calculateDueBeforeStartByEntryDates,
  cartForDates,
  kitDatesKey,
  selectionDates,
  calculateDueToday,
  calculateSecurityDeposit,
  calculateItemExtrasFee,
  calculateKitExtrasFee,
  calculateRentalDurationDays,
  checkItemAvailability,
  checkKitAvailability,
  filterCartToSelection,
  getItemPrice,
  getKitPrice,
  hasCartEntries,
  isVerificationComplete,
  mergeGuestCart,
  sanitizeCheckoutSelection,
} from './RentalContext';
import type {
  BookableGearSelection,
  CartState,
  IndividualItem,
  PackageKit,
  TripDetails,
  VerificationDocs,
} from '../types/gearbnb';

/**
 * These tests pin down the pricing/availability behaviour that exists today so it can't shift
 * unnoticed while the RMS integration is built. They deliberately assert current behaviour only —
 * including the known duration-tier limitation noted below — and introduce no new business rules.
 */

function makeTripDetails(overrides: Partial<TripDetails> = {}): TripDetails {
  return {
    startDate: '',
    returnDate: '',
    fulfillmentType: 'pickup',
    deliveryAddress: '',
    preferredTime: '',
    destination: '',
    ...overrides,
  };
}

function makeKit(overrides: Partial<PackageKit> = {}): PackageKit {
  return {
    id: 'kit-test',
    packageNumber: 'PKG-TEST',
    name: 'Test Kit',
    description: '',
    depositAmount: 400,
    pricing: { '48h': 2490, '72h': 2790 },
    extraPerDayPrice: 300,
    includedItems: [],
    paxRange: '1–2 Pax',
    capacity: 2,
    imageUrl: '',
    ...overrides,
  };
}

function makeItem(overrides: Partial<IndividualItem> = {}): IndividualItem {
  return {
    id: 'item-test',
    name: 'Test Item',
    category: 'Tents',
    pricing: { '48h': 180, '72h': 198 },
    depositAmount: 500,
    imageUrl: '',
    ...overrides,
  };
}

function makeVerificationDocs(overrides: Partial<VerificationDocs> = {}): VerificationDocs {
  return {
    fullName: 'Juan Dela Cruz',
    phone: '09171234567',
    email: 'juan@example.com',
    documents: {
      idType1: { name: 'id1.jpg', size: 1000, type: 'image/jpeg', storagePath: 'user-1/id1.jpg' },
      idType2: { name: 'id2.jpg', size: 1000, type: 'image/jpeg', storagePath: 'user-1/id2.jpg' },
      verificationVideo: { name: 'capture.mp4', size: 2000, type: 'video/mp4', storagePath: 'user-1/capture.mp4' },
      proofOfBilling: { name: 'bill.pdf', size: 1500, type: 'application/pdf', storagePath: 'user-1/bill.pdf' },
    },
    termsAccepted: true,
    byoAgreementAccepted: true,
    confirmed: true,
    ...overrides,
  };
}

function makeCart(overrides: Partial<CartState> = {}): CartState {
  return {
    selectedKits: [],
    entryDates: {},
    kitExtras: {},
    packageAddOns: {},
    selectedItems: [],
    itemExtras: {},
    byoGears: [],
    byoAddOns: {},
    tripDetails: makeTripDetails(),
    verificationDocs: makeVerificationDocs(),
    checkoutSelection: { kitIds: [], itemIds: [], byoGearKeys: [], packageAddOnKeys: {}, byoAddOnKeys: {} },
    removedItemNames: [],
    ...overrides,
  };
}

describe('sanitizeCheckoutSelection', () => {
  const kit = makeKit({ id: 'kit-1', packageNumber: 'PKG-1', name: 'Test Package' });
  // A normal, top-level Build Your Own gear selection — distinct from a package add-on, and not
  // affected by this fix: kits/items/byoGears must keep restoring as selected for a legacy cart.
  const normalGear: BookableGearSelection = {
    category: 'Tent',
    brand: 'Coleman',
    model: 'Dome',
    name: 'Coleman Dome Tent',
    pricing: { '48h': 300, '72h': 400 },
    extraPerDayPrice: 50,
    quantity: 1,
    availableCount: 3,
    canSelect: true,
    imageUrl: null,
    freeAccessories: [],
    compatibleAddOns: [],
  };
  const tripPodFan: BookableGearSelection = {
    category: 'Fan',
    brand: 'Tri-Pod',
    model: 'Camping',
    name: 'Tri-Pod Camping Fan',
    pricing: { '48h': 150, '72h': 200 },
    extraPerDayPrice: 30,
    quantity: 2,
    availableCount: 1,
    canSelect: true,
    imageUrl: null,
    freeAccessories: [],
    compatibleAddOns: [],
  };
  const restored = {
    selectedKits: [kit],
    selectedItems: [],
    packageAddOns: { [kit.id]: [tripPodFan] },
    byoGears: [normalGear],
    byoAddOns: {},
  };

  it('a legacy cart (no persisted checkoutSelection) keeps the package and normal gear selected but does not auto-select the Tri-Pod package add-on', () => {
    const result = sanitizeCheckoutSelection(undefined, restored);

    expect(result.kitIds).toContain(kit.id);
    expect(result.byoGearKeys).toContain(byoGearKey(normalGear));
    expect(result.packageAddOnKeys[kit.id] ?? []).toEqual([]);

    // filterCartToSelection must therefore keep the package/normal gear but exclude Tri-Pod from
    // a legacy cart until the customer explicitly checks it — the actual customer-facing behavior
    // this fallback change is meant to guarantee.
    const cart = makeCart({
      selectedKits: [kit],
      packageAddOns: { [kit.id]: [tripPodFan] },
      byoGears: [normalGear],
      checkoutSelection: result,
    });
    const filtered = filterCartToSelection(cart);
    expect(filtered.selectedKits.map((k) => k.id)).toContain(kit.id);
    expect(filtered.byoGears.map((g) => byoGearKey(g))).toContain(byoGearKey(normalGear));
    expect(filtered.packageAddOns[kit.id] ?? []).toEqual([]);
  });

  it('an existing persisted checkoutSelection is still restored and sanitized normally, unaffected by the legacy fallback', () => {
    const persisted = {
      kitIds: [kit.id],
      itemIds: [],
      byoGearKeys: [byoGearKey(normalGear)],
      // The customer had already explicitly checked Tri-Pod in a real, previously-saved
      // selection — this must be preserved exactly, not reset by the legacy fallback change.
      packageAddOnKeys: { [kit.id]: [byoGearKey(tripPodFan)] },
      byoAddOnKeys: {},
    };

    const result = sanitizeCheckoutSelection(persisted, restored);

    expect(result.kitIds).toEqual([kit.id]);
    expect(result.byoGearKeys).toEqual([byoGearKey(normalGear)]);
    expect(result.packageAddOnKeys[kit.id]).toEqual([byoGearKey(tripPodFan)]);
  });
});

describe('calculateRentalDurationDays', () => {
  it('counts whole days between start and return', () => {
    expect(
      calculateRentalDurationDays(makeTripDetails({ startDate: '2026-09-10', returnDate: '2026-09-12' })),
    ).toBe(2);
  });

  it('returns 0 when either date is missing', () => {
    expect(calculateRentalDurationDays(makeTripDetails({ startDate: '2026-09-10' }))).toBe(0);
    expect(calculateRentalDurationDays(makeTripDetails({ returnDate: '2026-09-12' }))).toBe(0);
  });

  it('returns 0 when the return date is not after the start date', () => {
    expect(
      calculateRentalDurationDays(makeTripDetails({ startDate: '2026-09-12', returnDate: '2026-09-12' })),
    ).toBe(0);
    expect(
      calculateRentalDurationDays(makeTripDetails({ startDate: '2026-09-12', returnDate: '2026-09-10' })),
    ).toBe(0);
  });

  it('returns 0 for unparseable dates', () => {
    expect(
      calculateRentalDurationDays(makeTripDetails({ startDate: 'not-a-date', returnDate: '2026-09-12' })),
    ).toBe(0);
  });
});

describe('duration tier selection', () => {
  const kit = makeKit();
  const item = makeItem();

  it('uses the 72h tier for an exactly 3-day rental', () => {
    const trip = makeTripDetails({ startDate: '2026-09-10', returnDate: '2026-09-13' });
    expect(getKitPrice(kit, trip)).toBe(2790);
    expect(getItemPrice(item, trip)).toBe(198);
  });

  it('uses the 48h tier for a 2-day rental', () => {
    const trip = makeTripDetails({ startDate: '2026-09-10', returnDate: '2026-09-12' });
    expect(getKitPrice(kit, trip)).toBe(2490);
    expect(getItemPrice(item, trip)).toBe(180);
  });

  it('charges the 72h tier plus the configured extra-day rate for a package rental longer than 3 days', () => {
    // A 5-day rental is 2 extra days beyond the 72h tier: 2790 + 2*300 = 3390. Real gear
    // (IndividualItem) has no extra-day rate at all yet, so it still falls back to the 48h tier —
    // that limitation is unchanged; only Package pricing (getKitPrice) gained extra-day support.
    const trip = makeTripDetails({ startDate: '2026-09-10', returnDate: '2026-09-15' });
    expect(getKitPrice(kit, trip)).toBe(3390);
    expect(getItemPrice(item, trip)).toBe(180);
  });

  it('never charges for extra days when the kit has no configured per-day rate', () => {
    const kitWithoutExtraDayRate = makeKit({ extraPerDayPrice: undefined });
    const trip = makeTripDetails({ startDate: '2026-09-10', returnDate: '2026-09-15' });
    expect(getKitPrice(kitWithoutExtraDayRate, trip)).toBe(2790);
  });

  it('falls back to the 48h tier when no dates are set', () => {
    expect(getKitPrice(kit, makeTripDetails())).toBe(2490);
    expect(getItemPrice(item, makeTripDetails())).toBe(180);
  });
});

describe('calculateSecurityDeposit', () => {
  const gear: BookableGearSelection = {
    category: 'Tent',
    brand: 'Coleman',
    model: 'Dome',
    name: 'Coleman Dome Tent',
    pricing: { '48h': 300, '72h': 400 },
    extraPerDayPrice: 50,
    quantity: 1,
    availableCount: 3,
    canSelect: true,
    imageUrl: null,
    freeAccessories: [],
    compatibleAddOns: [],
  };

  // A made-up ladder (not GearBnB's), as the RMS would send it.
  const ladder: DepositTier[] = [
    { minTotalCentavos: 0, maxTotalCentavos: 149_999, depositCentavos: 21_000 },
    { minTotalCentavos: 150_000, maxTotalCentavos: 450_000, depositCentavos: 42_000 },
    { minTotalCentavos: 450_001, maxTotalCentavos: null, depositCentavos: 63_000 },
  ];

  it('Build Your Own pays the tier for its rental total', () => {
    const cart = makeCart({ byoGears: [gear] });
    expect(calculateSecurityDeposit(cart, 1499.99, ladder)).toEqual({ amount: 210, reason: 'TIER', packageAmount: null });
    expect(calculateSecurityDeposit(cart, 4500, ladder)).toEqual({ amount: 420, reason: 'TIER', packageAmount: null });
    expect(calculateSecurityDeposit(cart, 4500.01, ladder)).toEqual({ amount: 630, reason: 'TIER', packageAmount: null });
  });

  it('Build Your Own has no deposit amount while the tiers are not loaded', () => {
    expect(calculateSecurityDeposit(makeCart({ byoGears: [gear] }), 4500, null)).toEqual({ amount: null, reason: 'TIER', packageAmount: null });
  });

  it('a package on its own keeps its own deposit, with or without the tiers', () => {
    const cart = makeCart({ selectedKits: [makeKit({ depositAmount: 340 })] });
    expect(calculateSecurityDeposit(cart, 6100, ladder)).toEqual({ amount: 340, reason: 'PACKAGE', packageAmount: 340 });
    expect(calculateSecurityDeposit(cart, 6100, null)).toEqual({ amount: 340, reason: 'PACKAGE', packageAmount: 340 });
  });

  it('a package whose extra gear pushes the total over its own deposit pays the tier', () => {
    const kit = makeKit({ depositAmount: 340 });
    const cart = makeCart({ selectedKits: [kit], packageAddOns: { [kit.id]: [gear] } });
    expect(calculateSecurityDeposit(cart, 7000, ladder)).toEqual({ amount: 630, reason: 'TIER', packageAmount: 340 });
    expect(calculateSecurityDeposit(cart, 1000, ladder)).toEqual({ amount: 340, reason: 'PACKAGE', packageAmount: 340 });
    expect(calculateSecurityDeposit(cart, 7000, null).amount).toBeNull();
  });

  it('is 0 with nothing selected', () => {
    expect(calculateSecurityDeposit(makeCart(), 0, ladder).amount).toBe(0);
  });
});

describe('calculateDueToday', () => {
  it('sums deposits across kits and items', () => {
    const cart = makeCart({
      selectedKits: [makeKit({ depositAmount: 400 }), makeKit({ id: 'kit-2', depositAmount: 900 })],
      selectedItems: [makeItem({ depositAmount: 500 })],
    });
    expect(calculateDueToday(cart)).toBe(1800);
  });

  it('is 0 for an empty cart', () => {
    expect(calculateDueToday(makeCart())).toBe(0);
  });

  it('ignores rental duration entirely', () => {
    const kits = [makeKit({ depositAmount: 400 })];
    const short = makeCart({ selectedKits: kits, tripDetails: makeTripDetails({ startDate: '2026-09-10', returnDate: '2026-09-12' }) });
    const long = makeCart({ selectedKits: kits, tripDetails: makeTripDetails({ startDate: '2026-09-10', returnDate: '2026-09-20' }) });
    expect(calculateDueToday(short)).toBe(calculateDueToday(long));
  });
});

describe('add-on fees', () => {
  const kitWithExtras = makeKit({
    extras: [
      { id: 'extra-a', name: 'Plus Kit', price: 399, minDurationHours: 0 },
      { id: 'extra-b', name: 'Cooler', price: 999, minDurationHours: 0 },
    ],
  });
  const itemWithAddOns = makeItem({
    paidAddOns: [{ id: 'addon-poles', name: 'Extra Canopy Poles', price: 99, minDurationHours: 0 }],
  });

  it('counts only the selected kit extras', () => {
    const cart = makeCart({ selectedKits: [kitWithExtras], kitExtras: { 'kit-test': ['extra-a'] } });
    expect(calculateKitExtrasFee(cart)).toBe(399);
  });

  it('sums multiple selected kit extras', () => {
    const cart = makeCart({ selectedKits: [kitWithExtras], kitExtras: { 'kit-test': ['extra-a', 'extra-b'] } });
    expect(calculateKitExtrasFee(cart)).toBe(1398);
  });

  it('ignores selected ids that are not offered on the kit', () => {
    const cart = makeCart({ selectedKits: [kitWithExtras], kitExtras: { 'kit-test': ['extra-unknown'] } });
    expect(calculateKitExtrasFee(cart)).toBe(0);
  });

  it('counts only the selected item add-ons', () => {
    const cart = makeCart({ selectedItems: [itemWithAddOns], itemExtras: { 'item-test': ['addon-poles'] } });
    expect(calculateItemExtrasFee(cart)).toBe(99);
  });

  it('is 0 when nothing is selected', () => {
    const cart = makeCart({ selectedKits: [kitWithExtras], selectedItems: [itemWithAddOns] });
    expect(calculateKitExtrasFee(cart)).toBe(0);
    expect(calculateItemExtrasFee(cart)).toBe(0);
  });
});

describe('calculateDueBeforeStart', () => {
  it('combines kit tier prices, item tier prices, and both add-on fees', () => {
    const cart = makeCart({
      tripDetails: makeTripDetails({ startDate: '2026-09-10', returnDate: '2026-09-12' }),
      selectedKits: [makeKit({ extras: [{ id: 'extra-a', name: 'Plus Kit', price: 399, minDurationHours: 0 }] })],
      kitExtras: { 'kit-test': ['extra-a'] },
      selectedItems: [
        makeItem({ paidAddOns: [{ id: 'addon-poles', name: 'Extra Canopy Poles', price: 99, minDurationHours: 0 }] }),
      ],
      itemExtras: { 'item-test': ['addon-poles'] },
    });
    // 2490 (kit 48h) + 399 (kit extra) + 180 (item 48h) + 99 (item add-on)
    expect(calculateDueBeforeStart(cart)).toBe(3168);
  });

  it('excludes deposits', () => {
    const cart = makeCart({
      tripDetails: makeTripDetails({ startDate: '2026-09-10', returnDate: '2026-09-12' }),
      selectedKits: [makeKit({ depositAmount: 5000 })],
    });
    expect(calculateDueBeforeStart(cart)).toBe(2490);
  });

  it('is 0 for an empty cart', () => {
    expect(calculateDueBeforeStart(makeCart())).toBe(0);
  });
});

describe('availability', () => {
  const blackout = [{ start: '2026-08-15', end: '2026-08-17' }];

  it('treats everything as available before dates are chosen', () => {
    expect(checkKitAvailability(makeKit({ unavailableRanges: blackout }), null)).toBe(true);
    expect(checkItemAvailability(makeItem({ unavailableRanges: blackout }), null)).toBe(true);
  });

  it('blocks an out-of-stock kit regardless of dates', () => {
    expect(checkKitAvailability(makeKit({ isOutOfStock: true }), null)).toBe(false);
    expect(
      checkKitAvailability(makeKit({ isOutOfStock: true }), { start: '2026-01-01', end: '2026-01-02' }),
    ).toBe(false);
  });

  // addKit's own enforcement is `if (!checkKitAvailability(kit, null)) return false;` — a package
  // RMS reports as unselectable (surfaced as isOutOfStock: true, from its own canSelect; see
  // applyPackageSelectability in supabaseCatalog.ts) is rejected at the actual cart-mutation
  // boundary, not just hidden/disabled in the UI. This pins the exact boolean addKit relies on.
  it('rejects a package RMS reports as not currently selectable (canSelect: false → isOutOfStock: true) — the same check addKit performs before adding to the cart', () => {
    expect(checkKitAvailability(makeKit({ isOutOfStock: true }), null)).toBe(false);
  });

  it('accepts a package RMS reports as currently selectable (canSelect: true → isOutOfStock: false)', () => {
    expect(checkKitAvailability(makeKit({ isOutOfStock: false }), null)).toBe(true);
  });

  it('blocks an out-of-stock item regardless of dates', () => {
    expect(checkItemAvailability(makeItem({ isOutOfStock: true }), null)).toBe(false);
  });

  it('blocks a range overlapping a blackout window', () => {
    const kit = makeKit({ unavailableRanges: blackout });
    expect(checkKitAvailability(kit, { start: '2026-08-16', end: '2026-08-18' })).toBe(false);
    expect(checkKitAvailability(kit, { start: '2026-08-14', end: '2026-08-15' })).toBe(false);
  });

  it('allows a range clear of the blackout window', () => {
    const kit = makeKit({ unavailableRanges: blackout });
    expect(checkKitAvailability(kit, { start: '2026-08-18', end: '2026-08-20' })).toBe(true);
    expect(checkKitAvailability(kit, { start: '2026-08-10', end: '2026-08-14' })).toBe(true);
  });

  it('allows anything with no blackout windows', () => {
    expect(checkItemAvailability(makeItem(), { start: '2026-08-16', end: '2026-08-18' })).toBe(true);
  });
});

describe('isVerificationComplete', () => {
  it('passes when contact details, all slots, terms and confirmation are present (package booking)', () => {
    expect(isVerificationComplete(makeVerificationDocs(), false)).toBe(true);
  });

  it.each(['fullName', 'phone', 'email'] as const)('fails when %s is blank', (field) => {
    expect(isVerificationComplete(makeVerificationDocs({ [field]: '   ' }), false)).toBe(false);
  });

  it.each(['idType1', 'idType2', 'verificationVideo', 'proofOfBilling'] as const)(
    'fails when the %s slot is empty',
    (slot) => {
      const docs = makeVerificationDocs();
      expect(isVerificationComplete({ ...docs, documents: { ...docs.documents, [slot]: null } }, false)).toBe(false);
    },
  );

  it('fails when a file is selected but not yet uploaded (storagePath still null)', () => {
    const docs = makeVerificationDocs();
    const stillUploading = {
      ...docs,
      documents: {
        ...docs.documents,
        idType1: { name: 'id1.jpg', size: 1000, type: 'image/jpeg', storagePath: null },
      },
    };
    expect(isVerificationComplete(stillUploading, false)).toBe(false);
  });

  it('passes when a slot uses a document saved from an earlier booking (nothing uploaded for it)', () => {
    const docs = makeVerificationDocs();
    const saved = {
      ...docs,
      documents: {
        ...docs.documents,
        idType1: {
          name: 'Saved document',
          size: 0,
          type: '',
          storagePath: null,
          savedDocument: { uploadedAt: '2026-10-01T00:00:00.000Z', verifiedAt: '2026-10-02T00:00:00.000Z', expiresAt: '2026-12-30T00:00:00.000Z', fromBookingNumber: 'GB-2026-1001-01' },
        },
      },
    };
    expect(isVerificationComplete(saved, false)).toBe(true);
  });

  it('fails when terms are not accepted', () => {
    expect(isVerificationComplete(makeVerificationDocs({ termsAccepted: false }), false)).toBe(false);
  });

  it('is complete without a separate save press once everything is in', () => {
    expect(isVerificationComplete(makeVerificationDocs({ confirmed: false }), false)).toBe(true);
  });

  it('counts saved documents (no new upload) as filled slots', () => {
    const saved = { name: 'Saved', size: 0, type: '', storagePath: null, savedDocument: { uploadedAt: '2026-01-01', verifiedAt: '2026-01-02', expiresAt: '2027-01-01', fromBookingNumber: 'GB-1' } };
    const docs = makeVerificationDocs({
      confirmed: false,
      documents: { idType1: saved, idType2: saved, verificationVideo: saved, proofOfBilling: saved },
    });
    expect(isVerificationComplete(docs, false)).toBe(true);
  });

  it('accepts any file type in a slot — the gate is artifact-agnostic', () => {
    const docs = makeVerificationDocs();
    const asPhoto = {
      ...docs,
      documents: {
        ...docs.documents,
        verificationVideo: { name: 'selfie.jpg', size: 900, type: 'image/jpeg', storagePath: 'user-1/selfie.jpg' },
      },
    };
    expect(isVerificationComplete(asPhoto, false)).toBe(true);
  });

  it('ignores byoAgreementAccepted for a package booking, even if false', () => {
    expect(isVerificationComplete(makeVerificationDocs({ byoAgreementAccepted: false }), false)).toBe(true);
  });

  it('requires byoAgreementAccepted for a BYO booking', () => {
    expect(isVerificationComplete(makeVerificationDocs({ byoAgreementAccepted: false }), true)).toBe(false);
  });

  it('passes for a BYO booking once byoAgreementAccepted is also true', () => {
    expect(isVerificationComplete(makeVerificationDocs({ byoAgreementAccepted: true }), true)).toBe(true);
  });
});

describe('per-entry rental dates', () => {
  const weekendA = { startDate: '2099-10-22', returnDate: '2099-10-24' }; // 2 days -> 48h tier
  const weekendB = { startDate: '2099-10-30', returnDate: '2099-11-02' }; // 3 days -> 72h tier
  const kit = makeKit({ id: 'kit-1', pricing: { '48h': 2000, '72h': 2600 } });
  const tentKind: BookableGearSelection = {
    category: 'Tent',
    brand: 'Coleman',
    model: 'Dome',
    name: 'Coleman Dome Tent',
    pricing: { '48h': 300, '72h': 400 },
    extraPerDayPrice: 50,
    quantity: 2,
    availableCount: 3,
    canSelect: true,
    imageUrl: null,
    freeAccessories: [],
    compatibleAddOns: [],
  };
  const tentA: BookableGearSelection = { ...tentKind, ...weekendA };
  const tentB: BookableGearSelection = { ...tentKind, quantity: 1, ...weekendB };
  const chairA: BookableGearSelection = { ...tentKind, category: 'Chair', brand: 'Naturehike', model: 'Moon', name: 'Moon Chair', pricing: { '48h': 100, '72h': 150 }, quantity: 1, ...weekendA };

  it('gives the same gear on different dates its own cart line', () => {
    expect(byoLineKeyOf(tentA)).not.toBe(byoLineKeyOf(tentB));
    expect(byoLineKeyOf(tentA).startsWith(byoGearKey(tentKind))).toBe(true);
    // A line with no dates keeps the plain gear key (what every saved cart used before).
    expect(byoLineKeyOf(tentKind)).toBe(byoGearKey(tentKind));
  });

  it('prices each entry for its own dates, not the dates being browsed', () => {
    const cart = makeCart({
      selectedKits: [kit],
      byoGears: [tentA, tentB],
      entryDates: { [kitDatesKey('kit-1')]: weekendA },
      // Browsing some other dates entirely must not change any price.
      tripDetails: makeTripDetails({ startDate: '2099-12-01', returnDate: '2099-12-05' }),
    });
    // Package for 2 days (2000) + two tents for 2 days (2 x 300) + the same tent for 3 days (400).
    expect(calculateDueBeforeStartByEntryDates(cart)).toBe(2000 + 600 + 400);
  });

  it('finds the one date range shared by what is checked, or flags mixed dates', () => {
    const selection = (keys: string[]) => ({ kitIds: [], itemIds: [], byoGearKeys: keys, packageAddOnKeys: {}, byoAddOnKeys: {} });
    const cart = makeCart({ byoGears: [tentA, tentB, chairA] });

    const sameWeekend = { ...cart, checkoutSelection: selection([byoLineKeyOf(tentA), byoLineKeyOf(chairA)]) };
    expect(selectionDates(sameWeekend)).toEqual({ dates: weekendA, mixed: false, missing: false });

    const both = { ...cart, checkoutSelection: selection([byoLineKeyOf(tentA), byoLineKeyOf(tentB)]) };
    expect(selectionDates(both)).toMatchObject({ dates: null, mixed: true });

    const onlyB = { ...cart, checkoutSelection: selection([byoLineKeyOf(tentB)]) };
    expect(selectionDates(onlyB).dates).toEqual(weekendB);

    const undated = makeCart({ byoGears: [tentKind], checkoutSelection: selection([byoGearKey(tentKind)]) });
    expect(selectionDates(undated)).toMatchObject({ dates: null, missing: true });
  });

  it('keeps only the entries for the dates being browsed', () => {
    const cart = makeCart({
      selectedKits: [kit],
      byoGears: [tentA, tentB, chairA],
      byoAddOns: { [byoLineKeyOf(tentA)]: [], [byoLineKeyOf(tentB)]: [] },
      entryDates: { [kitDatesKey('kit-1')]: weekendA },
    });
    const forA = cartForDates(cart, weekendA);
    expect(forA.selectedKits.map((k) => k.id)).toEqual(['kit-1']);
    expect(forA.byoGears).toEqual([tentA, chairA]);
    expect(Object.keys(forA.byoAddOns)).toEqual([byoLineKeyOf(tentA)]);
    const forB = cartForDates(cart, weekendB);
    expect(forB.selectedKits).toEqual([]);
    expect(forB.byoGears).toEqual([tentB]);
  });
});

describe('mergeGuestCart (signing in after filling a cart as a guest)', () => {
  const weekend = { startDate: '2099-10-22', returnDate: '2099-10-24' };
  const tent: BookableGearSelection = {
    category: 'Tent',
    brand: 'Coleman',
    model: 'Dome',
    name: 'Coleman Dome Tent',
    pricing: { '48h': 300, '72h': 400 },
    extraPerDayPrice: 50,
    quantity: 1,
    availableCount: 3,
    canSelect: true,
    imageUrl: null,
    freeAccessories: [],
    compatibleAddOns: [],
    ...weekend,
  };
  const chair: BookableGearSelection = { ...tent, category: 'Chair', brand: 'Naturehike', model: 'Moon', name: 'Moon Chair' };
  const noSelection = { kitIds: [], itemIds: [], byoGearKeys: [], packageAddOnKeys: {}, byoAddOnKeys: {} };

  it('gives an empty account everything from the guest cart, keeping the account contact details', () => {
    const kit = makeKit({ id: 'kit-1' });
    const guest = makeCart({
      selectedKits: [kit],
      entryDates: { [kitDatesKey('kit-1')]: weekend },
      byoGears: [tent],
      tripDetails: makeTripDetails({ ...weekend, destination: 'Tanay' }),
      verificationDocs: makeVerificationDocs({ fullName: '', phone: '', email: '' }),
      checkoutSelection: { ...noSelection, kitIds: ['kit-1'], byoGearKeys: [byoLineKeyOf(tent)] },
    });
    const own = makeCart({ checkoutSelection: noSelection });
    const merged = mergeGuestCart(own, guest);
    expect(merged.selectedKits).toEqual([kit]);
    expect(merged.byoGears).toEqual([tent]);
    expect(merged.entryDates).toEqual({ [kitDatesKey('kit-1')]: weekend });
    expect(merged.checkoutSelection.kitIds).toEqual(['kit-1']);
    expect(merged.checkoutSelection.byoGearKeys).toEqual([byoLineKeyOf(tent)]);
    expect(merged.tripDetails.destination).toBe('Tanay');
    expect(merged.verificationDocs.fullName).toBe('Juan Dela Cruz');
  });

  it('keeps what the account already had and adds the guest picks', () => {
    const own = makeCart({
      selectedItems: [makeItem({ id: 'item-1' })],
      byoGears: [chair],
      checkoutSelection: { ...noSelection, itemIds: ['item-1'], byoGearKeys: [byoLineKeyOf(chair)] },
    });
    const guest = makeCart({ byoGears: [tent], checkoutSelection: { ...noSelection, byoGearKeys: [byoLineKeyOf(tent)] } });
    const merged = mergeGuestCart(own, guest);
    expect(merged.selectedItems.map((item) => item.id)).toEqual(['item-1']);
    expect(merged.byoGears.map((gear) => gear.name)).toEqual(['Moon Chair', 'Coleman Dome Tent']);
    expect(merged.checkoutSelection.byoGearKeys).toEqual([byoLineKeyOf(chair), byoLineKeyOf(tent)]);
    expect(merged.checkoutSelection.itemIds).toEqual(['item-1']);
  });

  it('uses the guest version when the same gear for the same dates is in both, never doubling it', () => {
    const own = makeCart({ byoGears: [{ ...tent, quantity: 1 }], checkoutSelection: { ...noSelection, byoGearKeys: [byoLineKeyOf(tent)] } });
    const guest = makeCart({ byoGears: [{ ...tent, quantity: 2 }], checkoutSelection: { ...noSelection, byoGearKeys: [byoLineKeyOf(tent)] } });
    const merged = mergeGuestCart(own, guest);
    expect(merged.byoGears).toHaveLength(1);
    expect(merged.byoGears[0].quantity).toBe(2);
    expect(merged.checkoutSelection.byoGearKeys).toEqual([byoLineKeyOf(tent)]);
  });

  it('uses the guest version of a package that is in both, with its add-ons and dates', () => {
    const kit = makeKit({ id: 'kit-1' });
    const own = makeCart({
      selectedKits: [kit],
      packageAddOns: { 'kit-1': [chair] },
      entryDates: { [kitDatesKey('kit-1')]: { startDate: '2099-01-01', returnDate: '2099-01-03' } },
      checkoutSelection: { ...noSelection, kitIds: ['kit-1'], packageAddOnKeys: { 'kit-1': [byoGearKey(chair)] } },
    });
    const guest = makeCart({
      selectedKits: [kit],
      packageAddOns: { 'kit-1': [tent] },
      entryDates: { [kitDatesKey('kit-1')]: weekend },
      checkoutSelection: { ...noSelection, kitIds: ['kit-1'], packageAddOnKeys: { 'kit-1': [byoGearKey(tent)] } },
    });
    const merged = mergeGuestCart(own, guest);
    expect(merged.selectedKits).toHaveLength(1);
    expect(merged.packageAddOns['kit-1']).toEqual([tent]);
    expect(merged.entryDates[kitDatesKey('kit-1')]).toEqual(weekend);
    expect(merged.checkoutSelection.kitIds).toEqual(['kit-1']);
    expect(merged.checkoutSelection.packageAddOnKeys).toEqual({ 'kit-1': [byoGearKey(tent)] });
  });

  it('only lets trip details the guest actually set replace the account ones', () => {
    const own = makeCart({ tripDetails: makeTripDetails({ fulfillmentType: 'delivery', deliveryAddress: 'Las Pinas', destination: 'Rizal' }) });
    const guest = makeCart({ byoGears: [tent], tripDetails: makeTripDetails({ ...weekend }) });
    const merged = mergeGuestCart(own, guest);
    expect(merged.tripDetails).toEqual(
      makeTripDetails({ ...weekend, fulfillmentType: 'delivery', deliveryAddress: 'Las Pinas', destination: 'Rizal' }),
    );
  });

  it('hasCartEntries counts packages, gear and Build Your Own lines, not dates alone', () => {
    expect(hasCartEntries(makeCart({ tripDetails: makeTripDetails(weekend) }))).toBe(false);
    expect(hasCartEntries(makeCart({ selectedKits: [makeKit()] }))).toBe(true);
    expect(hasCartEntries(makeCart({ selectedItems: [makeItem()] }))).toBe(true);
    expect(hasCartEntries(makeCart({ byoGears: [tent] }))).toBe(true);
  });
});
