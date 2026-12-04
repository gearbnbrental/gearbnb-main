import { GUEST_CHECKOUT } from './features.ts';

/**
 * How a customer finds their booking again. My Bookings lives in the account menu (the customer's name at the top
 * right of every page; only a person icon on a phone), so every place that sends people there uses these same words.
 * The RMS's customer emails use the same sentence (the RMS handoff "find-my-bookings-rms.md").
 */
export const MY_BOOKINGS_STEPS = 'tap your name at the top right of the page (the person icon on a phone), then choose My Bookings';

/** Why we ask for a login on the way to checkout. With guest checkout on, it's a reason to log in, not a requirement. */
export const CHECKOUT_LOGIN_REASON = GUEST_CHECKOUT
  ? 'Log in or sign up to keep all your bookings in one place and use your saved IDs next time.'
  : 'Please log in or create an account to continue to checkout.';

export const FIND_MY_BOOKINGS = `To see your booking any time, log in, ${MY_BOOKINGS_STEPS}.`;
