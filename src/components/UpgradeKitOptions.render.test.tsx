import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { AuthProvider } from '../context/AuthContext';
import { CatalogProvider } from '../context/CatalogContext';
import { RentalProvider } from '../context/RentalContext';
import type { PackageUpgradeKit, TripDetails } from '../types/gearbnb';
import PackageDetailsDialog from './PackageDetailsDialog';
import UpgradeKitOptions from './UpgradeKitOptions';

function text(element: ReactElement): string {
  return renderToStaticMarkup(
    <MemoryRouter>
      <AuthProvider>
        <CatalogProvider>
          <RentalProvider>{element}</RentalProvider>
        </CatalogProvider>
      </AuthProvider>
    </MemoryRouter>,
  )
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#x27;|&rsquo;|’/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

const noDates: TripDetails = { startDate: '', returnDate: '', fulfillmentType: 'pickup', deliveryAddress: '', preferredTime: '', destination: '' };
const dates72: TripDetails = { ...noDates, startDate: '2026-12-20', returnDate: '2026-12-23' };

const plus: PackageUpgradeKit = {
  kitNumber: 'KIT-0001',
  type: 'PLUS',
  name: 'Stargazer Plus',
  tagline: 'complete cooking set',
  description: 'Cook a proper meal at camp.',
  pricing: { '48h': 500, '72h': 650 },
  extraPerDayPrice: 100,
  imageUrl: null,
  images: [],
  components: [
    { category: 'Cooking', brand: 'Naturehike', model: 'Big Set', name: 'Big Cooking Set', color: null, quantity: 1, availableCount: 3 },
    { category: 'Stove', brand: 'Gazlite', model: 'Portable', name: 'Gazlite Portable Stove', color: 'Black', quantity: 2, availableCount: 4 },
  ],
  freeAccessories: [{ role: 'UTENSIL', name: 'Spork Set', quantity: 2 }],
  canSelect: true,
};
const aesthetic: PackageUpgradeKit = {
  ...plus,
  kitNumber: 'KIT-0002',
  type: 'AESTHETIC',
  name: 'Aesthetic Kit',
  tagline: null,
  pricing: { '48h': 800, '72h': 900 },
  extraPerDayPrice: 0,
  canSelect: false,
};

describe('kit options on a package', () => {
  it('shows each kit with its selling line, "See what\'s inside" and its stock', () => {
    const out = text(<UpgradeKitOptions upgradeKits={[aesthetic, plus]} selectedCodes={[]} onToggle={() => {}} tripDetails={dates72} />);
    expect(out).toContain('Complete your setup');
    expect(out).toContain('Upgrade to Stargazer Plus for only ₱650 for complete cooking set');
    expect(out).toContain('Make it cozy: add the Aesthetic Kit for only ₱900');
    expect(out).toContain("See what's inside");
    expect(out).toContain('Not available for your dates');
    // Plus first.
    expect(out.indexOf('Stargazer Plus')).toBeLessThan(out.indexOf('Aesthetic Kit'));
  });

  it('without dates: "from" the 48h price, and "Out of stock"', () => {
    const out = text(<UpgradeKitOptions upgradeKits={[aesthetic]} selectedCodes={[]} onToggle={() => {}} tripDetails={noDates} />);
    expect(out).toContain('Make it cozy: add the Aesthetic Kit from ₱800');
    expect(out).toContain('Out of stock');
  });

  it('shows nothing when the package has no kits', () => {
    expect(text(<UpgradeKitOptions upgradeKits={[]} selectedCodes={[]} onToggle={() => {}} tripDetails={noDates} />)).toBe('');
  });
});

describe('kit details', () => {
  it('reuse the package details layout: badge, tagline, contents, freebies, price and the upgrade button', () => {
    const out = text(
      <PackageDetailsDialog
        name={plus.name}
        imageUrl=""
        images={[]}
        description={plus.description ?? ''}
        includedItems={[]}
        components={plus.components}
        paxRange=""
        pricing={plus.pricing}
        depositAmount={0}
        isOutOfStock={false}
        isSelected={false}
        onToggleSelected={() => {}}
        onClose={() => {}}
        kitMode={{
          typeLabel: 'Plus kit',
          tagline: plus.tagline,
          freeAccessories: plus.freeAccessories,
          price: 650,
          addLabel: 'Upgrade to Stargazer Plus',
          removeLabel: 'Remove the upgrade',
        }}
      />,
    );
    expect(out).toContain('Plus kit');
    expect(out).toContain('Stargazer Plus');
    expect(out).toContain('complete cooking set');
    expect(out).toContain("What's Included");
    expect(out).toContain('1× Big Cooking Set');
    expect(out).toContain('2× Gazlite Portable Stove');
    expect(out).toContain('Free use of 2 × Spork Set');
    expect(out).toContain('₱650 for your dates');
    expect(out).toContain('Upgrade to Stargazer Plus');
    // A kit has no deposit of its own and no package FAQ.
    expect(out).not.toContain('Deposit');
  });
});
