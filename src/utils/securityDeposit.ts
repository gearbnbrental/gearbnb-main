/**
 * The security deposit rule. The tiers themselves live in ONE place, the RMS, which stores them in its settings, prices
 * every booking from them and publishes them at GET /api/customer/catalog/deposit-tiers. This file only holds the rule
 * for applying them; it must never contain an amount or a boundary (securityDeposit.source.test.ts checks).
 *
 * Each tier is a closed range of whole centavos over the rental total (gear and add-ons, BEFORE any promo discount);
 * the last tier has no upper end. Build Your Own pays the tier. A package on its own pays the package's own deposit
 * (from the catalog). A package with extra gear or add-ons pays whichever is higher: its own deposit or the tier for
 * the whole total.
 */
import { z } from 'zod';
import { formatCentavos } from './promo';

export interface DepositTier {
  minTotalCentavos: number;
  /** null on the open-ended top tier. */
  maxTotalCentavos: number | null;
  depositCentavos: number;
}

const wholeCentavos = z.number().int().nonnegative();

const depositTiersResponseSchema = z
  .object({
    tiers: z
      .array(z.object({ minTotalCentavos: wholeCentavos, maxTotalCentavos: wholeCentavos.nullable(), depositCentavos: wholeCentavos }))
      .min(1),
  })
  .superRefine(({ tiers }, ctx) => {
    if (tiers.length === 0) return; // already rejected by min(1)
    if (tiers[0].minTotalCentavos !== 0) ctx.addIssue({ code: 'custom', message: 'the first tier must start at 0' });
    tiers.forEach((tier, index) => {
      const last = index === tiers.length - 1;
      if (last && tier.maxTotalCentavos !== null) ctx.addIssue({ code: 'custom', message: 'the last tier must be open-ended' });
      if (!last && tier.maxTotalCentavos === null) ctx.addIssue({ code: 'custom', message: 'only the last tier may be open-ended' });
      if (tier.maxTotalCentavos !== null && tier.maxTotalCentavos < tier.minTotalCentavos) {
        ctx.addIssue({ code: 'custom', message: 'a tier ends before it starts' });
      }
      const next = tiers[index + 1];
      if (next && tier.maxTotalCentavos !== null && next.minTotalCentavos !== tier.maxTotalCentavos + 1) {
        ctx.addIssue({ code: 'custom', message: 'tiers must be ascending and contiguous' });
      }
    });
  });

/** The tiers from the RMS response, or null when the response is not a valid ladder (treated as "unavailable"). */
export function parseDepositTiers(response: unknown): DepositTier[] | null {
  const parsed = depositTiersResponseSchema.safeParse(response);
  return parsed.success ? parsed.data.tiers.map((tier) => ({ ...tier })) : null;
}

function tierFor(totalCentavos: number, tiers: readonly DepositTier[]): DepositTier {
  return (
    tiers.find((tier) => totalCentavos >= tier.minTotalCentavos && (tier.maxTotalCentavos === null || totalCentavos <= tier.maxTotalCentavos)) ??
    tiers[tiers.length - 1]
  );
}

/** The tier deposit for a rental total: the tier whose closed range contains it. Both in centavos. */
export function depositTierCentavos(totalCentavos: number, tiers: readonly DepositTier[]): number {
  return tierFor(Math.max(0, Math.round(totalCentavos)), tiers).depositCentavos;
}

/** Why the deposit is what it is: the package's own amount, or the tier for the rental total. */
export type DepositReason = 'PACKAGE' | 'TIER';

export interface DepositInput {
  /** The package's own deposit, or null for Build Your Own. */
  packageDepositCentavos: number | null;
  /** True when extra gear or add-ons were added to the package. Ignored for Build Your Own. */
  hasExtras: boolean;
  /** Gear and add-ons, before any promo discount. */
  rentalBeforePromoCentavos: number;
}

/**
 * The deposit, or null when it depends on the tiers and they are not loaded (first load, or unavailable). A package on
 * its own never needs the tiers.
 */
