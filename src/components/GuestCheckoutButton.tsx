import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { UserIcon } from './icons';

/**
 * "Continue as a Guest", right under the Google and Facebook buttons so it shows without scrolling, only on the way to checkout. Shown only while GUEST_CHECKOUT
 * is on (the caller checks).
 */
export default function GuestCheckoutButton() {
  const navigate = useNavigate();
  const { startGuestSession } = useAuth();
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleClick() {
    setError(null);
    setStarting(true);
    const result = await startGuestSession();
    setStarting(false);
    if (result.error) setError(result.error);
    else navigate('/checkout');
  }

  return (
    <div className="-mt-2 flex w-full flex-col gap-1.5 text-center">
      <button
        type="button"
        onClick={() => void handleClick()}
        disabled={starting}
        className="flex h-11 w-full items-center justify-center gap-2.5 rounded-lg border border-line bg-surface px-4 text-sm font-semibold text-ink shadow-sm transition-colors hover:bg-surface-strong disabled:cursor-not-allowed disabled:opacity-60"
      >
        <UserIcon className="h-4.5 w-4.5 text-ink-muted" />
        {starting ? 'Please wait…' : 'Continue as a Guest'}
      </button>
      {error ? (
        <p role="alert" className="text-xs text-red-600">
          {error}
        </p>
      ) : (
        <p className="text-xs text-ink-muted">No account needed. You&rsquo;ll still upload your IDs and pay the deposit.</p>
      )}
    </div>
  );
}
