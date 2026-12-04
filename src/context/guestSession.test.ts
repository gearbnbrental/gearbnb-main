import type { User } from '@supabase/supabase-js';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../supabase', () => ({ supabase: {} }));
const { guestSaveLinkError, guestSessionError, splitSessionUser } = await import('./AuthContext');

const account = { id: 'a1', email: 'ana@example.com', is_anonymous: false } as User;
const guest = { id: 'g1', is_anonymous: true } as User;

describe('a guest is never an account', () => {
  it('keeps a guest session apart from a signed-in one', () => {
    expect(splitSessionUser(account, true)).toEqual({ user: account, guest: null });
    expect(splitSessionUser(guest, true)).toEqual({ user: null, guest });
    expect(splitSessionUser(null, true)).toEqual({ user: null, guest: null });
  });

  it('treats older sessions without the flag as accounts', () => {
    const older = { id: 'a2', email: 'b@example.com' } as User;
    expect(splitSessionUser(older, true)).toEqual({ user: older, guest: null });
  });

  it('ignores guest sessions while guest checkout is off', () => {
    expect(splitSessionUser(guest, false)).toEqual({ user: null, guest: null });
    expect(splitSessionUser(account, false)).toEqual({ user: account, guest: null });
  });
});

describe('guest messages', () => {
  it('always offers logging in when a guest session cannot start', () => {
    for (const message of ['Anonymous sign-ins are disabled', 'Request rate limit reached', '']) expect(guestSessionError(message)).toMatch(/log in/);
  });

  it('never says outright that an email has an account', () => {
    const message = guestSaveLinkError('A user with this email address has already been registered');
    expect(message).toMatch(/If you already have/);
  });

  it('explains waiting and wrong addresses', () => {
    expect(guestSaveLinkError('For security purposes, you can only request this after 37 seconds.')).toContain('37 seconds');
    expect(guestSaveLinkError('Unable to validate email address: invalid format')).toBe('Enter a valid email address.');
  });
});