export function requiredDeposit(
  input: DepositInput,
  tiers: readonly DepositTier[] | null,
): { depositCentavos: number; reason: DepositReason } | null {
  if (input.packageDepositCentavos !== null && !input.hasExtras) {
    return { depositCentavos: input.packageDepositCentavos, reason: 'PACKAGE' };
  }
  if (!tiers) return null;
  const tier = depositTierCentavos(input.rentalBeforePromoCentavos, tiers);
  if (input.packageDepositCentavos === null) return { depositCentavos: tier, reason: 'TIER' };
  if (input.packageDepositCentavos >= tier) return { depositCentavos: input.packageDepositCentavos, reason: 'PACKAGE' };
  return { depositCentavos: tier, reason: 'TIER' };
}

/**
 * One tier's range in words, built from its own boundaries (for whatever ladder the RMS has): "below <a>",
 * "from <a> to below <b>", "from <a> to <b>", "above <b>".
 */
export function depositTierRange(tier: DepositTier): string {
  const { minTotalCentavos: min, maxTotalCentavos: max } = tier;
  if (max === null) {
    return min === 0 ? 'of any amount' : (min - 1) % 100 === 0 ? `above ${formatCentavos(min - 1)}` : `from ${formatCentavos(min)}`;
  }
  // A range that stops one centavo short of a whole peso reads as "below" that peso.
  const end = (max + 1) % 100 === 0 ? `below ${formatCentavos(max + 1)}` : formatCentavos(max);
  if (min === 0) return (max + 1) % 100 === 0 ? end : `up to ${end}`;
  return `from ${formatCentavos(min)} to ${end}`;
}

/** "for rentals above <amount>": the tier a total falls in, in words, for the deposit explanation. */
export function depositTierLabel(totalCentavos: number, tiers: readonly DepositTier[]): string {
  return `for rentals ${depositTierRange(tierFor(Math.max(0, Math.round(totalCentavos)), tiers))}`;
}

/** Every tier as words and an amount, for the Rental Agreement table, the Terms and the AI-readable facts. */
export function depositTierRows(tiers: readonly DepositTier[]): { range: string; deposit: string }[] {
  return tiers.map((tier) => ({ range: depositTierRange(tier), deposit: formatCentavos(tier.depositCentavos) }));
}

/** The ladder as one sentence: "<deposit> below <a>; <deposit> from <a> to below <b>; ...". */
export function depositTierSentence(tiers: readonly DepositTier[]): string {
  return depositTierRows(tiers)
    .map(({ range, deposit }) => `${deposit} ${range}`)
    .join('; ');
}

/** Shown wherever a deposit can't be worked out yet because the tiers could not be loaded. */
export const DEPOSIT_CONFIRMED_AT_BOOKING = 'Your security deposit will be confirmed once you submit your booking.';

/**
 * One line explaining the deposit, or null when there's nothing to explain (a package's own deposit) or the tiers it
 * would need are not loaded. Amounts in centavos.
 *   Build Your Own: "<deposit> deposit for rentals <range> (your rental: <total>)."
 *   Package raised by its extras: "Your add-ons bring the rental to <total>, so the deposit is <deposit> instead of the package's <own>."
 */
export function depositExplanation(input: {
  depositCentavos: number | null;
  reason: DepositReason | null;
  /** The package's own deposit, or null for Build Your Own. */
  packageDepositCentavos: number | null;
  rentalBeforePromoCentavos: number;
  tiers: readonly DepositTier[] | null;
}): string | null {
  if (input.reason !== 'TIER' || input.depositCentavos === null || input.depositCentavos <= 0) return null;
  if (input.packageDepositCentavos !== null) {
    return `Your add-ons bring the rental to ${formatCentavos(input.rentalBeforePromoCentavos)}, so the deposit is ${formatCentavos(input.depositCentavos)} instead of the package's ${formatCentavos(input.packageDepositCentavos)}.`;
  }
  if (!input.tiers) return null;
  return `${formatCentavos(input.depositCentavos)} deposit ${depositTierLabel(input.rentalBeforePromoCentavos, input.tiers)} (your rental: ${formatCentavos(input.rentalBeforePromoCentavos)}).`;
}
