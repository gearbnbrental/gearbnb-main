import { describe, expect, it } from 'vitest';
import { cleanRmsText, withoutEmDashes } from './emDash';

describe('withoutEmDashes', () => {
  it.each([
    ['Welcome to GearBnB — 5% Off', 'Welcome to GearBnB, 5% Off'],
    ['Torn fabric—seat only', 'Torn fabric, seat only'],
    ['9 AM — 5 PM, 2 — 4 people', '9 AM to 5 PM, 2 to 4 people'],
    ['— First point\n— Second point', 'First point\nSecond point'],
    ['Ready. — Enjoy', 'Ready. Enjoy'],
    ['Pegs - ropes, 2–3 people', 'Pegs - ropes, 2–3 people'],
  ])('%s', (from, to) => expect(withoutEmDashes(from)).toBe(to));

  it('cleans reading text only, at any depth', () => {
    expect(cleanRmsText({ promos: [{ termsText: 'A — B', scopeKeys: ['TENT'] }], name: 'X — Y', model: 'M — 1', n: 2, none: null })).toEqual({
      promos: [{ termsText: 'A, B', scopeKeys: ['TENT'] }], name: 'X — Y', model: 'M — 1', n: 2, none: null,
    });
  });
});

describe("the site's own copy", () => {
  const sources = import.meta.glob<string>('/src/**/*.{ts,tsx}', { query: '?raw', import: 'default', eager: true });

  it('has no em dash outside code comments', () => {
    expect(Object.keys(sources).length).toBeGreaterThan(100);
    const found = Object.entries(sources)
      .filter(([file]) => !/\.test\.tsx?$/.test(file) && !file.endsWith('/emDash.ts'))
      .flatMap(([file, source]) => {
        const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1');
        // A pattern that reads em dashes out of names ("[-–—]") is fine; text shown to people isn't.
        return code.split('\n').filter((l) => l.replace(/\[-–—\]/g, '').includes('—')).map((l) => `${file}: ${l.trim()}`);
      });
    expect(found).toEqual([]);
  });
});
