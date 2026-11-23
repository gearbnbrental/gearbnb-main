/**
 * Package kits: optional kits the RMS offers with a package (see PackageUpgradeKit).
 *
 *  - A PLUS kit upgrades the package itself: it is shown and booked as one upgraded package ("Stargazer Plus"). Its
 *    price goes into the rental fee, and on its own it never changes the deposit (a package with only a Plus kit
 *    keeps the package's own deposit).
 *  - An AESTHETIC kit is a package add-on with its own line, and counts as an extra for the deposit: with one, the
 *    deposit is the higher of the package's own and the tier for the whole rental.
 *
 * Mirrors the RMS (src/domain/packageKits.ts). The RMS is the authority on prices, deposits, promos and stock; these
 * are the site's estimates and use the same rules.
 */
import { getGearKindPrice } from '../context/RentalContext';
import type { CartState, PackageKit, PackageUpgradeKit, TripDetails, UpgradeKitType } from '../types/gearbnb';
import { formatCurrency } from './format';

export const UPGRADE_KIT_TYPE_LABELS: Record<UpgradeKitType, string> = { PLUS: 'Plus kit', AESTHETIC: 'Aesthetic kit' };

/** A kit's price for the trip's rental length: its own 48h / 72h tier plus extra days, exactly like a package. */
export function getUpgradeKitPrice(kit: Pick<PackageUpgradeKit, 'pricing' | 'extraPerDayPrice'>, tripDetails: TripDetails): number {
  return getGearKindPrice({ pricing: kit.pricing, extraPerDayPrice: kit.extraPerDayPrice }, tripDetails);
}

/** Only kit numbers this package really offers, each once, and at most one Plus kit (the first one picked). */
export function sanitizeKitCodes(codes: unknown, upgradeKits: readonly PackageUpgradeKit[] | undefined): string[] {
  if (!Array.isArray(codes) || !upgradeKits || upgradeKits.length === 0) return [];
  const byNumber = new Map(upgradeKits.map((kit) => [kit.kitNumber, kit]));
  const kept: string[] = [];
  let hasPlus = false;
  for (const code of codes) {
    if (typeof code !== 'string' || kept.includes(code)) continue;
    const kit = byNumber.get(code);
    if (!kit) continue;
    if (kit.type === 'PLUS') {
      if (hasPlus) continue;
      hasPlus = true;
    }
    kept.push(code);
  }
  return kept;
}

/** The kits picked for a package in the cart, Plus first, then Aesthetic kits in the RMS's order. */
export function chosenUpgradeKits(pkg: Pick<PackageKit, 'upgradeKits' | 'selectedKitCodes'>): PackageUpgradeKit[] {
  const codes = new Set(sanitizeKitCodes(pkg.selectedKitCodes ?? [], pkg.upgradeKits));
  const chosen = (pkg.upgradeKits ?? []).filter((kit) => codes.has(kit.kitNumber));
  return [...chosen.filter((kit) => kit.type === 'PLUS'), ...chosen.filter((kit) => kit.type === 'AESTHETIC')];
}

/** The kitCodes to send for a package (booking, availability check, promo quote). Never used for Build Your Own. */
export function kitCodesFor(pkg: Pick<PackageKit, 'upgradeKits' | 'selectedKitCodes'>): string[] {
  return chosenUpgradeKits(pkg).map((kit) => kit.kitNumber);
}

/**
 * The kitCodes for a checkout of `selected` (the cart narrowed to what's ticked): the package's picked kits for a
 * package booking, and always none for anything else. The RMS refuses kitCodes on a Build Your Own booking.
 */
export function checkoutKitCodes(selected: Pick<CartState, 'selectedKits' | 'byoGears'>): string[] {
  if (selected.selectedKits.length !== 1 || selected.byoGears.length > 0) return [];
  return kitCodesFor(selected.selectedKits[0]);
}

/** True when an Aesthetic kit is picked: it counts as an extra for the deposit (a Plus kit never does). */
export function hasAestheticKit(pkg: Pick<PackageKit, 'upgradeKits' | 'selectedKitCodes'>): boolean {
  return chosenUpgradeKits(pkg).some((kit) => kit.type === 'AESTHETIC');
}

