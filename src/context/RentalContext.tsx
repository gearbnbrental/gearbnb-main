import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  type Dispatch,
  type ReactNode,
} from 'react';
import type {
  BookableAddOn,
  BookableAddOnSelection,
  BookableGearKind,
  BookableGearSelection,
  CartState,
  CheckoutSelection,
  DateRange,
  EntryDates,
  IndividualItem,
  PackageKit,
  TripDetails,
  VerificationDocs,
  VerificationDocumentKey,
} from '../types/gearbnb';
import { expandGearKinds } from '../utils/gearVariants';
import { reconcileGearLine } from '../utils/gearReconcile';
import { dropStaleTripDates } from '../utils/duration';
import { isSlotFilled } from '../utils/savedDocuments';
import { requiredDeposit, type DepositReason, type DepositTier } from '../utils/securityDeposit';
import { useDepositTiers } from './useDepositTiers';
import { useCatalog } from './useCatalog';
import { useAuth } from './AuthContext';
import { trackAddToCart } from '../utils/metaTracking';
import { kitForEdition } from '../utils/kitEdition';
import { chosenKitsPrice, hasAestheticKit, sanitizeKitCodes } from '../utils/packageKits';
import type { CartLinkPlan } from '../utils/aiCartLink';

const MS_PER_DAY = 1000 * 60 * 60 * 24;

const initialTripDetails: TripDetails = {
  startDate: '',
  returnDate: '',
  fulfillmentType: 'pickup',
  deliveryAddress: '',
  preferredTime: '',
  destination: '',
};

const initialVerificationDocs: VerificationDocs = {
  fullName: '',
  phone: '',
  email: '',
  documents: {
    idType1: null,
    idType2: null,
    verificationVideo: null,
    proofOfBilling: null,
  },
  termsAccepted: false,
  byoAgreementAccepted: false,
  confirmed: false,
};

const initialCheckoutSelection: CheckoutSelection = {
  kitIds: [],
  itemIds: [],
  byoGearKeys: [],
  packageAddOnKeys: {},
  byoAddOnKeys: {},
};

const initialCartState: CartState = {
  selectedKits: [],
  kitExtras: {},
  packageAddOns: {},
  selectedItems: [],
  itemExtras: {},
  byoGears: [],
  byoAddOns: {},
  entryDates: {},
  tripDetails: initialTripDetails,
  verificationDocs: initialVerificationDocs,
  checkoutSelection: initialCheckoutSelection,
  removedItemNames: [],
};

/** Identifies a Build Your Own gear kind (or add-on) the same way the RMS does — there is no
 * client-side id, only this category+brand+model triple. Used both as the React list key and as
 * the key into `byoAddOns`. */
export function byoGearKey(gear: { category: string; brand: string; model: string | null; color?: string }): string {
  // A color-pinned line (Black vs Khaki of the same kind) is its own cart line; a line without a
  // color keeps exactly the key it always had, so carts saved before colors existed still match.
  return `${gear.category}|${gear.brand}|${gear.model ?? ''}${gear.color ? `|${gear.color}` : ''}`;
}

/** Key into CartState.entryDates for a package (by its cart id). A package's add-ons use it too. */
export function kitDatesKey(kitId: string): string {
  return `kit:${kitId}`;
}

const NO_DATES: EntryDates = { startDate: '', returnDate: '' };

/** The dates a cart entry was added for ('' dates when unknown). */
export function entryDatesFor(cart: Pick<CartState, 'entryDates'>, key: string): EntryDates {
  // `?.` as well: a cart object from before this field existed (e.g. one still in memory across a
  // hot reload) must read as "no dates", never crash the page.
  return cart.entryDates?.[key] ?? NO_DATES;
}

/** `tripDetails` with one entry's own dates swapped in — for pricing or showing that entry. */
export function tripDetailsForEntry(cart: Pick<CartState, 'entryDates' | 'tripDetails'>, key: string): TripDetails {
  return { ...cart.tripDetails, ...entryDatesFor(cart, key) };
}

export function sameDates(a: EntryDates, b: EntryDates): boolean {
  return a.startDate === b.startDate && a.returnDate === b.returnDate;
}

function hasDates(dates: EntryDates): boolean {
  return Boolean(dates.startDate && dates.returnDate);
}

/**
 * Identifies one Build Your Own LINE: the gear (byoGearKey) plus the dates it's rented for, so the
 * same tent can be in the cart once for one weekend and again for another. A line with no dates
 * keeps the plain gear key (what every line used before lines had dates). Used for checkout
 * selection (CheckoutSelection.byoGearKeys) and as the key into byoAddOns.
 */
export function byoLineKey(gear: { category: string; brand: string; model: string | null; color?: string }, dates: EntryDates): string {
  const base = byoGearKey(gear);
  return hasDates(dates) ? `${base}@${dates.startDate}~${dates.returnDate}` : base;
}

/** The dates a Build Your Own line was added for ('' when unknown). */
export function byoLineDates(gear: Pick<BookableGearSelection, 'startDate' | 'returnDate'>): EntryDates {
  return { startDate: gear.startDate ?? '', returnDate: gear.returnDate ?? '' };
}

/** byoLineKey of a line already in the cart (its own dates). */
export function byoLineKeyOf(gear: BookableGearSelection): string {
  return byoLineKey(gear, byoLineDates(gear));
}

/** The dates a BYO quantity change applies to: a cart line's own, else the dates being browsed. */
function byoDatesForChange(gear: BookableGearKind | BookableGearSelection, tripDetails: TripDetails): EntryDates {
  const line = gear as Partial<BookableGearSelection>;
  return line.startDate !== undefined && line.returnDate !== undefined
    ? { startDate: line.startDate, returnDate: line.returnDate }
    : { startDate: tripDetails.startDate, returnDate: tripDetails.returnDate };
}

/**
 * The one date range shared by everything checked for checkout, or why there isn't one: `mixed`
 * when checked entries were added for different dates (one booking has one date range), `missing`
 * when a checked entry has no dates. Individual (legacy) items carry no dates of their own and are
 * blocked from checkout separately, so they're ignored here.
 */
export function selectionDates(
  cart: Pick<CartState, 'entryDates' | 'selectedKits' | 'byoGears' | 'checkoutSelection'>,
): { dates: EntryDates | null; mixed: boolean; missing: boolean } {
  const selected = filterCartToSelection(cart as CartState);
  const all = [
    ...selected.selectedKits.map((kit) => entryDatesFor(cart, kitDatesKey(kit.id))),
    ...selected.byoGears.map(byoLineDates),
  ];
  const dated = all.filter(hasDates);
  const missing = dated.length < all.length;
  const first = dated[0] ?? null;
  const mixed = dated.some((dates) => !sameDates(dates, first!));
  return { dates: !mixed && !missing ? first : null, mixed, missing };
}

/** Only the entries of a cart added for `dates` (plus any with no dates) — what the catalog shows
 *  as "in your cart" and counts against stock while those dates are being browsed. */
export function cartForDates<T extends Pick<CartState, 'entryDates' | 'selectedKits' | 'byoGears' | 'byoAddOns' | 'packageAddOns'>>(
  cart: T,
  dates: EntryDates,
): T {
  const matches = (entry: EntryDates) => !hasDates(entry) || sameDates(entry, dates);
  const selectedKits = cart.selectedKits.filter((kit) => matches(entryDatesFor(cart, kitDatesKey(kit.id))));
  const byoGears = cart.byoGears.filter((gear) => matches(byoLineDates(gear)));
  const keptLineKeys = new Set(byoGears.map(byoLineKeyOf));
  const keptKitIds = new Set(selectedKits.map((kit) => kit.id));
  return {
    ...cart,
    selectedKits,
    byoGears,
    byoAddOns: Object.fromEntries(Object.entries(cart.byoAddOns).filter(([key]) => keptLineKeys.has(key))),
    packageAddOns: Object.fromEntries(Object.entries(cart.packageAddOns).filter(([kitId]) => keptKitIds.has(kitId))),
  };
}

/** A signed-out visitor's cart. Guests can fill a cart; only checkout needs an account, and signing
 *  in moves this cart into the account's own (see mergeGuestCart). A new key rather than the old
 *  `gearbnb.cart.v1`: that one only ever legitimately held dates, and any older cart contents left in
 *  it must not suddenly reappear, so it is simply removed. */
const GUEST_CART_STORAGE_KEY = 'gearbnb.cart.v2.guest';
const OLD_GUEST_CART_STORAGE_KEY = 'gearbnb.cart.v1';

/** One authenticated customer's own cart, isolated from every other account (and from the guest
 *  cart) on the same browser — the actual fix for a cart "belonging" to the wrong signed-in user.
 *  Keyed by the verified Supabase auth user id, never anything client-chosen. */
function userCartStorageKey(authUserId: string): string {
  return `gearbnb.cart.v1.user.${authUserId}`;
}

/**
 * The slices of the cart that survive a reload. Verification state is mostly deliberately
 * excluded: the browser File objects behind an upload can't be serialised, and persisting slot
 * metadata without them would let the submission gate pass on files the page no longer holds —
 * see loadPersistedCart's own per-user branch, which still starts `documents`/`confirmed`/the
 * agreement checkboxes empty. The one exception is `verificationContact`: plain text the customer
 * already typed (never a file, a token, or anything sensitive), persisted so it isn't lost to a
 * refresh or an accidental nav-away — the actual "verification DETAILS shouldn't disappear" ask,
 * without touching the file-upload gate's correctness at all.
 */
interface PersistedCart {
  selectedKits: PackageKit[];
  kitExtras: Record<string, string[]>;
  packageAddOns: Record<string, BookableGearSelection[]>;
  selectedItems: IndividualItem[];
  itemExtras: Record<string, string[]>;
  byoGears: BookableGearSelection[];
  byoAddOns: Record<string, BookableAddOnSelection[]>;
  /** Absent in carts saved before entries had their own dates — see loadPersistedCart. */
  entryDates?: Record<string, EntryDates>;
  tripDetails: TripDetails;
  verificationContact: Pick<VerificationDocs, 'fullName' | 'phone' | 'email'>;
  /** The customer's own include/exclude-from-checkout choices — persisted (unlike verification
   *  documents) so a refresh no longer silently re-includes something the customer had unchecked.
   *  Sanitized against the rest of this restored cart in loadPersistedCart, never trusted as-is. */
  checkoutSelection: CheckoutSelection;
}

const EMPTY_VERIFICATION_CONTACT: Pick<VerificationDocs, 'fullName' | 'phone' | 'email'> = {
  fullName: '',
  phone: '',
  email: '',
};


