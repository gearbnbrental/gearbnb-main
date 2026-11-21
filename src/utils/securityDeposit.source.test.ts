import { describe, expect, it } from 'vitest';

/**
 * The deposit tiers live only in the RMS (GET /api/customer/catalog/deposit-tiers). These tests fail if a deposit
 * amount or tier boundary is typed back into the site's source, in pesos or in centavos, so a copy can never drift from
 * what the RMS charges.
 */

// Every file that shows, explains, computes or sends the deposit, read as text the same way appRoutes.test.ts reads
// App.tsx (Vite's ?raw import).
const SOURCES = import.meta.glob<string>(
  [
    './securityDeposit.ts',
    '../context/DepositTiersContext.tsx',
    '../context/depositTiersState.ts',
    '../context/useDepositTiers.ts',
    '../components/DepositAmount.tsx',
    '../components/DepositTierText.tsx',
    '../context/RentalContext.tsx',
    '../components/checkout/PaymentBreakdown.tsx',
    '../pages/Cart.tsx',
    '../pages/PathACatalog.tsx',
    '../pages/PathBCatalog.tsx',
    '../pages/Terms.tsx',
    '../pages/TermsOfService.tsx',
    '../components/GearDetailsDialog.tsx',
    '../config/rentalFacts.ts',
    '../agentFiles.ts',
    './webMcp.ts',
    '../prerender.tsx',
  ],
  { query: '?raw', import: 'default', eager: true },
);
const DEPOSIT_FILES = Object.keys(SOURCES);

// The amounts and boundaries of the deposit ladder the RMS had when the site stopped keeping its own copy.
const PESO_AMOUNTS = /₱\s?(300|500|900|1,200|1,000|4,000|6,000)(?![\d,.])/;
const CENTAVO_AMOUNTS = /(?<![\d_])(30_?000|50_?000|90_?000|120_?000|100_?000|400_?000|600_?000|600_?001|99_?999|399_?999)(?![\d_])/;

const read = (path: string): string => SOURCES[path];

describe('no deposit amount is typed into the site', () => {
  it('reads every deposit file', () => {
    expect(DEPOSIT_FILES).toHaveLength(18);
  });

  it.each(DEPOSIT_FILES)('%s has no deposit amount or boundary in pesos or centavos', (path) => {
    const source = read(path);
    const lines = source.split('\n');
    const hits = lines
      .map((line: string, index: number) => ({ line: line.trim(), at: index + 1 }))
      .filter(({ line }) => PESO_AMOUNTS.test(line) || CENTAVO_AMOUNTS.test(line));
    expect(hits).toEqual([]);
  });

  it('the deposit rule itself contains no number except 0, 1 and 100 (the pesos-to-centavos step)', () => {
    const code = read('./securityDeposit.ts')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/.*$/gm, '')
      .replace(/(['"`])(?:\\.|(?!\1)[^\\])*\1/g, '""');
    const numbers = [...code.matchAll(/(?<![\w.])\d[\d_]*(?:\.\d+)?/g)].map((match) => match[0]);
    expect(numbers.filter((n) => !['0', '1', '100'].includes(n))).toEqual([]);
  });

  it('the deposit rule no longer exports any tier constant', async () => {
    const rule = await import('./securityDeposit');
    expect(Object.keys(rule).filter((name) => /TIERS?$|TOP_TIER|_CENTAVOS$/.test(name))).toEqual([]);
  });
});
