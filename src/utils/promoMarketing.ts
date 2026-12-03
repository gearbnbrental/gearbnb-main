/**
 * How each running promo is told apart on the site: what it covers, its colour and which page it belongs
 * on. Everything is read from the RMS's own promo data, never typed here, so any promo staff switch on gets
 * the right name, colour and place by itself.
 */
import {
  PACKAGES_SCOPE_KEY,
  PROMO_CATEGORY_SCOPE_KEYS,
  bestBasketState,
  formatPromoOffer,
  type BasketPromoState,
  type PromoAudience,
  type VisitorPromo,
} from './promo';
import type { RmsPublicPromo } from './rmsApi';

/** The two ways to rent. A booking is always one or the other, so each page only speaks for its own kind of promo. */
export type PromoPage = 'packages' | 'gear';

/** Gold for packages, green for Build Your Own gear, navy for a promo covering both. The same on every screen. */
export type PromoTone = 'packages' | 'gear' | 'all';

const GEAR_SCOPE_KEYS = Object.values(PROMO_CATEGORY_SCOPE_KEYS);

/** Scope keys in plain words, for a promo that covers only some kinds of gear. */
const GEAR_SCOPE_LABELS: Record<string, string> = {
  TENT: 'tents',
  BED: 'beds',
  CAMPING_CHAIR: 'chairs',
  CAMPING_TABLE: 'tables',
  COOKING: 'cooking gear',
  COOLER: 'coolers',
  FAN: 'fans',
  LIGHTS: 'lights',
  OTHER_GEAR_ESSENTIALS: 'other gear essentials',
  PICNIC_MATS: 'picnic mats',
};

export function promoCoversPage(promo: RmsPublicPromo, page: PromoPage): boolean {
  return page === 'packages'
    ? promo.scopeKeys.includes(PACKAGES_SCOPE_KEY)
    : promo.scopeKeys.some((key) => GEAR_SCOPE_KEYS.includes(key));
}

export function promoTone(promo: RmsPublicPromo): PromoTone {
  const packages = promoCoversPage(promo, 'packages');
  return packages && promoCoversPage(promo, 'gear') ? 'all' : packages ? 'packages' : 'gear';
}

function joinWords(words: string[]): string {
  return words.length <= 1 ? (words[0] ?? '') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;
}

/** What the promo covers: "packages", "Build Your Own gear", "packages and gear", "fans and lights". */
export function promoScopeLabel(promo: RmsPublicPromo): string {
  const packages = promoCoversPage(promo, 'packages');
  const gear = GEAR_SCOPE_KEYS.filter((key) => promo.scopeKeys.includes(key));
  if (gear.length === GEAR_SCOPE_KEYS.length) return packages ? 'packages and gear' : 'Build Your Own gear';
  const named = gear.map((key) => GEAR_SCOPE_LABELS[key]);
  return joinWords(packages ? ['packages', ...named] : named);
}

/** The promo's name on the site: "15% off packages", "5% off Build Your Own gear". */
export function promoTitle(promo: RmsPublicPromo): string {
  return `${formatPromoOffer(promo)} off ${promoScopeLabel(promo)}`;
}

/** The running promos that can be used on a page, in the RMS's order (newest first). */
export function offersForPage(offers: readonly VisitorPromo[], page: PromoPage): VisitorPromo[] {
  return offers.filter(({ promo }) => promoCoversPage(promo, page));
}

/**
 * The one promo a catalog page should speak for: the one the page's own basket has unlocked (the best, as the RMS picks
 * it), otherwise the best of those that cover what the page rents. Never a promo for the other way of renting: the
 * Packages page doesn't advertise a gear-only promo, and the other way round.
 */
export function pagePromoState(states: readonly BasketPromoState[], page: PromoPage): BasketPromoState {
  const best = bestBasketState(states);
  if (best.kind === 'unlocked') return best;
  return bestBasketState(states.filter((state) => state.kind !== 'hidden' && promoCoversPage(state.promo, page)));
}

/**
 * The running promo an RMS quote is about. The quote only names its offer ("15% off"), so it's matched by that; the
 * basket's own promo is the answer unless the RMS clearly applied a different one.
 */
export function promoForOfferLabel(
  offers: readonly VisitorPromo[],
  offerLabel: string | null,
  fallback: { promo: RmsPublicPromo; audience: PromoAudience },
): RmsPublicPromo {
  if (!offerLabel) return fallback.promo;
  const wanted = offerKey(offerLabel);
  if (offerKey(formatPromoOffer(fallback.promo)) === wanted) return fallback.promo;
  return offers.find(({ promo }) => offerKey(formatPromoOffer(promo)) === wanted)?.promo ?? fallback.promo;
}

/** "12.50% off" and "12.5%" are the same offer; "₱300 off" and "300%" are not. */
function offerKey(label: string): string {
  return `${label.includes('%') ? '%' : '₱'}${Number.parseFloat(label.replace(/[^\d.]/g, ''))}`;
}