/**
 * Restores a persisted `checkoutSelection` against what actually survived the rest of restoration
 * above (selectedKits/selectedItems/packageAddOns/byoGears/byoAddOns, already sanitized) — a stale
 * id/key pointing at something that's gone (removed, corrupted, or dropped by sanitization) is
 * dropped rather than trusted, same reasoning as packageAddOns/byoAddOns' own sanitization just
 * above. `persisted` is `undefined` only for a cart saved before this field existed (an older
 * localStorage payload) — that one case falls back to the pre-existing "everything restored starts
 * selected" behavior for kits/items/byoGears only, since there's no real prior choice to preserve
 * for those. Package/BYO add-ons are deliberately NOT auto-selected in that fallback (unlike
 * kits/items/byoGears): an add-on the customer never re-confirmed this session must require an
 * explicit checkbox before it can ride along into an availability check or a booking — see the
 * "Tri-Pod Camping Fan" legacy-cart bug this fixes. Any other cart, however partial or malformed,
 * restores exactly what it can and discards the rest, never re-selecting something the customer
 * had actually unchecked.
 */
export function sanitizeCheckoutSelection(
  persisted: Partial<CheckoutSelection> | undefined,
  restored: {
    selectedKits: PackageKit[];
    selectedItems: IndividualItem[];
    packageAddOns: Record<string, BookableGearSelection[]>;
    byoGears: BookableGearSelection[];
    byoAddOns: Record<string, BookableAddOnSelection[]>;
  },
): CheckoutSelection {
  const validKitIds = new Set(restored.selectedKits.map((kit) => kit.id));
  const validItemIds = new Set(restored.selectedItems.map((item) => item.id));
  const validByoGearKeys = new Set(restored.byoGears.map(byoLineKeyOf));

  if (!persisted) {
    // Kits/items/byoGears keep the pre-existing "everything restored starts selected" behavior —
    // there's no prior explicit choice to preserve for a cart this old, and it's the same
    // top-level entry a customer already reviews via its own checkbox on the Cart page. Add-ons,
    // however, start UNselected: they're a second, independent selection level the customer never
    // had a chance to set for this legacy cart, and defaulting them to selected is exactly what
    // silently reintroduced a stale add-on (e.g. "Tri-Pod Camping Fan") into an availability check
    // or booking payload the customer never asked for.
    return {
      kitIds: [...validKitIds],
      itemIds: [...validItemIds],
      byoGearKeys: [...validByoGearKeys],
      packageAddOnKeys: {},
      byoAddOnKeys: {},
    };
  }

  const packageAddOnKeys: Record<string, string[]> = {};
  for (const [kitId, keys] of Object.entries(persisted.packageAddOnKeys ?? {})) {
    if (!validKitIds.has(kitId) || !Array.isArray(keys)) continue;
    const validKeys = new Set((restored.packageAddOns[kitId] ?? []).map((gear) => byoGearKey(gear)));
    const kept = keys.filter((key) => validKeys.has(key));
    if (kept.length > 0) packageAddOnKeys[kitId] = kept;
  }
  const byoAddOnKeys: Record<string, string[]> = {};
  for (const [gearKey, keys] of Object.entries(persisted.byoAddOnKeys ?? {})) {
    if (!validByoGearKeys.has(gearKey) || !Array.isArray(keys)) continue;
    const validKeys = new Set((restored.byoAddOns[gearKey] ?? []).map((addOn) => byoGearKey(addOn)));
    const kept = keys.filter((key) => validKeys.has(key));
    if (kept.length > 0) byoAddOnKeys[gearKey] = kept;
  }

  return {
    kitIds: (Array.isArray(persisted.kitIds) ? persisted.kitIds : []).filter((id) => validKitIds.has(id)),
    itemIds: (Array.isArray(persisted.itemIds) ? persisted.itemIds : []).filter((id) => validItemIds.has(id)),
    byoGearKeys: (Array.isArray(persisted.byoGearKeys) ? persisted.byoGearKeys : []).filter((key) =>
      validByoGearKeys.has(key),
    ),
    packageAddOnKeys,
    byoAddOnKeys,
  };
}

function loadPersistedCart(storageKey: string): CartState {
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return initialCartState;

    const parsed = JSON.parse(raw) as Partial<PersistedCart>;

    const selectedKits = Array.isArray(parsed.selectedKits) ? parsed.selectedKits : [];
    const selectedItems = Array.isArray(parsed.selectedItems) ? parsed.selectedItems : [];
    // Same sanitization reasoning as byoAddOns below: an entry whose parent kit is no longer in
    // the restored cart is dropped outright, and a corrupted (non-positive/non-integer) quantity
    // is filtered out rather than trusted — these become real reserved inventory at submission.
    const validKitIds = new Set(selectedKits.map((kit) => kit.id));
    const packageAddOns: Record<string, BookableGearSelection[]> = {};
    for (const [kitId, gears] of Object.entries(parsed.packageAddOns ?? {})) {
      if (!validKitIds.has(kitId) || !Array.isArray(gears)) continue;
      const sanitized = gears.filter((gear) => Number.isInteger(gear?.quantity) && gear.quantity > 0);
      if (sanitized.length > 0) packageAddOns[kitId] = sanitized;
    }
    // The dates the whole cart used before entries had their own: what a package or a Build Your Own
    // line saved before then was booked for, so nothing moves on upgrade. Unlike tripDetails, past
    // dates are kept rather than cleared: the cart shows them and checkout asks for new ones,
    // instead of an entry silently losing its dates.
    const legacyDates: EntryDates = {
      startDate: typeof parsed.tripDetails?.startDate === 'string' ? parsed.tripDetails.startDate : '',
      returnDate: typeof parsed.tripDetails?.returnDate === 'string' ? parsed.tripDetails.returnDate : '',
    };
    // Sanitized here, at hydration, rather than relying solely on REVALIDATE_AGAINST_CATALOG:
    // that pass deliberately leaves byoGears untouched whenever the (no-mock-fallback) gear
    // catalog hasn't loaded yet or failed to — correct for not wiping a legitimate BYO selection
    // on a transient outage, but it means a corrupted quantity (negative, zero, non-integer —
    // whether from manual localStorage tampering or a bug elsewhere) could otherwise sit in the
    // cart, priced and totaled as-is, for as long as the gear catalog stays unavailable.
    // A line saved without dates takes the legacy dates; `rekey` maps its old (gear-only) key to its
    // new line key so its add-ons and checkout choice follow it.
    const rekey = new Map<string, string>();
    const byoGears = (Array.isArray(parsed.byoGears) ? parsed.byoGears : [])
      .filter((gear) => Number.isInteger(gear?.quantity) && gear.quantity > 0)
      .map((gear) => {
        if (typeof gear.startDate === 'string' && typeof gear.returnDate === 'string') return gear;
        const dated = { ...gear, startDate: legacyDates.startDate, returnDate: legacyDates.returnDate };
        rekey.set(byoGearKey(gear), byoLineKeyOf(dated));
        return dated;
      });
    const newKey = (key: string) => rekey.get(key) ?? key;
    const validByoGearKeys = new Set(byoGears.map(byoLineKeyOf));
    const byoAddOns: Record<string, BookableAddOnSelection[]> = {};
    for (const [savedKey, addOns] of Object.entries(parsed.byoAddOns ?? {})) {
      const key = newKey(savedKey);
      if (!validByoGearKeys.has(key) || !Array.isArray(addOns)) continue;
      const sanitized = addOns.filter((a) => Number.isInteger(a?.quantity) && a.quantity > 0);
      if (sanitized.length > 0) byoAddOns[key] = sanitized;
    }
    const savedSelection = parsed.checkoutSelection
      ? {
          ...parsed.checkoutSelection,
          byoGearKeys: Array.isArray(parsed.checkoutSelection.byoGearKeys) ? parsed.checkoutSelection.byoGearKeys.map(newKey) : [],
          byoAddOnKeys: Object.fromEntries(
            Object.entries(parsed.checkoutSelection.byoAddOnKeys ?? {}).map(([key, keys]) => [newKey(key), keys]),
          ),
        }
      : undefined;
    const entryDates: Record<string, EntryDates> = {};
    for (const kit of selectedKits) {
      const key = kitDatesKey(kit.id);
      const saved = parsed.entryDates?.[key];
      entryDates[key] =
        saved && typeof saved.startDate === 'string' && typeof saved.returnDate === 'string'
          ? { startDate: saved.startDate, returnDate: saved.returnDate }
          : legacyDates;
    }
    return {
      ...initialCartState,
      selectedKits,
      kitExtras: parsed.kitExtras ?? {},
      packageAddOns,
      selectedItems,
      itemExtras: parsed.itemExtras ?? {},
      byoGears,
      byoAddOns,
      entryDates,
      tripDetails: dropStaleTripDates({ ...initialTripDetails, ...parsed.tripDetails }),
      // Only the plain contact fields restore — documents/confirmed/the agreement checkboxes
      // stay at their initial (empty) values exactly as before, so a stale unconfirmed upload
      // reference can never sit in the restored cart. See PersistedCart's own doc comment. The
      // guest cart never holds contact details (checkout, where they're typed, needs an account).
      verificationDocs:
        storageKey === GUEST_CART_STORAGE_KEY ? initialVerificationDocs : { ...initialVerificationDocs, ...parsed.verificationContact },
      checkoutSelection: sanitizeCheckoutSelection(savedSelection, {
        selectedKits,
        selectedItems,
        packageAddOns,
        byoGears,
        byoAddOns,
      }),
    };
  } catch {
    // Unavailable (private mode, disabled storage) or corrupt — start clean rather than throw.
    return initialCartState;
  }
}

function persistCart(storageKey: string, cart: CartState): void {
  try {
    const payload: PersistedCart = {
      selectedKits: cart.selectedKits,
      kitExtras: cart.kitExtras,
      packageAddOns: cart.packageAddOns,
      selectedItems: cart.selectedItems,
      itemExtras: cart.itemExtras,
      byoGears: cart.byoGears,
      byoAddOns: cart.byoAddOns,
      entryDates: cart.entryDates,
      tripDetails: cart.tripDetails,
      // Contact details only ever go in an account's own cart, never the guest one.
      verificationContact:
        storageKey === GUEST_CART_STORAGE_KEY
          ? EMPTY_VERIFICATION_CONTACT
          : {
              fullName: cart.verificationDocs.fullName,
              phone: cart.verificationDocs.phone,
              email: cart.verificationDocs.email,
            },
      checkoutSelection: cart.checkoutSelection,
    };
    localStorage.setItem(storageKey, JSON.stringify(payload));
  } catch {
    // Storage unavailable or over quota — the cart still works for this session.
  }
}

function removeStoredCart(storageKey: string): void {
  try {
    localStorage.removeItem(storageKey);
  } catch {
    // Storage unavailable: nothing was saved there either.
  }
}

/** Whether a cart holds anything to book (dates and delivery choices alone don't count). */
export function hasCartEntries(cart: Pick<CartState, 'selectedKits' | 'selectedItems' | 'byoGears'>): boolean {
  return cart.selectedKits.length > 0 || cart.selectedItems.length > 0 || cart.byoGears.length > 0;
}

