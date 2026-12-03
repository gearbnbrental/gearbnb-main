import type { MouseEvent } from 'react';

// The padding gives a comfortable tap area without drawing a box.
const LINK = 'self-start py-1 text-sm font-medium text-accent underline underline-offset-2';

/**
 * "View Gear Details" / "View Package Details" on the catalog cards: a plain text link, kept quiet on purpose (no box,
 * arrow or heavy underline) but at a readable size, because customers were missing the old 11px one.
 *
 * With `href` it's a real link to the product's own address (crawlers follow it, and it can open in a new tab); a plain
 * click opens the details over the page without reloading.
 */
export default function ViewDetailsLink({
  kind,
  name,
  href,
  onOpen,
}: {
  /** Add-ons count as gear. */
  kind: 'gear' | 'package';
  /** What the details are for, read out by screen readers: "View Gear Details: Camping Chair". */
  name: string;
  href?: string;
  onOpen: () => void;
}) {
  const label = (
    <>
      {kind === 'package' ? 'View Package Details' : 'View Gear Details'}
      <span className="sr-only">: {name}</span>
    </>
  );
  if (!href) {
    return (
      <button type="button" onClick={onOpen} className={LINK}>
        {label}
      </button>
    );
  }
  return (
    <a
      href={href}
      onClick={(event: MouseEvent) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
        event.preventDefault();
        onOpen();
      }}
      className={LINK}
    >
      {label}
    </a>
  );
}
