/**
 * House style: no em dashes in anything a customer reads. The site's own copy has none; this is for text typed in the RMS
 * (promo terms, descriptions, charge reasons, staff notes, error messages). "Welcome — 5% off" becomes "Welcome, 5% off",
 * a range like "9 AM — 5 PM" becomes "9 AM to 5 PM", and one that opens a line is simply dropped.
 */
export function withoutEmDashes(text: string): string {
  if (!text.includes('—')) return text;
  return text
    .replace(/^([ \t]*)—[ \t]*/gm, '$1')
    .replace(/[ \t]*—[ \t]*$/gm, '')
    .replace(/(\d(?:[ \t]?[AaPp][Mm])?)[ \t]*—[ \t]*(?=[₱\d])(?![\d.]+%)/g, '$1 to ')
    .replace(/([,;:.!?])[ \t]*—[ \t]*/g, '$1 ')
    .replace(/[ \t]*—[ \t]*/g, ', ');
}

/** Fields of an RMS answer that are only ever read by people. Names, brands, models, colors and codes are left exactly as
 *  they are: the site sends those back and the RMS matches on them. */
const READING_FIELDS = new Set([
  'description', 'termsText', 'reason', 'reviewNote', 'note', 'label', 'offerLabel', 'error', 'message', 'tagline', 'gearbnbOffer', 'gearbnbOfferTerms',
]);

/** An RMS answer with the em dashes taken out of its reading text. */
export function cleanRmsText<T>(value: T): T {
  if (Array.isArray(value)) return value.map((v) => cleanRmsText(v)) as T;
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, v]) => [key, typeof v === 'string' ? (READING_FIELDS.has(key) ? withoutEmDashes(v) : v) : cleanRmsText(v)]),
  ) as T;
}