/**
 * What a customer's cart becomes when they sign in after filling a cart as a guest: everything
 * from both, so nothing they just picked (or saved earlier on their account) is lost. When the same
 * package, gear or Build Your Own line (same gear and dates) is in both, the guest's version wins,
 * with its add-ons, extras and checkbox, because it's the most recent choice. Trip details the
 * guest actually set (dates, delivery, destination) win too; contact details stay the account's.
 */
export function mergeGuestCart(own: CartState, guest: CartState): CartState {
  const guestKitIds = new Set(guest.selectedKits.map((kit) => kit.id));
  const guestItemIds = new Set(guest.selectedItems.map((item) => item.id));
  const guestLineKeys = new Set(guest.byoGears.map(byoLineKeyOf));
  const ownKits = own.selectedKits.filter((kit) => !guestKitIds.has(kit.id));
  const ownItems = own.selectedItems.filter((item) => !guestItemIds.has(item.id));
  const ownLines = own.byoGears.filter((gear) => !guestLineKeys.has(byoLineKeyOf(gear)));
  const ownKitIds = new Set(ownKits.map((kit) => kit.id));
  const ownItemIds = new Set(ownItems.map((item) => item.id));
  const ownLineKeys = new Set(ownLines.map(byoLineKeyOf));
  const pick = <T,>(record: Record<string, T>, keep: (key: string) => boolean) =>
    Object.fromEntries(Object.entries(record).filter(([key]) => keep(key)));
  const ownKitDateKeys = new Set([...ownKitIds].map(kitDatesKey));

  const guestTrip = Object.fromEntries(
    Object.entries(guest.tripDetails).filter(([field, value]) => value !== initialTripDetails[field as keyof TripDetails]),
  ) as Partial<TripDetails>;

  return {
    ...own,
    selectedKits: [...ownKits, ...guest.selectedKits],
    kitExtras: { ...pick(own.kitExtras, (id) => ownKitIds.has(id)), ...guest.kitExtras },
    packageAddOns: { ...pick(own.packageAddOns, (id) => ownKitIds.has(id)), ...guest.packageAddOns },
    selectedItems: [...ownItems, ...guest.selectedItems],
    itemExtras: { ...pick(own.itemExtras, (id) => ownItemIds.has(id)), ...guest.itemExtras },
    byoGears: [...ownLines, ...guest.byoGears],
    byoAddOns: { ...pick(own.byoAddOns, (key) => ownLineKeys.has(key)), ...guest.byoAddOns },
    entryDates: { ...pick(own.entryDates, (key) => ownKitDateKeys.has(key)), ...guest.entryDates },
    tripDetails: { ...own.tripDetails, ...guestTrip },
    checkoutSelection: {
      kitIds: [...own.checkoutSelection.kitIds.filter((id) => ownKitIds.has(id)), ...guest.checkoutSelection.kitIds],
      itemIds: [...own.checkoutSelection.itemIds.filter((id) => ownItemIds.has(id)), ...guest.checkoutSelection.itemIds],
      byoGearKeys: [
        ...own.checkoutSelection.byoGearKeys.filter((key) => ownLineKeys.has(key)),
        ...guest.checkoutSelection.byoGearKeys,
      ],
      packageAddOnKeys: {
        ...pick(own.checkoutSelection.packageAddOnKeys, (id) => ownKitIds.has(id)),
        ...guest.checkoutSelection.packageAddOnKeys,
      },
      byoAddOnKeys: {
        ...pick(own.checkoutSelection.byoAddOnKeys, (key) => ownLineKeys.has(key)),
        ...guest.checkoutSelection.byoAddOnKeys,
      },
    },
    removedItemNames: [],
  };
}

/**
 * Maps every id a cart entry can legitimately hold to its current catalog entry. Kits sold in
 * editions enter the cart under the *edition's* id (see PathACatalog), so the lookup is keyed the
 * same way — otherwise a restored Khaki kit would never match its catalog row.
 */
function buildBookableKitLookup(kits: PackageKit[]): Map<string, PackageKit> {
  const lookup = new Map<string, PackageKit>();

  for (const kit of kits) {
    if (kit.editions && kit.editions.length > 0) {
      // Each edition with its OWN package number, price and deposit (kitForEdition), never the first
      // edition's: checkout books the package number stored on the cart entry.
      for (const edition of kit.editions) {
        lookup.set(edition.id, kitForEdition(kit, edition));
      }
    } else {
      lookup.set(kit.id, kit);
    }
  }

  return lookup;
}

/** Drops selected add-on ids whose parent entry or add-on no longer exists in the catalog. */
function pruneExtras<T extends { id: string }>(
  extras: Record<string, string[]>,
  entries: T[],
  getAvailableIds: (entry: T) => { id: string }[],
): Record<string, string[]> {
  const allowed = new Map(entries.map((entry) => [entry.id, new Set(getAvailableIds(entry).map((e) => e.id))]));
  const pruned: Record<string, string[]> = {};
  let changed = false;

  for (const [entryId, selectedIds] of Object.entries(extras)) {
    const available = allowed.get(entryId);
    if (!available) {
      changed = true;
      continue;
    }
    const kept = selectedIds.filter((id) => available.has(id));
    if (kept.length !== selectedIds.length) changed = true;
    pruned[entryId] = kept;
  }

  return changed ? pruned : extras;
}

export type CartAction =
  | { type: 'ADD_KIT'; kit: PackageKit }
  | { type: 'REMOVE_KIT'; kitId: string }
  | { type: 'ADD_KIT_EXTRA'; kitId: string; extraId: string }
  | { type: 'REMOVE_KIT_EXTRA'; kitId: string; extraId: string }
  | { type: 'ADD_ITEM'; item: IndividualItem }
  | { type: 'REMOVE_ITEM'; itemId: string }
  | { type: 'ADD_ITEM_EXTRA'; itemId: string; extraId: string }
  | { type: 'REMOVE_ITEM_EXTRA'; itemId: string; extraId: string }
  | { type: 'UPDATE_TRIP_DETAILS'; details: Partial<TripDetails> }
  | { type: 'UPDATE_VERIFICATION_DOCS'; docs: Partial<VerificationDocs> }
  // gearKinds is null while the (independently-loading, no-mock-fallback) gear catalog hasn't
  // resolved yet — meaning "leave byoGears/byoAddOns untouched," the same reasoning `ready`
  // already applies to kits/items: pruning against an empty catalog before the real one loads
  // would wrongly discard every restored Build Your Own selection.
  | { type: 'REVALIDATE_AGAINST_CATALOG'; kits: PackageKit[]; items: IndividualItem[]; gearKinds: BookableGearKind[] | null }
  | { type: 'DISMISS_REMOVED_NOTICE' }
  | { type: 'SET_BYO_GEAR_QUANTITY'; gear: BookableGearKind; quantity: number }
  | { type: 'SET_BYO_ADDON_QUANTITY'; gearKey: string; addOn: BookableAddOn; quantity: number }
  // Extra rentable inventory added on top of a selected PACKAGE — ordinary gear kinds from the
  // same live BYO catalog, submitted as bookingGears[] alongside packageCode. Never converts the
  // package into a Build Your Own selection; see CartState.packageAddOns' own comment.
  | { type: 'SET_PACKAGE_ADDON_QUANTITY'; kitId: string; gear: BookableGearKind; quantity: number }
  // The kits picked for one package already in the cart (kitNumbers; see PackageKit.selectedKitCodes).
  | { type: 'SET_PACKAGE_KIT_CODES'; kitId: string; codes: string[] }
  | { type: 'TOGGLE_KIT_SELECTED'; kitId: string }
  | { type: 'TOGGLE_ITEM_SELECTED'; itemId: string }
  | { type: 'TOGGLE_BYO_GEAR_SELECTED'; gearKey: string }
  // Independent checkout-selection toggle for one package add-on, scoped to its parent kit id —
  // excludes just this add-on from the next checkout without touching the kit or its other
  // add-ons, and without removing it from the cart (see CheckoutSelection.packageAddOnKeys).
  | { type: 'TOGGLE_PACKAGE_ADDON_SELECTED'; kitId: string; addOnKey: string }
  // Mirrors TOGGLE_PACKAGE_ADDON_SELECTED for a BYO add-on, scoped to its parent gear's byoGearKey.
  | { type: 'TOGGLE_BYO_ADDON_SELECTED'; gearKey: string; addOnKey: string }
  | { type: 'SET_ALL_CHECKOUT_SELECTED'; selected: boolean }
  | { type: 'CLEAR_CART' }
  // Wholesale-replaces the cart with whatever is stored under a different account's (or the
  // guest) storage key — dispatched only when the authenticated user actually changes (see
  // RentalProvider), never on every render. Deliberately a full replacement, not a merge: an
  // account switch must never let one account's in-progress cart bleed into another's.
  | { type: 'LOAD_CART'; cart: CartState }
  // Everything an AI camp guide cart link adds, in one step (see applyCartLinkPlan).
  | { type: 'APPLY_CART_LINK'; plan: CartLinkPlan };

/** Adds an id to a checkout-selection list if it isn't already there — used wherever an entry is
 * newly added to the cart, so it starts selected for checkout like every other entry. */
function withSelected(ids: string[], id: string): string[] {
  return ids.includes(id) ? ids : [...ids, id];
}

/** Drops an id from a checkout-selection list — used wherever an entry is removed from the cart,
 * so a stale reference never lingers in the selection. */
function withoutSelected(ids: string[], id: string): string[] {
  return ids.filter((existing) => existing !== id);
}

/**
 * Adds what an AI camp guide cart link names (already validated and looked up in the live catalog, see
 * resolveCartLink) exactly as if the camper had added it by hand: the link's dates become the dates being browsed,
 * then the package and its extra gear, or the Build Your Own gear, go in through the same cart steps the catalog pages
 * use. Whatever was already in the cart stays there but is unticked, so checkout starts with what the link prepared.
 */
export function applyCartLinkPlan(state: CartState, plan: CartLinkPlan): CartState {
  let next = cartReducer(state, { type: 'SET_ALL_CHECKOUT_SELECTED', selected: false });
  next = cartReducer(next, { type: 'UPDATE_TRIP_DETAILS', details: { startDate: plan.startDate, returnDate: plan.returnDate } });
  if (plan.kit) {
    // Taken out first so it comes back for the link's dates, not whatever dates it was added for before.
    next = cartReducer(next, { type: 'REMOVE_KIT', kitId: plan.kit.id });
    next = cartReducer(next, { type: 'ADD_KIT', kit: plan.kit });
    for (const { gear, quantity } of plan.gears) {
      next = cartReducer(next, { type: 'SET_PACKAGE_ADDON_QUANTITY', kitId: plan.kit.id, gear, quantity });
    }
  } else {
    for (const { gear, quantity } of plan.gears) {
      next = cartReducer(next, { type: 'SET_BYO_GEAR_QUANTITY', gear, quantity });
    }
  }
  return next;
}

