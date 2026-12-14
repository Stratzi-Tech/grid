'use client';

import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

export interface TooltipProps {
  /** Tooltip body. Plain text or a little markup (a title line plus detail). */
  content: React.ReactNode;
  /** The element the tooltip explains. Wrapped in an inline-flex span. */
  children: React.ReactNode;
  side?: 'top' | 'bottom';
  /** Max width in px. */
  maxWidth?: number;
}

const GAP = 8;
const VISUALLY_HIDDEN: React.CSSProperties = {
  position: 'absolute', width: 1, height: 1, padding: 0, margin: -1,
  overflow: 'hidden', clip: 'rect(0 0 0 0)', whiteSpace: 'nowrap', border: 0,
};

/**
 * Small dark tooltip, same look as the sidebar's collapsed-nav tooltip.
 *
 * Shows on hover and keyboard focus, hides on leave, blur or Escape. The text is
 * always in the DOM (visually hidden) and linked from the child with
 * aria-describedby, so screen readers announce it on focus. Rendered in a portal with fixed positioning so scrolling
 * or overflow-hidden containers (tables, cards) never clip it.
 */
export function Tooltip({ content, children, side = 'top', maxWidth = 240 }: TooltipProps) {
  const id = useId();
  const anchorRef = useRef<HTMLSpanElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number; side: 'top' | 'bottom' } | null>(null);

  const show = useCallback(() => {
    const rect = anchorRef.current?.getBoundingClientRect();
    if (!rect) return;
    // Flip below when there is no room above.
    const actual = side === 'top' && rect.top < 48 ? 'bottom' : side;
    setPos({
      left: rect.left + rect.width / 2,
      top: actual === 'top' ? rect.top - GAP : rect.bottom + GAP,
      side: actual,
    });
  }, [side]);
  const hide = useCallback(() => setPos(null), []);

  useEffect(() => {
    if (!pos) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') hide(); };
    window.addEventListener('keydown', onKey);
    window.addEventListener('scroll', hide, true);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', hide, true);
    };
  }, [pos, hide]);

  return (
    <>
      <span
        ref={anchorRef}
        onMouseEnter={show}
        onMouseLeave={hide}
        onFocus={show}
        onBlur={hide}
        style={{ display: 'inline-flex', alignItems: 'center' }}
      >
        {React.isValidElement<{ 'aria-describedby'?: string }>(children)
          ? React.cloneElement(children, { 'aria-describedby': id })
          : children}
        <span id={id} style={VISUALLY_HIDDEN}>{content}</span>
      </span>
      {pos && typeof document !== 'undefined' && createPortal(
        <div
          role="tooltip"
          aria-hidden
          style={{
            position: 'fixed',
            left: Math.min(Math.max(pos.left, maxWidth / 2 + 8), window.innerWidth - maxWidth / 2 - 8),
            top: pos.top,
            transform: `translate(-50%, ${pos.side === 'top' ? '-100%' : '0'})`,
            maxWidth,
            width: 'max-content',
            padding: '6px 10px',
            background: '#172B4D',
            color: '#FFFFFF',
            fontSize: 12,
            lineHeight: 1.45,
            fontWeight: 400,
            borderRadius: 6,
            boxShadow: '0 4px 12px rgba(9, 30, 66, 0.25)',
            zIndex: 10000,
            pointerEvents: 'none',
            textAlign: 'left',
            whiteSpace: 'normal',
          }}
        >
          {content}
        </div>,
        document.body,
      )}
    </>
  );
}
