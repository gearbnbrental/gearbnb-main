import { useEffect, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { PROMO_COPY } from '../../config/promoCopy';

/**
 * The dialog the promo terms and the voucher list share. Rendered at the end of <body> (a portal), because it can be
 * opened from a bar whose backdrop blur would make a `fixed` child position itself against the bar instead of the
 * screen. Height is capped to the screen and only the content scrolls; the title and Close button always stay visible.
 * Phones get a sheet from the bottom (easy to reach and scroll with a thumb); wider screens a centred box.
 */
export default function PromoDialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') onClose();
    }
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  // The page behind stays put while it's open, so a scroll gesture moves the content, never the page underneath.
  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, []);

  return createPortal(
    <div className="fixed inset-0 z-[70] flex items-end justify-center bg-black/50 sm:items-center sm:p-4" onClick={onClose} role="presentation">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="promo-dialog-title"
        className="flex max-h-[85dvh] w-full flex-col overflow-hidden rounded-t-2xl bg-surface text-left shadow-xl sm:max-h-[80vh] sm:max-w-lg sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id="promo-dialog-title" className="shrink-0 border-b border-line px-5 py-4 font-serif text-lg font-semibold text-ink">
          {title}
        </h2>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4">{children}</div>
        <div className="shrink-0 border-t border-line px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <button
            type="button"
            autoFocus
            onClick={onClose}
            className="w-full rounded-lg bg-brand-forest px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-brand-forest-dark sm:ml-auto sm:block sm:w-auto"
          >
            {PROMO_COPY.termsClose}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