/** The cart's reducer (exported for tests; the app goes through RentalProvider). */
export function cartReducer(state: CartState, action: CartAction): CartState {
  switch (action.type) {
    // Path A: kits are added/removed as single, indivisible units — no duplicates.
    case 'ADD_KIT': {
      if (state.selectedKits.some((kit) => kit.id === action.kit.id)) {
        return state;
      }
      // Kits picked on the card before booking come along, limited to what this package really offers.
      const kitCodes = sanitizeKitCodes(action.kit.selectedKitCodes ?? [], action.kit.upgradeKits);
      const { selectedKitCodes: _ignored, ...kitWithoutCodes } = action.kit;
      const added: PackageKit = kitCodes.length > 0 ? { ...kitWithoutCodes, selectedKitCodes: kitCodes } : kitWithoutCodes;
      return {
        ...state,
        selectedKits: [...state.selectedKits, added],
        // Booked for the dates being browsed right now; later date-picker changes don't move it.
        entryDates: {
          ...state.entryDates,
          [kitDatesKey(action.kit.id)]: { startDate: state.tripDetails.startDate, returnDate: state.tripDetails.returnDate },
        },
        checkoutSelection: {
          ...state.checkoutSelection,
          kitIds: withSelected(state.checkoutSelection.kitIds, action.kit.id),
        },
      };
    }
    case 'REMOVE_KIT': {
      const kitExtras = Object.fromEntries(
        Object.entries(state.kitExtras).filter(([kitId]) => kitId !== action.kitId),
      );
      // Extra inventory belongs to the package it was added to — removing the package removes it
      // too, while every unrelated BYO selection (a different cart concept entirely) is untouched.
      const packageAddOns = Object.fromEntries(
        Object.entries(state.packageAddOns).filter(([kitId]) => kitId !== action.kitId),
      );
      const packageAddOnKeys = Object.fromEntries(
        Object.entries(state.checkoutSelection.packageAddOnKeys).filter(([kitId]) => kitId !== action.kitId),
      );
      const entryDates = { ...state.entryDates };
      delete entryDates[kitDatesKey(action.kitId)];
      return {
        ...state,
        selectedKits: state.selectedKits.filter((kit) => kit.id !== action.kitId),
        kitExtras,
        packageAddOns,
        entryDates,
        checkoutSelection: {
          ...state.checkoutSelection,
          kitIds: withoutSelected(state.checkoutSelection.kitIds, action.kitId),
          packageAddOnKeys,
        },
      };
    }
    case 'TOGGLE_KIT_SELECTED': {
      const { kitIds } = state.checkoutSelection;
      return {
        ...state,
        checkoutSelection: {
          ...state.checkoutSelection,
          kitIds: kitIds.includes(action.kitId) ? withoutSelected(kitIds, action.kitId) : withSelected(kitIds, action.kitId),
        },
      };
    }

    // Duration-gated add-ons for a selected Path A kit.
    case 'ADD_KIT_EXTRA': {
      const existing = state.kitExtras[action.kitId] ?? [];
      if (existing.includes(action.extraId)) return state;
      return {
        ...state,
        kitExtras: { ...state.kitExtras, [action.kitId]: [...existing, action.extraId] },
      };
    }
    case 'REMOVE_KIT_EXTRA': {
      const existing = state.kitExtras[action.kitId] ?? [];
      return {
        ...state,
        kitExtras: {
          ...state.kitExtras,
          [action.kitId]: existing.filter((id) => id !== action.extraId),
        },
      };
    }

    // Path B: individual items are added/removed independently of any kit.
    case 'ADD_ITEM': {
      if (state.selectedItems.some((item) => item.id === action.item.id)) {
        return state;
      }
      return {
        ...state,
        selectedItems: [...state.selectedItems, action.item],
        checkoutSelection: {
          ...state.checkoutSelection,
          itemIds: withSelected(state.checkoutSelection.itemIds, action.item.id),
        },
      };
    }
    case 'REMOVE_ITEM': {
      const itemExtras = Object.fromEntries(
        Object.entries(state.itemExtras).filter(([itemId]) => itemId !== action.itemId),
      );
      return {
        ...state,
        selectedItems: state.selectedItems.filter((item) => item.id !== action.itemId),
        itemExtras,
        checkoutSelection: {
          ...state.checkoutSelection,
          itemIds: withoutSelected(state.checkoutSelection.itemIds, action.itemId),
        },
      };
    }
    case 'TOGGLE_ITEM_SELECTED': {
      const { itemIds } = state.checkoutSelection;
      return {
        ...state,
        checkoutSelection: {
          ...state.checkoutSelection,
          itemIds: itemIds.includes(action.itemId) ? withoutSelected(itemIds, action.itemId) : withSelected(itemIds, action.itemId),
        },
      };
    }

    // Duration-gated paid add-ons for a selected Path B item (e.g. Extra Canopy Poles).
    case 'ADD_ITEM_EXTRA': {
      const existing = state.itemExtras[action.itemId] ?? [];
      if (existing.includes(action.extraId)) return state;
      return {
        ...state,
        itemExtras: { ...state.itemExtras, [action.itemId]: [...existing, action.extraId] },
      };
    }
    case 'REMOVE_ITEM_EXTRA': {
      const existing = state.itemExtras[action.itemId] ?? [];
      return {
        ...state,
        itemExtras: {
          ...state.itemExtras,
          [action.itemId]: existing.filter((id) => id !== action.extraId),
        },
      };
    }

    // Build Your Own: quantity 0 removes the gear (and any add-ons selected for it); a positive
    // quantity upserts the full kind snapshot, mirroring how ADD_KIT stores the whole PackageKit.
    case 'SET_BYO_GEAR_QUANTITY': {
      // Which LINE: a line already in the cart (e.g. from the cart page) carries its own dates; gear
      // straight from the catalog is for the dates being browsed. Same gear, different dates = a
      // separate line (see byoLineKey).
      const dates = byoDatesForChange(action.gear, state.tripDetails);
      const key = byoLineKey(action.gear, dates);
      const withoutGear = state.byoGears.filter((g) => byoLineKeyOf(g) !== key);

      if (action.quantity <= 0) {
        const byoAddOns = { ...state.byoAddOns };
        delete byoAddOns[key];
        const byoAddOnKeys = { ...state.checkoutSelection.byoAddOnKeys };
        delete byoAddOnKeys[key];
        return {
          ...state,
          byoGears: withoutGear,
          byoAddOns,
          checkoutSelection: {
            ...state.checkoutSelection,
            byoGearKeys: withoutSelected(state.checkoutSelection.byoGearKeys, key),
            byoAddOnKeys,
          },
        };
      }

      return {
        ...state,
        byoGears: [...withoutGear, { ...action.gear, quantity: action.quantity, startDate: dates.startDate, returnDate: dates.returnDate }],
        checkoutSelection: {
          ...state.checkoutSelection,
          byoGearKeys: withSelected(state.checkoutSelection.byoGearKeys, key),
        },
      };
    }
    case 'TOGGLE_BYO_GEAR_SELECTED': {
      const { byoGearKeys } = state.checkoutSelection;
      return {
        ...state,
        checkoutSelection: {
          ...state.checkoutSelection,
          byoGearKeys: byoGearKeys.includes(action.gearKey)
            ? withoutSelected(byoGearKeys, action.gearKey)
            : withSelected(byoGearKeys, action.gearKey),
        },
      };
    }

    // Add-ons only make sense attached to a gear the customer has actually selected; the UI never
    // offers this control otherwise, but the reducer stays defensive rather than trusting that.
    case 'SET_BYO_ADDON_QUANTITY': {
      if (!state.byoGears.some((g) => byoLineKeyOf(g) === action.gearKey)) return state;

      const addOnKey = byoGearKey(action.addOn);
      const existing = state.byoAddOns[action.gearKey] ?? [];
      const hadAddOn = existing.some((a) => byoGearKey(a) === addOnKey);
      const withoutAddOn = existing.filter((a) => byoGearKey(a) !== addOnKey);
      const nextForGear =
        action.quantity <= 0 ? withoutAddOn : [...withoutAddOn, { ...action.addOn, quantity: action.quantity }];

      // Mirrors ADD_KIT/ADD_ITEM/SET_BYO_GEAR_QUANTITY: a newly added add-on starts selected for
      // checkout; going to quantity 0 (removal) drops its selection reference the same way
      // SET_BYO_GEAR_QUANTITY(0) does above; an ordinary quantity change on an already-present
      // add-on leaves its existing checked/unchecked state untouched.
      const existingKeys = state.checkoutSelection.byoAddOnKeys[action.gearKey] ?? [];
      const nextKeys =
        action.quantity <= 0
          ? withoutSelected(existingKeys, addOnKey)
          : hadAddOn
            ? existingKeys
            : withSelected(existingKeys, addOnKey);
      const byoAddOnKeys = { ...state.checkoutSelection.byoAddOnKeys };
      if (nextKeys.length > 0) byoAddOnKeys[action.gearKey] = nextKeys;
      else delete byoAddOnKeys[action.gearKey];

      return {
        ...state,
        byoAddOns: { ...state.byoAddOns, [action.gearKey]: nextForGear },
        checkoutSelection: { ...state.checkoutSelection, byoAddOnKeys },
      };
    }
    case 'TOGGLE_BYO_ADDON_SELECTED': {
      const existingKeys = state.checkoutSelection.byoAddOnKeys[action.gearKey] ?? [];
      const nextKeys = existingKeys.includes(action.addOnKey)
        ? withoutSelected(existingKeys, action.addOnKey)
        : withSelected(existingKeys, action.addOnKey);
      return {
        ...state,
        checkoutSelection: {
          ...state.checkoutSelection,
          byoAddOnKeys: { ...state.checkoutSelection.byoAddOnKeys, [action.gearKey]: nextKeys },
        },
      };
    }

    // Mirrors SET_BYO_GEAR_QUANTITY's upsert, but scoped to one selected package's extra
    // inventory: quantity 0 removes the line, a positive quantity stores the full catalog
    // snapshot (price/availability included) exactly as byoGears does. Guarded on the kit
    // actually being selected so a stale control can never attach inventory to nothing.
    case 'SET_PACKAGE_KIT_CODES': {
      const index = state.selectedKits.findIndex((kit) => kit.id === action.kitId);
      if (index === -1) return state;
      const kit = state.selectedKits[index];
      const codes = sanitizeKitCodes(action.codes, kit.upgradeKits);
      const { selectedKitCodes: _previous, ...rest } = kit;
      const next: PackageKit = codes.length > 0 ? { ...rest, selectedKitCodes: codes } : rest;
      const selectedKits = [...state.selectedKits];
      selectedKits[index] = next;
      return { ...state, selectedKits };
    }
    case 'SET_PACKAGE_ADDON_QUANTITY': {
      if (!state.selectedKits.some((kit) => kit.id === action.kitId)) return state;

      const key = byoGearKey(action.gear);
      const existing = state.packageAddOns[action.kitId] ?? [];
      const hadGear = existing.some((gear) => byoGearKey(gear) === key);
      const withoutGear = existing.filter((gear) => byoGearKey(gear) !== key);
      const nextForKit =
        action.quantity <= 0 ? withoutGear : [...withoutGear, { ...action.gear, quantity: action.quantity }];

      // Same selection bookkeeping as SET_BYO_ADDON_QUANTITY above — newly added starts selected,
      // quantity 0 (removal) drops the selection reference, an ordinary quantity change on an
      // already-present add-on leaves its checked/unchecked state as the customer set it.
      const existingKeys = state.checkoutSelection.packageAddOnKeys[action.kitId] ?? [];
      const nextKeys =
        action.quantity <= 0
          ? withoutSelected(existingKeys, key)
          : hadGear
            ? existingKeys
            : withSelected(existingKeys, key);
      const packageAddOnKeys = { ...state.checkoutSelection.packageAddOnKeys };
      if (nextKeys.length > 0) packageAddOnKeys[action.kitId] = nextKeys;
      else delete packageAddOnKeys[action.kitId];

      return {
        ...state,
        packageAddOns: { ...state.packageAddOns, [action.kitId]: nextForKit },
        checkoutSelection: { ...state.checkoutSelection, packageAddOnKeys },
      };
    }
    case 'TOGGLE_PACKAGE_ADDON_SELECTED': {
      const existingKeys = state.checkoutSelection.packageAddOnKeys[action.kitId] ?? [];
      const nextKeys = existingKeys.includes(action.addOnKey)
        ? withoutSelected(existingKeys, action.addOnKey)
        : withSelected(existingKeys, action.addOnKey);
      return {
        ...state,
        checkoutSelection: {
          ...state.checkoutSelection,
          packageAddOnKeys: { ...state.checkoutSelection.packageAddOnKeys, [action.kitId]: nextKeys },
        },
      };
    }

    case 'APPLY_CART_LINK':
      return applyCartLinkPlan(state, action.plan);
    case 'UPDATE_TRIP_DETAILS': {
      // Only the dates being browsed (and trip details). Entries already in the cart keep their own.
      return { ...state, tripDetails: { ...state.tripDetails, ...action.details } };
    }
    case 'UPDATE_VERIFICATION_DOCS': {
      return { ...state, verificationDocs: { ...state.verificationDocs, ...action.docs } };
    }

    /**
     * Reconciles a restored cart against the live catalog. Entries whose id no longer exists are
     * dropped, and surviving entries are *replaced* by the catalog's own object so that persisted
     * prices, deposits and stock flags can never outlive the catalog they came from. Prices in
     * storage are a stale snapshot, never authority — the RMS remains authoritative at booking.
     */
    case 'REVALIDATE_AGAINST_CATALOG': {
      const kitLookup = buildBookableKitLookup(action.kits);
      const itemLookup = new Map(action.items.map((item) => [item.id, item]));
      const gearLookup = action.gearKinds
        ? new Map(expandGearKinds(action.gearKinds).map((gear) => [byoGearKey(gear), gear]))
        : null;

      const selectedKits = state.selectedKits
        .map((kit) => {
          const live = kitLookup.get(kit.id);
          if (!live || !kit.selectedKitCodes?.length) return live;
          // The picked kits stay picked while the package still offers them (live prices and stock come with it).
          const codes = sanitizeKitCodes(kit.selectedKitCodes, live.upgradeKits ?? kit.upgradeKits);
          return codes.length > 0 ? { ...live, upgradeKits: live.upgradeKits ?? kit.upgradeKits, selectedKitCodes: codes } : live;
        })
        .filter((kit): kit is PackageKit => kit !== undefined);
      const selectedItems = state.selectedItems
        .map((item) => itemLookup.get(item.id))
        .filter((item): item is IndividualItem => item !== undefined);

      const kitExtras = pruneExtras(state.kitExtras, selectedKits, (kit) => kit.extras ?? []);
      const itemExtras = pruneExtras(state.itemExtras, selectedItems, (item) => item.paidAddOns ?? []);

      // Re-snapshots each selected gear from the live catalog (fresh price/availability), drops
      // anything no longer sold, and clamps quantity down to the current availableCount — never
      // up, so a customer's own deliberate lower selection is never silently increased. Skipped
      // entirely (byoGears/byoAddOns pass through unchanged) while gearLookup is null, i.e. the
      // gear catalog hasn't resolved yet.
      const byoGears = gearLookup
        ? state.byoGears
            .map((selection) => reconcileGearLine(selection, gearLookup.get(byoGearKey(selection))))
            .filter((gear): gear is BookableGearSelection => gear !== undefined)
        : state.byoGears;

      let byoAddOns = state.byoAddOns;
      if (gearLookup) {
        byoAddOns = {};
        for (const gear of byoGears) {
          const key = byoLineKeyOf(gear);
          const selectedAddOns = state.byoAddOns[key] ?? [];
          const addOnLookup = new Map(gear.compatibleAddOns.map((addOn) => [byoGearKey(addOn), addOn]));
          const nextAddOns = selectedAddOns
            .map((selection) => {
              const fresh = addOnLookup.get(byoGearKey(selection));
              if (!fresh) return undefined;
              const quantity = Math.min(selection.quantity, fresh.availableCount, fresh.maxQuantity);
              if (quantity <= 0) return undefined;
              return { ...fresh, quantity };
            })
            .filter((addOn): addOn is BookableAddOnSelection => addOn !== undefined);
          if (nextAddOns.length > 0) byoAddOns[key] = nextAddOns;
        }
        // Add-on entries for gear dropped above are implicitly dropped too — this loop only ever
        // rebuilds byoAddOns from the surviving byoGears.
      }

      // Drops any selection reference to an entry this revalidation just dropped — same "never
      // outlive the cart entry it points at" rule REMOVE_KIT/REMOVE_ITEM/SET_BYO_GEAR_QUANTITY(0)
      // already enforce, just applied here for entries the *catalog* removed instead of the
      // customer.
      const kitIdSet = new Set(selectedKits.map((kit) => kit.id));
      const itemIdSet = new Set(selectedItems.map((item) => item.id));
      const byoGearKeySet = new Set(byoGears.map(byoLineKeyOf));

      // Package extra-inventory gets the same treatment byoGears above already receives: dropped
      // when its parent package is gone, and — once the gear catalog has actually loaded — each
      // line re-snapshotted from the live catalog with its quantity clamped down (never up) to the
      // current availableCount. Skipped entirely while gearLookup is null so a slow/failed gear
      // catalog can't wipe a restored selection. Preserves the original reference when nothing
      // changed, so the `unchanged` check below doesn't see a false change every revalidation.
      let packageAddOns = state.packageAddOns;
      const packageAddOnEntries = Object.entries(state.packageAddOns);
      if (gearLookup || packageAddOnEntries.some(([kitId]) => !kitIdSet.has(kitId))) {
        const nextPackageAddOns: Record<string, BookableGearSelection[]> = {};
        for (const [kitId, gears] of packageAddOnEntries) {
          if (!kitIdSet.has(kitId)) continue;
          const nextGears = gearLookup
            ? gears
                .map((selection) => reconcileGearLine(selection, gearLookup.get(byoGearKey(selection))))
                .filter((gear): gear is BookableGearSelection => gear !== undefined)
            : gears;
          if (nextGears.length > 0) nextPackageAddOns[kitId] = nextGears;
        }
        if (JSON.stringify(nextPackageAddOns) !== JSON.stringify(state.packageAddOns)) {
          packageAddOns = nextPackageAddOns;
        }
      }

      // Same "never outlive the entry it points at" pruning as kitIds/itemIds/byoGearKeys just
      // above, one level down: an add-on selection reference is dropped once either its parent (no
      // longer in kitIdSet/byoGearKeySet) or the add-on itself (re-snapshotted out of packageAddOns/
      // byoAddOns above) is gone.
      const packageAddOnKeys: Record<string, string[]> = {};
      for (const [kitId, keys] of Object.entries(state.checkoutSelection.packageAddOnKeys)) {
        if (!kitIdSet.has(kitId)) continue;
        const validKeys = new Set((packageAddOns[kitId] ?? []).map((gear) => byoGearKey(gear)));
        const kept = keys.filter((key) => validKeys.has(key));
        if (kept.length > 0) packageAddOnKeys[kitId] = kept;
      }
      const byoAddOnKeys: Record<string, string[]> = {};
      for (const [gearKey, keys] of Object.entries(state.checkoutSelection.byoAddOnKeys)) {
        if (!byoGearKeySet.has(gearKey)) continue;
        const validKeys = new Set((byoAddOns[gearKey] ?? []).map((addOn) => byoGearKey(addOn)));
        const kept = keys.filter((key) => validKeys.has(key));
        if (kept.length > 0) byoAddOnKeys[gearKey] = kept;
      }

      const checkoutSelection: CheckoutSelection = {
        kitIds: state.checkoutSelection.kitIds.filter((id) => kitIdSet.has(id)),
        itemIds: state.checkoutSelection.itemIds.filter((id) => itemIdSet.has(id)),
        byoGearKeys: state.checkoutSelection.byoGearKeys.filter((key) => byoGearKeySet.has(key)),
        packageAddOnKeys,
        byoAddOnKeys,
      };

      const unchanged =
        selectedKits.length === state.selectedKits.length &&
        selectedItems.length === state.selectedItems.length &&
        selectedKits.every((kit, index) => kit === state.selectedKits[index]) &&
        selectedItems.every((item, index) => item === state.selectedItems[index]) &&
        kitExtras === state.kitExtras &&
        itemExtras === state.itemExtras &&
        byoGears.length === state.byoGears.length &&
        byoGears.every((gear, index) => gear.quantity === state.byoGears[index]?.quantity && byoLineKeyOf(gear) === byoLineKeyOf(state.byoGears[index])) &&
        JSON.stringify(byoAddOns) === JSON.stringify(state.byoAddOns) &&
        packageAddOns === state.packageAddOns &&
        JSON.stringify(checkoutSelection) === JSON.stringify(state.checkoutSelection);

      if (unchanged) return state;

      // Names of entries this pass actually dropped (never entries the customer removed
      // themselves — those go through REMOVE_KIT/REMOVE_ITEM/SET_BYO_GEAR_QUANTITY(0), which don't
      // touch this list) — surfaced once as a dismissible notice on the Cart page so a package or
      // gear going out of stock/deactivated between visits is never a silent disappearance.
      const droppedKitNames = state.selectedKits
        .filter((kit) => !kitIdSet.has(kit.id))
        .map((kit) => kit.name);
      const droppedItemNames = state.selectedItems
        .filter((item) => !itemIdSet.has(item.id))
        .map((item) => item.name);
      const droppedGearNames = gearLookup
        ? state.byoGears.filter((gear) => !byoGearKeySet.has(byoLineKeyOf(gear))).map((gear) => gear.name)
        : [];
      const removedItemNames = [...droppedKitNames, ...droppedItemNames, ...droppedGearNames];

      const keptEntryKeys = new Set(selectedKits.map((kit) => kitDatesKey(kit.id)));
      const entryDates = Object.fromEntries(Object.entries(state.entryDates ?? {}).filter(([key]) => keptEntryKeys.has(key)));

      return {
        ...state,
        selectedKits,
        selectedItems,
        kitExtras,
        packageAddOns,
        itemExtras,
        byoGears,
        byoAddOns,
        entryDates,
        checkoutSelection,
        removedItemNames: removedItemNames.length > 0 ? removedItemNames : state.removedItemNames,
      };
    }

    case 'DISMISS_REMOVED_NOTICE': {
      if (state.removedItemNames.length === 0) return state;
      return { ...state, removedItemNames: [] };
    }

    // Bulk check/uncheck for the Cart page's "Select All" control — selected:true checks every
    // entry currently in the cart, selected:false clears the whole checkout selection, same as
    // toggling each item individually would but in one dispatch.
    case 'SET_ALL_CHECKOUT_SELECTED': {
      if (!action.selected) {
        return {
          ...state,
          checkoutSelection: { kitIds: [], itemIds: [], byoGearKeys: [], packageAddOnKeys: {}, byoAddOnKeys: {} },
        };
      }
      const packageAddOnKeys: Record<string, string[]> = {};
      for (const [kitId, gears] of Object.entries(state.packageAddOns)) {
        packageAddOnKeys[kitId] = gears.map((gear) => byoGearKey(gear));
      }
      const byoAddOnKeys: Record<string, string[]> = {};
      for (const [gearKey, addOns] of Object.entries(state.byoAddOns)) {
        byoAddOnKeys[gearKey] = addOns.map((addOn) => byoGearKey(addOn));
      }
      return {
        ...state,
        checkoutSelection: {
          kitIds: state.selectedKits.map((kit) => kit.id),
          itemIds: state.selectedItems.map((item) => item.id),
          byoGearKeys: state.byoGears.map(byoLineKeyOf),
          packageAddOnKeys,
          byoAddOnKeys,
        },
      };
    }

    case 'CLEAR_CART': {
      return initialCartState;
    }

    case 'LOAD_CART': {
      return action.cart;
    }

    default:
      return state;
  }
}

