import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { useAuth } from '../context/AuthContext';
import { isValidEmailFormat } from '../utils/email';

/** Supabase sends at most one of these emails a minute. */
const RESEND_WAIT_SECONDS = 60;

/**
 * "Save your booking", for a guest: their booking can only be opened in this browser until they tap a link in their
 * email, which turns the guest session into an account with the same bookings (see AuthContext.sendGuestSaveLink).
 * `sendNow` sends the first link by itself, right after booking.
 */
export default function SaveGuestBooking({ email: initialEmail, sendNow = false }: { email: string; sendNow?: boolean }) {
  const { user, sendGuestSaveLink } = useAuth();
  const [email, setEmail] = useState(initialEmail);
  const [status, setStatus] = useState<'idle' | 'sending' | 'sent'>('idle');
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [wait, setWait] = useState(0);
  const sentOnceRef = useRef(false);

  const send = useCallback(
    async (to: string) => {
      setError(null);
      setStatus('sending');
      const result = await sendGuestSaveLink(to);
      if (result.error) {
        setError(result.error);
        setStatus('idle');
        return;
      }
      setSentTo(to);
      setStatus('sent');
      setWait(RESEND_WAIT_SECONDS);
    },
    [sendGuestSaveLink],
  );

  useEffect(() => {
    if (!sendNow || sentOnceRef.current || !isValidEmailFormat(initialEmail)) return;
    sentOnceRef.current = true;
    void send(initialEmail);
  }, [sendNow, initialEmail, send]);

  useEffect(() => {
    if (wait <= 0) return;
    const timer = window.setTimeout(() => setWait((seconds) => seconds - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [wait]);

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const to = email.trim();
    if (!isValidEmailFormat(to)) setError('Enter a valid email address.');
    else void send(to);
  }

  // The link was opened in another tab of this browser.
  if (user) {
    return (
      <div role="status" className="rounded-xl border border-brand-forest/30 bg-brand-forest/5 px-4 py-3 text-sm text-ink">
        <p className="font-semibold">Your booking is saved</p>
        <p className="mt-1 text-ink-muted">It&rsquo;s in your account, {user.email}. Log in with this email to see it on any device.</p>
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-brand-forest/30 bg-brand-forest/5 px-4 py-3 text-sm text-ink">
      <p className="font-semibold">Save your booking</p>
      <p className="mt-1 text-ink-muted" aria-live="polite">
        {sentTo ? (
          <>
            We sent a link to <span className="break-words font-medium text-ink">{sentTo}</span>. Open it to see your booking on any
            phone or computer. Until then, you can only see it in this browser.
          </>
        ) : (
          <>For now, you can only see this booking in this browser. We can email you a link to open it on any phone or computer.</>
        )}
      </p>
      <form onSubmit={handleSubmit} className="mt-3 flex flex-col gap-2 sm:flex-row" noValidate>
        <input
          type="email"
          aria-label="Email address for the link"
          autoComplete="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          placeholder="you@example.com"
          className="min-w-0 flex-1 rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink shadow-sm outline-none focus:border-brand-forest focus:ring-2 focus:ring-brand-forest/20"
        />
        <button
          type="submit"
          disabled={status === 'sending' || wait > 0}
          className="rounded-lg border border-line bg-surface px-4 py-2 text-sm font-semibold text-ink shadow-sm transition-colors hover:bg-surface-strong disabled:cursor-not-allowed disabled:opacity-60"
        >
          {status === 'sending' ? 'Sending…' : wait > 0 ? `Send again in ${wait}s` : sentTo ? 'Send again' : 'Send link'}
        </button>
      </form>
      {error && (
        <p role="alert" className="mt-2 text-xs text-red-600">
          {error}
        </p>
      )}
    </div>
  );
}