/** The picked kits' prices for the trip (optionally only one type), in pesos. */
export function chosenKitsPrice(
  pkg: Pick<PackageKit, 'upgradeKits' | 'selectedKitCodes'>,
  tripDetails: TripDetails,
  type?: UpgradeKitType,
): number {
  return chosenUpgradeKits(pkg)
    .filter((kit) => !type || kit.type === type)
    .reduce((sum, kit) => sum + getUpgradeKitPrice(kit, tripDetails), 0);
}

/** Picks or unpicks one kit. Picking a Plus kit replaces any other Plus kit (a package is upgraded once). */
export function toggleKitCode(pkg: Pick<PackageKit, 'upgradeKits' | 'selectedKitCodes'>, kitNumber: string): string[] {
  const current = sanitizeKitCodes(pkg.selectedKitCodes ?? [], pkg.upgradeKits);
  if (current.includes(kitNumber)) return current.filter((code) => code !== kitNumber);
  const kit = pkg.upgradeKits?.find((candidate) => candidate.kitNumber === kitNumber);
  if (!kit) return current;
  const plusNumbers = new Set((pkg.upgradeKits ?? []).filter((candidate) => candidate.type === 'PLUS').map((candidate) => candidate.kitNumber));
  const kept = kit.type === 'PLUS' ? current.filter((code) => !plusNumbers.has(code)) : current;
  return sanitizeKitCodes([...kept, kitNumber], pkg.upgradeKits);
}

/** "The Stargazer Kit (BLACK)" → { core: "Stargazer", edition: "BLACK" }: the name a Plus kit is compared with. */
export function packageNameParts(name: string): { core: string; edition: string | null } {
  const edition = name.match(/\(([^)]+)\)\s*$/)?.[1] ?? null;
  const core = name
    .replace(/\s*\([^)]*\)\s*$/, '')
    .replace(/^the\s+/i, '')
    .replace(/\s+kit$/i, '')
    .trim();
  return { core, edition };
}

/**
 * The package's name with its Plus kit: the kit's own name when it already starts with the package's name ("Stargazer
 * Plus", keeping the colour, e.g. "Stargazer Plus (BLACK)"), otherwise "<package> + <kit>". Unchanged without a Plus.
 */
export function packageDisplayName(pkg: Pick<PackageKit, 'name' | 'upgradeKits' | 'selectedKitCodes'>): string {
  return nameWithPlusKit(pkg.name, chosenUpgradeKits(pkg).find((kit) => kit.type === 'PLUS')?.name ?? null);
}

/** The same naming rule from a package name and its Plus kit's name (null: no Plus kit), e.g. for My Bookings. */
export function nameWithPlusKit(packageName: string, plusKitName: string | null): string {
  if (!plusKitName) return packageName;
  const { core, edition } = packageNameParts(packageName);
  if (core && plusKitName.toLowerCase().startsWith(core.toLowerCase())) return edition ? `${plusKitName} (${edition})` : plusKitName;
  return `${packageName} + ${plusKitName}`;
}

/**
 * The upbeat but honest selling line for one kit option, built only from the RMS's data:
 *   Plus:      "Upgrade to Stargazer Plus for only ₱500 for complete cooking set"
 *   Aesthetic: "Make it cozy: add the Aesthetic Kit for only ₱800 (cozy mats and fairy lights)"
 * `price` is the kit's price for the chosen rental length, or null without dates (then its 48h price, as "from").
 */
export function upgradeKitSellingLine(kit: Pick<PackageUpgradeKit, 'type' | 'name' | 'tagline' | 'pricing'>, price: number | null): string {
  const amount = price === null ? `from ${formatCurrency(kit.pricing['48h'])}` : `for only ${formatCurrency(price)}`;
  const tagline = kit.tagline?.trim();
  if (kit.type === 'PLUS') return `Upgrade to ${kit.name} ${amount}${tagline ? ` for ${tagline}` : ''}`;
  return `Make it cozy: add the ${kit.name} ${amount}${tagline ? ` (${tagline})` : ''}`;
}