/**
 * Narrows a cart down to only the entries currently checked for checkout — everything downstream
 * of the cart that cares about "what's actually being booked right now" (the totals shown on the
 * Cart page footer, and everything PaymentBreakdown reads/submits) should read from this, never
 * from the raw cart directly, or an unchecked package/BYO item the customer meant to save for
 * later would still get counted or submitted. `tripDetails`/`verificationDocs` pass through
 * unchanged — those aren't per-entry.
 */
export function filterCartToSelection(cart: CartState): CartState {
  const { kitIds, itemIds, byoGearKeys, packageAddOnKeys, byoAddOnKeys } = cart.checkoutSelection;
  const kitIdSet = new Set(kitIds);
  const itemIdSet = new Set(itemIds);
  const byoGearKeySet = new Set(byoGearKeys);

  const selectedKits = cart.selectedKits.filter((kit) => kitIdSet.has(kit.id));
  const selectedItems = cart.selectedItems.filter((item) => itemIdSet.has(item.id));
  const byoGears = cart.byoGears.filter((gear) => byoGearKeySet.has(byoLineKeyOf(gear)));

  const kitExtras = pruneExtras(cart.kitExtras, selectedKits, (kit) => kit.extras ?? []);
  const itemExtras = pruneExtras(cart.itemExtras, selectedItems, (item) => item.paidAddOns ?? []);

  // Two-level narrowing, mirroring kitIds/byoGearKeys above one level down: an add-on is included
  // only when its PARENT is checked (an unchecked package/BYO gear can never submit or be billed
  // for gear attached to it) AND the add-on itself is checked — a customer can exclude just one
  // add-on from this checkout while leaving its parent, and every other add-on under it, untouched.
  const byoAddOns: Record<string, BookableAddOnSelection[]> = {};
  for (const [gearKey, addOns] of Object.entries(cart.byoAddOns)) {
    if (!byoGearKeySet.has(gearKey)) continue;
    const selectedKeys = new Set(byoAddOnKeys[gearKey] ?? []);
    const kept = addOns.filter((addOn) => selectedKeys.has(byoGearKey(addOn)));
    if (kept.length > 0) byoAddOns[gearKey] = kept;
  }
  const packageAddOns: Record<string, BookableGearSelection[]> = {};
  for (const [kitId, gears] of Object.entries(cart.packageAddOns)) {
    if (!kitIdSet.has(kitId)) continue;
    const selectedKeys = new Set(packageAddOnKeys[kitId] ?? []);
    const kept = gears.filter((gear) => selectedKeys.has(byoGearKey(gear)));
    if (kept.length > 0) packageAddOns[kitId] = kept;
  }

  return { ...cart, selectedKits, selectedItems, kitExtras, packageAddOns, itemExtras, byoGears, byoAddOns };
}

