'use client';

import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { MoreHorizontal } from 'lucide-react';

export interface RowMenuItem {
  /** Stable key for React. */
  key: string;
  label: string;
  icon: React.ReactNode;
  onSelect: () => void;
  /** Destructive actions (delete/remove) are tinted and sit last. */
  danger?: boolean;
}

/**
 * The single overflow control for a standup row. It replaces the row's inline
 * action icons: one quiet kebab on hover that opens a menu of commands, so long
 * titles are never masked and new actions cost no extra width.
 *
 * It renders the `.su-row-actions` element itself, so it inherits the row's
 * hover/focus reveal — and while the menu is open it forces itself visible
 * (`is-open`) even if the pointer leaves the row.
 */
export function RowActionMenu({ items, label }: { items: RowMenuItem[]; label: string }) {
  const [open, setOpen] = useState(false);
  // The menu renders in a portal fixed to the viewport, so overflow:auto on
  // .su-col-body can't clip it — rows at the top or bottom of a column used to
  // lose part of the menu behind the column edge. These are its viewport coords.
  const [coords, setCoords] = useState<{ top?: number; bottom?: number; right: number } | null>(null);
  const ref = useRef<HTMLSpanElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const toggle = () => {
    if (open) {
      setOpen(false);
      return;
    }
    const anchor = buttonRef.current?.getBoundingClientRect();
    if (anchor) {
      // Rough menu height: ~36px per item (min-height + gap) plus padding.
      const estMenuHeight = items.length * 36 + 8;
      const spaceBelow = window.innerHeight - anchor.bottom;
      // Flip up only when there isn't room below and there's more room above.
      const openUp = spaceBelow < estMenuHeight + 8 && anchor.top > spaceBelow;
      setCoords({
        top: openUp ? undefined : anchor.bottom + 4,
        bottom: openUp ? window.innerHeight - anchor.top + 4 : undefined,
        right: window.innerWidth - anchor.right,
      });
    }
    setOpen(true);
  };

  useEffect(() => {
    if (!open) return;
    const onDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (!ref.current?.contains(target) && !menuRef.current?.contains(target)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    // A menu anchored to a row must not float away from it once something scrolls.
    // Columns scroll internally, and the browser can scroll the kebab into view right
    // after the click, so closing on any scroll made the menu un-openable in long
    // columns. Re-anchor instead, and close only when the kebab leaves the screen.
    const onScroll = (event: Event) => {
      if (menuRef.current?.contains(event.target as Node)) return;
      const anchor = buttonRef.current?.getBoundingClientRect();
      if (!anchor || anchor.bottom < 0 || anchor.top > window.innerHeight) {
        setOpen(false);
        return;
      }
      const estMenuHeight = items.length * 36 + 8;
      const spaceBelow = window.innerHeight - anchor.bottom;
      const openUp = spaceBelow < estMenuHeight + 8 && anchor.top > spaceBelow;
      setCoords({
        top: openUp ? undefined : anchor.bottom + 4,
        bottom: openUp ? window.innerHeight - anchor.top + 4 : undefined,
        right: window.innerWidth - anchor.right,
      });
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [open, items.length]);

  if (items.length === 0) return null;

  return (
    <span ref={ref} className={`su-row-actions${open ? ' is-open' : ''}`}>
      <button
        ref={buttonRef}
        type="button"
        className="su-icon-btn"
        aria-label={label}
        title={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={(event) => {
          event.stopPropagation(); // never also open the row
          toggle();
        }}
        onKeyDown={(event) => event.stopPropagation()}
      >
        <MoreHorizontal size={16} />
      </button>

      {open && coords && createPortal(
        <div
          ref={menuRef}
          className="su-menu"
          role="menu"
          onClick={(event) => event.stopPropagation()}
          // 'auto' overrides .su-menu's `top: 100%`; left in place, it squashes an upward menu off-screen.
          style={{ position: 'fixed', top: coords.top ?? 'auto', bottom: coords.bottom ?? 'auto', right: coords.right, margin: 0 }}
        >
          {items.map((item) => (
            <button
              key={item.key}
              type="button"
              role="menuitem"
              className={`su-menu-item${item.danger ? ' su-menu-item--danger' : ''}`}
              onClick={(event) => {
                event.stopPropagation();
                setOpen(false);
                item.onSelect();
              }}
              onKeyDown={(event) => event.stopPropagation()}
            >
              <span className="su-menu-item-icon" aria-hidden>
                {item.icon}
              </span>
              {item.label}
            </button>
          ))}
        </div>,
        document.body,
      )}
    </span>
  );
}
