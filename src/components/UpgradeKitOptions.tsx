import { useState } from 'react';
import type { PackageUpgradeKit, TripDetails } from '../types/gearbnb';
import { UPGRADE_KIT_TYPE_LABELS, getUpgradeKitPrice, upgradeKitSellingLine } from '../utils/packageKits';
import PackageDetailsDialog from './PackageDetailsDialog';

interface UpgradeKitOptionsProps {
  /** The package's kits as the RMS offers them (Plus first is how they're shown). */
  upgradeKits: readonly PackageUpgradeKit[];
  /** kitNumbers currently picked for this package. */
  selectedCodes: readonly string[];
  onToggle: (kitNumber: string) => void;
  /** The trip, for each kit's price for the chosen rental length. */
  tripDetails: TripDetails;
  /** Each kit's stock for the chosen dates, when the page has it (kitNumber → can select). */
  kitCanSelect?: ReadonlyMap<string, boolean> | null;
  /** The package itself can't be booked (e.g. out of stock): every option is shown but can't be picked. */
  disabled?: boolean;
  /** Smaller text for the narrow phone package cards. */
  compact?: boolean;
}

/**
 * A package's optional kits as upgrade options, straight on the card or package page: the Plus kit as an upgrade
 * toggle and each Aesthetic kit as an add-on toggle, each with a selling line built from the RMS's data, its price for
 * the chosen rental length (or "from" its 48h price without dates), its stock, and a "See what's inside" link that
 * opens the kit's own details. Nothing here is hard-coded: no kits from the RMS, nothing shown.
 */
export default function UpgradeKitOptions({
  upgradeKits,
  selectedCodes,
  onToggle,
  tripDetails,
  kitCanSelect,
  disabled = false,
  compact = false,
}: UpgradeKitOptionsProps) {
  const [openKit, setOpenKit] = useState<PackageUpgradeKit | null>(null);
  if (upgradeKits.length === 0) return null;

  const hasDates = Boolean(tripDetails.startDate && tripDetails.returnDate);
  const ordered = [...upgradeKits.filter((kit) => kit.type === 'PLUS'), ...upgradeKits.filter((kit) => kit.type === 'AESTHETIC')];
  const priceFor = (kit: PackageUpgradeKit) => (hasDates ? getUpgradeKitPrice(kit, tripDetails) : null);
  const availableFor = (kit: PackageUpgradeKit) => kitCanSelect?.get(kit.kitNumber) ?? kit.canSelect;
  const unavailableText = hasDates ? 'Not available for your dates' : 'Out of stock';
  const text = compact ? 'text-[11px] sm:text-sm' : 'text-sm';

  return (
    <div className="flex flex-col gap-1.5 rounded-lg border border-brand-forest/20 bg-brand-forest/5 p-2 sm:gap-2 sm:p-3">
      <p className="text-[10px] font-semibold uppercase tracking-wide text-accent sm:text-xs">Complete your setup</p>
      {ordered.map((kit) => {
        const selected = selectedCodes.includes(kit.kitNumber);
        const available = availableFor(kit);
        // A picked kit can always be removed, even if its stock changed since.
        const canToggle = !disabled && (available || selected);
        return (
          <div key={kit.kitNumber} className="flex flex-col gap-0.5">
            <label className={`flex items-start gap-2 ${canToggle ? 'cursor-pointer' : 'cursor-not-allowed opacity-60'}`}>
              <input
                type="checkbox"
                checked={selected}
                disabled={!canToggle}
                onChange={() => onToggle(kit.kitNumber)}
                className="mt-0.5 h-4 w-4 shrink-0 rounded border-line text-accent focus:ring-brand-forest"
              />
              <span className={`${text} leading-snug text-ink`}>
                {upgradeKitSellingLine(kit, priceFor(kit))}
                {kit.type === 'PLUS' && selected && <span className="ml-1 font-semibold text-accent">· Upgraded</span>}
              </span>
            </label>
            <div className="flex flex-wrap items-center gap-x-2 pl-6">
              {!available && <span className="text-[10px] font-semibold text-red-700 sm:text-xs">{unavailableText}</span>}
              <button
                type="button"
                onClick={() => setOpenKit(kit)}
                className="text-[10px] font-medium text-accent underline underline-offset-2 sm:text-xs"
              >
                See what&rsquo;s inside
              </button>
            </div>
          </div>
        );
      })}

      {openKit && (
        <PackageDetailsDialog
          name={openKit.name}
          imageUrl={openKit.imageUrl ?? ''}
          images={openKit.images}
          description={openKit.description ?? ''}
          includedItems={[]}
          components={openKit.components}
          paxRange=""
          pricing={openKit.pricing}
          depositAmount={0}
          isOutOfStock={disabled || !availableFor(openKit)}
          unavailableLabel={disabled ? 'Out of stock' : unavailableText}
          isSelected={selectedCodes.includes(openKit.kitNumber)}
          onToggleSelected={() => onToggle(openKit.kitNumber)}
          onClose={() => setOpenKit(null)}
          kitMode={{
            typeLabel: UPGRADE_KIT_TYPE_LABELS[openKit.type],
            tagline: openKit.tagline,
            freeAccessories: openKit.freeAccessories,
            price: priceFor(openKit),
            addLabel: openKit.type === 'PLUS' ? `Upgrade to ${openKit.name}` : 'Add to my booking',
            removeLabel: openKit.type === 'PLUS' ? 'Remove the upgrade' : 'Remove from my booking',
          }}
        />
      )}
    </div>
  );
}