/** Whole rental days between startDate and returnDate; 0 if either date is missing/invalid. */
export function calculateRentalDurationDays(tripDetails: Pick<TripDetails, 'startDate' | 'returnDate'>): number {
  const { startDate, returnDate } = tripDetails;
  if (!startDate || !returnDate) return 0;

  const start = new Date(startDate);
  const end = new Date(returnDate);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) {
    return 0;
  }

  return Math.max(1, Math.round((end.getTime() - start.getTime()) / MS_PER_DAY));
}

/** Package and legacy-item deposits added up: the deposit before the tier rule (see
 *  calculateSecurityDeposit, which is what the cart and checkout show). */
export function calculateDueToday(cart: CartState): number {
  const kitDeposits = cart.selectedKits.reduce((sum, kit) => sum + kit.depositAmount, 0);
  const itemDeposits = cart.selectedItems.reduce((sum, item) => sum + item.depositAmount, 0);
  return kitDeposits + itemDeposits;
}

export interface SecurityDepositEstimate {
  /** Pesos, or null when it depends on the deposit tiers and they are not loaded (never a made-up amount). */
  amount: number | null;
  /** PACKAGE: the package's own deposit. TIER: the tier for the rental total. null: nothing to price. */
  reason: DepositReason | null;
  /** The package's own deposit (pesos) when a package is selected, so the tier can be explained
   *  against it ("instead of the package's own deposit"); null for Build Your Own. */
  packageAmount: number | null;
}

/**
 * The refundable security deposit for `cart` (already narrowed to what's checked), using the shared
 * rule in utils/securityDeposit.ts: Build Your Own pays the tier for its rental total; a package
 * pays its own deposit, or the tier when its extra gear pushes the total into a higher one.
 * `rentalBeforePromo` is the rental fee in pesos before any promo (calculateDueBeforeStartByEntryDates).
 */
export function calculateSecurityDeposit(
  cart: CartState,
  rentalBeforePromo: number,
  tiers: readonly DepositTier[] | null,
): SecurityDepositEstimate {
  const rentalBeforePromoCentavos = Math.round(rentalBeforePromo * 100);
  if (cart.selectedKits.length > 0) {
    const packageAmount = cart.selectedKits.reduce((sum, kit) => sum + kit.depositAmount, 0);
    // Extra gear, add-ons or an Aesthetic kit count as extras; a Plus kit alone does not (it is the package, upgraded).
    const hasExtras = cart.selectedKits.some((kit) => (cart.packageAddOns[kit.id] ?? []).length > 0 || hasAestheticKit(kit));
    const deposit = requiredDeposit({ packageDepositCentavos: Math.round(packageAmount * 100), hasExtras, rentalBeforePromoCentavos }, tiers);
    return { amount: deposit ? deposit.depositCentavos / 100 : null, reason: deposit?.reason ?? 'TIER', packageAmount };
  }
  if (cart.byoGears.length > 0) {
    const deposit = requiredDeposit({ packageDepositCentavos: null, hasExtras: false, rentalBeforePromoCentavos }, tiers);
    return { amount: deposit ? deposit.depositCentavos / 100 : null, reason: 'TIER', packageAmount: null };
  }
  // Legacy individual items (blocked at checkout) keep their own per-item deposits.
  return { amount: calculateDueToday(cart), reason: null, packageAmount: null };
}

/** Total one-time fee for every selected Path A kit add-on across all selected kits. */
export function calculateKitExtrasFee(cart: CartState): number {
  return cart.selectedKits.reduce((sum, kit) => {
    const selectedIds = cart.kitExtras[kit.id] ?? [];
    const kitExtrasTotal = (kit.extras ?? [])
      .filter((extra) => selectedIds.includes(extra.id))
      .reduce((extraSum, extra) => extraSum + extra.price, 0);
    return sum + kitExtrasTotal;
  }, 0);
}

/** Total one-time fee for every selected Path B item paid add-on across all selected items. */
export function calculateItemExtrasFee(cart: CartState): number {
  return cart.selectedItems.reduce((sum, item) => {
    const selectedIds = cart.itemExtras[item.id] ?? [];
    const itemExtrasTotal = (item.paidAddOns ?? [])
      .filter((addOn) => selectedIds.includes(addOn.id))
      .reduce((addOnSum, addOn) => addOnSum + addOn.price, 0);
    return sum + itemExtrasTotal;
  }, 0);
}

/**
 * Resolves the trip's duration to a kit's price. 48h and 72h remain fixed tier prices, exactly as
 * before; a duration beyond 72h now correctly uses the RMS's own configured per-extra-day rate
 * (`kit.extraPerDayPrice`, defaulting to 0) via the same `pickGearTierPrice` formula Build Your Own
 * gear already uses — see that function's own doc comment. Previously any non-2-day, non-3-day
 * duration silently fell back to the 48h price (a documented bug, not a business rule — see
 * RentalContext.test.ts); this only changes that one previously-undefined case, never the 48h- or
 * 72h-exactly behavior itself.
 */
export function getKitPrice(kit: PackageKit, tripDetails: TripDetails): number {
  return pickGearTierPrice(calculateRentalDurationHours(tripDetails), kit.pricing, kit.extraPerDayPrice ?? 0);
}

