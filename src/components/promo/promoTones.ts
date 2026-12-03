import type { PromoTone } from '../../utils/promoMarketing';

/**
 * One colour per kind of promo, the same on every screen, so customers can tell at a glance which offer is which:
 * gold = packages, green = Build Your Own gear, navy = both.
 */
export const PROMO_TONE_SOLID: Record<PromoTone, string> = {
  packages: 'bg-promo-gold text-ink',
  gear: 'bg-brand-forest text-white',
  all: 'bg-brand-navy text-white',
};

/** Light version, for notes and bars that sit beside other text. */
export const PROMO_TONE_SOFT: Record<PromoTone, string> = {
  packages: 'bg-promo-gold/20 text-ink',
  gear: 'bg-brand-forest/10 text-accent',
  all: 'bg-brand-navy/10 text-brand-navy',
};