/**
 * Real gear (RentableGear) is only bookable at the 48h or 72h tier, same as kits — resolves the
 * trip's duration to a tier and returns that item's price; defensively falls back to the 48h tier
 * for any other duration (mirrors getKitPrice).
 */
export function getItemPrice(item: IndividualItem, tripDetails: TripDetails): number {
  const durationDays = calculateRentalDurationDays(tripDetails);
  return durationDays === 3 ? item.pricing['72h'] : item.pricing['48h'];
}

/** Whole rental hours between startDate and returnDate — the same unit the RMS's own pricing
 * formula (pickTierPrice) uses. Display-only approximation from calendar dates alone (no time of
 * day is chosen at the Build Your Own browsing stage yet); the RMS always recomputes the
 * authoritative amount from the real pickupAt/returnAt timestamps at submission. */
export function calculateRentalDurationHours(tripDetails: TripDetails): number {
  return calculateRentalDurationDays(tripDetails) * 24;
}

/**
 * Mirrors the RMS's own pickTierPrice formula exactly (src/server/bookings/service.ts in the
 * RMS): 48h tier up to 48 hours, 72h tier up to 72 hours, then the 72h tier plus one
 * extraPerDayPrice for each additional full-or-partial day beyond 72h. Display only — the RMS
 * always recomputes and is the sole authority when the booking is actually created.
 */
export function pickGearTierPrice(
  durationHours: number,
  pricing: { '48h': number; '72h': number },
  extraPerDayPrice: number,
): number {
  if (durationHours <= 48) return pricing['48h'];
  if (durationHours <= 72) return pricing['72h'];
  const extraDays = Math.ceil((durationHours - 72) / 24);
  return pricing['72h'] + extraDays * extraPerDayPrice;
}

/** Per-unit price of one Build Your Own gear kind (or its add-on) at the trip's current duration. */
export function getGearKindPrice(
  gear: { pricing: { '48h': number; '72h': number }; extraPerDayPrice: number },
  tripDetails: TripDetails,
): number {
  return pickGearTierPrice(calculateRentalDurationHours(tripDetails), gear.pricing, gear.extraPerDayPrice);
}

/** Total rental fee for every selected Build Your Own gear kind, quantity included. */
export function calculateByoGearsFee(cart: CartState): number {
  return cart.byoGears.reduce(
    (sum, gear) => sum + getGearKindPrice(gear, cart.tripDetails) * gear.quantity,
    0,
  );
}

/** Total rental fee for every selected Build Your Own add-on across all selected gear, quantity included. */
export function calculateByoAddOnsFee(cart: CartState): number {
  return Object.values(cart.byoAddOns)
    .flat()
    .reduce((sum, addOn) => sum + getGearKindPrice(addOn, cart.tripDetails) * addOn.quantity, 0);
}

/** Total rental fee for every extra rentable item added on top of a selected package, quantity
 * included. Reuses getGearKindPrice exactly like calculateByoGearsFee — these are the same gear
 * kinds at the same catalog prices; only the cart field they live in differs. Display only: the
 * RMS recomputes and is the sole authority when the booking is actually created. */
export function calculatePackageAddOnsFee(cart: CartState): number {
  return Object.values(cart.packageAddOns)
    .flat()
    .reduce((sum, gear) => sum + getGearKindPrice(gear, cart.tripDetails) * gear.quantity, 0);
}

/** Total rental fee owed before the trip starts: kit tier prices + extras + package extra
 * inventory + item tier prices + Build Your Own gear and add-on prices. Display only — see
 * calculateByoGearsFee. */
export function calculateDueBeforeStart(cart: CartState): number {
  // A package's picked kits (Plus and Aesthetic) are part of its rental fee, priced for the same rental length.
  const kitFees = cart.selectedKits.reduce((sum, kit) => sum + getKitPrice(kit, cart.tripDetails) + chosenKitsPrice(kit, cart.tripDetails), 0);
  const itemFees = cart.selectedItems.reduce(
    (sum, item) => sum + getItemPrice(item, cart.tripDetails),
    0,
  );

  return (
    kitFees +
    calculateKitExtrasFee(cart) +
    calculatePackageAddOnsFee(cart) +
    itemFees +
    calculateItemExtrasFee(cart) +
    calculateByoGearsFee(cart) +
    calculateByoAddOnsFee(cart)
  );
}

/** The entries of `record` whose key is in `keys`. */
function pickKeys<V>(record: Record<string, V>, keys: Set<string>): Record<string, V> {
  return Object.fromEntries(Object.entries(record).filter(([key]) => keys.has(key)));
}

/**
 * calculateDueBeforeStart with each package and BYO line priced for its OWN dates rather than one
 * shared range: entries are grouped by the dates they were added for and each group is priced for
 * those dates (an undated group, and legacy individual items, use the browsing dates).
 */
export function calculateDueBeforeStartByEntryDates(cart: CartState): number {
  const kitDates = (kit: PackageKit) => entryDatesFor(cart, kitDatesKey(kit.id));
  const groups = new Map<string, EntryDates>();
  for (const dates of [...cart.selectedKits.map(kitDates), ...cart.byoGears.map(byoLineDates)]) {
    groups.set(`${dates.startDate}|${dates.returnDate}`, dates);
  }
  if (groups.size === 0) return calculateDueBeforeStart(cart);
  let total = 0;
  let first = true;
  for (const dates of groups.values()) {
    const kits = cart.selectedKits.filter((kit) => sameDates(kitDates(kit), dates));
    const lines = cart.byoGears.filter((gear) => sameDates(byoLineDates(gear), dates));
    const kitIds = new Set(kits.map((kit) => kit.id));
    const lineKeys = new Set(lines.map(byoLineKeyOf));
    total += calculateDueBeforeStart({
      ...cart,
      selectedKits: kits,
      kitExtras: pickKeys(cart.kitExtras, kitIds),
      packageAddOns: pickKeys(cart.packageAddOns, kitIds),
      byoGears: lines,
      byoAddOns: pickKeys(cart.byoAddOns, lineKeys),
      selectedItems: first ? cart.selectedItems : [],
      itemExtras: first ? cart.itemExtras : {},
      tripDetails: { ...cart.tripDetails, ...(hasDates(dates) ? dates : {}) },
    });
    first = false;
  }
  return total;
}

function rangesOverlap(a: DateRange, b: DateRange): boolean {
  return a.start <= b.end && b.start <= a.end;
}

/**
 * System rule: a package kit is validated as a single bundled unit against mock blackout
 * windows. `range` is null until the customer picks dates; pending real RMS integration.
 * A kit marked `isOutOfStock` is never bookable regardless of dates — it still appears in the
 * catalog (visible in catalog ≠ available for booking), it just can't be added to the cart.
 */
export function checkKitAvailability(kit: PackageKit, range: DateRange | null): boolean {
  if (kit.isOutOfStock) return false;
  if (!range) return true;
  return !(kit.unavailableRanges ?? []).some((blocked) => rangesOverlap(range, blocked));
}

/**
 * System rule: an individual item is validated independently of any kit against mock
 * blackout windows. `range` is null until the customer picks dates; pending real RMS integration.
 * Same out-of-stock short-circuit as `checkKitAvailability`.
 */
export function checkItemAvailability(item: IndividualItem, range: DateRange | null): boolean {
  if (item.isOutOfStock) return false;
  if (!range) return true;
  return !(item.unavailableRanges ?? []).some((blocked) => rangesOverlap(range, blocked));
}

/** Every slot that must be filled before a booking may be submitted. */
export const REQUIRED_VERIFICATION_DOCUMENTS: VerificationDocumentKey[] = [
  'idType1',
  'idType2',
  'verificationVideo',
  'proofOfBilling',
];

/**
 * Gate for the final booking submission. Deliberately artifact-agnostic: it asks only whether a
 * file has been successfully uploaded for each required slot, never what kind of file it is, so
 * it stays correct whichever artifact the face-verification slot ends up requiring.
 *
 * Requires `storagePath` specifically, not just a selected file — a slot whose upload is still in
 * flight or has failed has metadata but no storagePath yet, and must not pass this gate.
 *
 * `isByoBooking` decides which ONE of the two agreements is required: the Kit "Terms &
 * Conditions" PDF for a package booking, or the "BYO Rental Agreement" PDF for a Build Your Own
 * one — never both, never neither. These are two independent, self-contained legal documents (the
 * BYO agreement carries its own full general-terms section and signature block, not an addendum
 * to the Kit one), confirmed against the actual PDFs and mirrored server-side by
 * customerPortalBookingSchema's own refines. `isByoBooking` is a caller-supplied fact (derived the
 * same way PaymentBreakdown's own `isByoOnly` is: a checked-for-checkout cart with BYO gear and no
 * package) rather than something this function infers from `docs` itself, since VerificationDocs
 * carries no cart composition of its own.
 */
export function isVerificationComplete(docs: VerificationDocs, isByoBooking: boolean): boolean {
  const contactComplete = Boolean(docs.fullName.trim() && docs.phone.trim() && docs.email.trim());
  // A slot is complete when its upload finished OR it uses a document saved from an earlier booking.
  const documentsComplete = REQUIRED_VERIFICATION_DOCUMENTS.every((key) => isSlotFilled(docs.documents[key]));
  const agreementsComplete = isByoBooking ? docs.byoAgreementAccepted : docs.termsAccepted;
  // Complete as soon as everything is in — no separate "save" press. A returning renter whose saved
  // documents fill every slot is complete once contact details and the agreement are there.
  // (`docs.confirmed` still records the Save press, for the button's own label only.)
  return contactComplete && documentsComplete && agreementsComplete;
}

interface RentalTotals {
  rentalDurationDays: number;
  /** The security deposit, in pesos, or null while it can't be worked out (see calculateSecurityDeposit). */
  dueToday: number | null;
  /** Why the deposit is that amount, for the one-line explanation under it. */
  deposit: SecurityDepositEstimate;
  dueBeforeStart: number;
}

interface RentalContextValue {
  cart: CartState;
  dispatch: Dispatch<CartAction>;
  totals: RentalTotals;
  /** False (and no-op) when the package can't be added (out of stock). Guests can add to the cart;
   *  only checkout needs an account. */
  addKit: (kit: PackageKit) => boolean;
  removeKit: (kitId: string) => void;
  addKitExtra: (kitId: string, extraId: string) => boolean;
  removeKitExtra: (kitId: string, extraId: string) => void;
  addItem: (item: IndividualItem) => boolean;
  removeItem: (itemId: string) => void;
  addItemExtra: (itemId: string, extraId: string) => boolean;
  removeItemExtra: (itemId: string, extraId: string) => void;
  /** Sets the selected quantity of a Build Your Own gear kind; 0 removes it (and its add-ons). */
  setByoGearQuantity: (gear: BookableGearKind, quantity: number) => boolean;
  /** Sets the selected quantity of an add-on for a given gear (keyed by byoGearKey); 0 removes it. */
  setByoAddOnQuantity: (gearKey: string, addOn: BookableAddOn, quantity: number) => boolean;
  /** Sets the quantity of one extra rentable item attached to a selected package (keyed by that
   *  kit's cart id); 0 removes it. Never converts the package into a Build Your Own selection. */
  setPackageAddOnQuantity: (kitId: string, gear: BookableGearKind, quantity: number) => boolean;
  /** Sets which of a package's kits are picked (kitNumbers), for a package already in the cart. */
  setPackageKitCodes: (kitId: string, codes: string[]) => void;
  updateTripDetails: (details: Partial<TripDetails>) => void;
  updateVerificationDocs: (docs: Partial<VerificationDocs>) => void;
  /** Toggles whether a cart entry is included in the *next* checkout — see CheckoutSelection. */
  toggleKitSelected: (kitId: string) => void;
  toggleItemSelected: (itemId: string) => void;
  toggleByoGearSelected: (gearKey: string) => void;
  /** Toggles whether one package add-on (identified by byoGearKey, scoped to its parent kit id) is
   *  included in the next checkout, independent of its parent kit and every other add-on under it. */
  togglePackageAddOnSelected: (kitId: string, addOnKey: string) => void;
  /** Mirrors togglePackageAddOnSelected for a BYO add-on, scoped to its parent gear's byoGearKey. */
  toggleByoAddOnSelected: (gearKey: string, addOnKey: string) => void;
  /** Checks (true) or unchecks (false) every entry currently in the cart at once — the Cart
   *  page's "Select All" / "Deselect All" control. */
  setAllCheckoutSelected: (selected: boolean) => void;
  clearCart: () => void;
  /** Fills the cart from an AI camp guide cart link (see applyCartLinkPlan). Sends no Pixel event of its own: the cart
   *  page sends one for the whole link. */
  applyCartLink: (plan: CartLinkPlan) => void;
  /** Dismisses the "some items were removed" notice — see CartState.removedItemNames. */
  dismissRemovedNotice: () => void;
}

const RentalContext = createContext<RentalContextValue | undefined>(undefined);

export function RentalProvider({ children }: { children: ReactNode }) {
  const { kits, items, ready, gearKinds, gearCatalogState } = useCatalog();
  const { user, loading: authLoading } = useAuth();
  const depositTiers = useDepositTiers();
  // Starts from the guest cart unconditionally — auth hasn't resolved yet on first render, and
  // this matches exactly what already worked before per-account carts existed, so a pure guest
  // session (or the moment before login state is known) never regresses.
  const [cart, dispatch] = useReducer(cartReducer, undefined, () => loadPersistedCart(GUEST_CART_STORAGE_KEY));

  // Which localStorage key `cart` currently reflects — a ref (not state) because it must be
  // readable at the exact instant the persist effect below runs, without itself triggering a
  // re-render. Updated synchronously by the account-switch effect right before it dispatches
  // LOAD_CART, so persistCart always writes to the right place even in the same commit the cart
  // switches accounts.
  const cartStorageKeyRef = useRef(GUEST_CART_STORAGE_KEY);
  // The previously-seen auth user id, so the switch below only ever runs on an actual sign-in/
  // sign-out/account-change — never merely because some other value in this component re-rendered
  // it. `undefined` means "auth hasn't resolved even once yet".
  const lastAuthUserIdRef = useRef<string | null | undefined>(undefined);

  // The older guest key only ever held dates; clear it so leftovers from before never come back.
  useEffect(() => removeStoredCart(OLD_GUEST_CART_STORAGE_KEY), []);

  // Each account has its own cart on this browser, kept apart from every other account's. Runs only
  // when the resolved user id changes (sign-in, sign-out, or switching accounts).
  //
  // Signing in moves the guest cart into the account (merged with what the account already had, see
  // mergeGuestCart) and empties the guest cart, so the guest can fill a cart first and only sign in
  // to check out. Signing out switches to the (now empty) guest cart, so the account's cart is never
  // shown to the next person on the same device.
  useEffect(() => {
    if (authLoading) return;
    const currentUserId = user?.id ?? null;
    if (lastAuthUserIdRef.current === currentUserId) return;
    lastAuthUserIdRef.current = currentUserId;

    const nextKey = currentUserId ? userCartStorageKey(currentUserId) : GUEST_CART_STORAGE_KEY;
    if (nextKey === cartStorageKeyRef.current) return;

    let nextCart = loadPersistedCart(nextKey);
    if (currentUserId) {
      const guestCart = loadPersistedCart(GUEST_CART_STORAGE_KEY);
      if (hasCartEntries(guestCart)) {
        nextCart = mergeGuestCart(nextCart, guestCart);
        removeStoredCart(GUEST_CART_STORAGE_KEY);
      }
    }

    cartStorageKeyRef.current = nextKey;
    dispatch({ type: 'LOAD_CART', cart: nextCart });
  }, [authLoading, user]);

  // Wait for the live catalog before pruning: revalidating against the still-empty initial state
  // would drop every restored entry before the real catalog has even arrived. gearKinds is passed as null
  // until the (independent, no-mock-fallback) gear catalog fetch resolves, so a slow or errored
  // BYO catalog never wipes a restored Build Your Own selection before it's had a chance to load.
  useEffect(() => {
    if (!ready) return;
    dispatch({
      type: 'REVALIDATE_AGAINST_CATALOG',
      kits,
      items,
      gearKinds: gearCatalogState === 'ready' ? gearKinds : null,
    });
  }, [ready, kits, items, gearKinds, gearCatalogState]);

  useEffect(() => {
    persistCart(cartStorageKeyRef.current, cart);
  }, [cart]);

  const totals = useMemo<RentalTotals>(
    () => {
      // Scoped to only what's checked for checkout — an unchecked package or BYO item saved for
      // later must never inflate the amount the customer is about to be asked to pay.
      const selectedCart = filterCartToSelection(cart);
      const { dates } = selectionDates(cart);
      const dueBeforeStart = calculateDueBeforeStartByEntryDates(selectedCart);
      const deposit = calculateSecurityDeposit(selectedCart, dueBeforeStart, depositTiers.tiers);
      return {
        rentalDurationDays: dates ? calculateRentalDurationDays({ ...cart.tripDetails, ...dates }) : 0,
        dueToday: deposit.amount,
        deposit,
        dueBeforeStart,
      };
    },
    [cart, depositTiers.tiers],
  );

  const value = useMemo<RentalContextValue>(
    () => ({
      cart,
      dispatch,
      totals,
      addKit: (kit) => {
        // Guests can add to the cart too; only checkout needs an account. RMS's own `canSelect`
        // (surfaced here as kit.isOutOfStock — see PackageKit.isOutOfStock's own doc comment) is
        // enforced here: PathACatalog already hides/disables the "Book Now" action for an
        // out-of-stock kit or edition, but this is the real enforcement point a caller can't be
        // bypassed around. This is still only the advisory
        // catalog-level signal, never a security boundary on its own — the authoritative, date-aware
        // check is the fresh availability re-check PaymentBreakdown's own submit gate performs right
        // before booking creation, which this can never substitute for.
        if (!checkKitAvailability(kit, null)) return false;
        dispatch({ type: 'ADD_KIT', kit });
        trackAddToCart('package');
        return true;
      },
      removeKit: (kitId) => dispatch({ type: 'REMOVE_KIT', kitId }),
      addKitExtra: (kitId, extraId) => {
        dispatch({ type: 'ADD_KIT_EXTRA', kitId, extraId });
        return true;
      },
      removeKitExtra: (kitId, extraId) => dispatch({ type: 'REMOVE_KIT_EXTRA', kitId, extraId }),
      addItem: (item) => {
        dispatch({ type: 'ADD_ITEM', item });
        trackAddToCart('gear');
        return true;
      },
      removeItem: (itemId) => dispatch({ type: 'REMOVE_ITEM', itemId }),
      addItemExtra: (itemId, extraId) => {
        dispatch({ type: 'ADD_ITEM_EXTRA', itemId, extraId });
        return true;
      },
      removeItemExtra: (itemId, extraId) => dispatch({ type: 'REMOVE_ITEM_EXTRA', itemId, extraId }),
      setByoGearQuantity: (gear, quantity) => {
        const key = byoLineKey(gear, byoDatesForChange(gear, cart.tripDetails));
        const current = cart.byoGears.find((g) => byoLineKeyOf(g) === key)?.quantity ?? 0;
        dispatch({ type: 'SET_BYO_GEAR_QUANTITY', gear, quantity });
        if (quantity > current) trackAddToCart('build_your_own');
        return true;
      },
      setByoAddOnQuantity: (gearKey, addOn, quantity) => {
        dispatch({ type: 'SET_BYO_ADDON_QUANTITY', gearKey, addOn, quantity });
        return true;
      },
      setPackageKitCodes: (kitId, codes) => dispatch({ type: 'SET_PACKAGE_KIT_CODES', kitId, codes }),
      setPackageAddOnQuantity: (kitId, gear, quantity) => {
        dispatch({ type: 'SET_PACKAGE_ADDON_QUANTITY', kitId, gear, quantity });
        return true;
      },
      updateTripDetails: (details) => dispatch({ type: 'UPDATE_TRIP_DETAILS', details }),
      updateVerificationDocs: (docs) => dispatch({ type: 'UPDATE_VERIFICATION_DOCS', docs }),
      toggleKitSelected: (kitId) => dispatch({ type: 'TOGGLE_KIT_SELECTED', kitId }),
      toggleItemSelected: (itemId) => dispatch({ type: 'TOGGLE_ITEM_SELECTED', itemId }),
      toggleByoGearSelected: (gearKey) => dispatch({ type: 'TOGGLE_BYO_GEAR_SELECTED', gearKey }),
      togglePackageAddOnSelected: (kitId, addOnKey) =>
        dispatch({ type: 'TOGGLE_PACKAGE_ADDON_SELECTED', kitId, addOnKey }),
      toggleByoAddOnSelected: (gearKey, addOnKey) => dispatch({ type: 'TOGGLE_BYO_ADDON_SELECTED', gearKey, addOnKey }),
      setAllCheckoutSelected: (selected) => dispatch({ type: 'SET_ALL_CHECKOUT_SELECTED', selected }),
      clearCart: () => dispatch({ type: 'CLEAR_CART' }),
      applyCartLink: (plan) => dispatch({ type: 'APPLY_CART_LINK', plan }),
      dismissRemovedNotice: () => dispatch({ type: 'DISMISS_REMOVED_NOTICE' }),
    }),
    [cart, totals],
  );

  return <RentalContext.Provider value={value}>{children}</RentalContext.Provider>;
}

export function useRental(): RentalContextValue {
  const context = useContext(RentalContext);
  if (!context) {
    throw new Error('useRental must be used within a RentalProvider');
  }
  return context;
}
