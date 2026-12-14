'use client';

import React, {
  useCallback,
  useEffect,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { Calendar, ChevronLeft, ChevronRight } from 'lucide-react';
import { tokens } from '../../design-system/tokens';
import s from './DatePicker.module.css';

/* ------------------------------------------------------------------ */
/* Date helpers. Everything works on local calendar days as YYYY-MM-DD */
/* (the same format <input type="date"> used), never on UTC instants.  */
/* ------------------------------------------------------------------ */

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

function toKey(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Parse 'YYYY-MM-DD' (or the date part of an ISO string) into a local Date. */
function fromKey(key: string | null | undefined): Date | null {
  if (!key) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(key);
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isNaN(d.getTime()) ? null : d;
}

function addDays(d: Date, n: number): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
}

/** Same day-of-month n months away, clamped to the target month's last day. */
function addMonths(d: Date, n: number): Date {
  const first = new Date(d.getFullYear(), d.getMonth() + n, 1);
  const last = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  return new Date(first.getFullYear(), first.getMonth(), Math.min(d.getDate(), last));
}

/** Whole calendar days from a to b (b - a), DST-safe. */
function dayDiff(a: Date, b: Date): number {
  const ua = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate());
  const ub = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate());
  return Math.round((ub - ua) / 86_400_000);
}

function startOfToday(): Date {
  const n = new Date();
  return new Date(n.getFullYear(), n.getMonth(), n.getDate());
}

const isWeekend = (d: Date) => d.getDay() === 0 || d.getDay() === 6;

function formatDisplay(d: Date): string {
  return d.toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' });
}

function formatShort(d: Date): string {
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

type HintTone = 'neutral' | 'soon' | 'overdue';

/**
 * Short relative label for the trigger. `due` mode reads a past date as overdue;
 * `relative` mode just says how far away it is.
 */
function relativeHint(d: Date, mode: 'due' | 'relative'): { text: string; tone: HintTone } {
  const diff = dayDiff(startOfToday(), d);
  if (diff === 0) return { text: mode === 'due' ? 'Due today' : 'Today', tone: mode === 'due' ? 'soon' : 'neutral' };
  if (diff === 1) return { text: 'Tomorrow', tone: mode === 'due' ? 'soon' : 'neutral' };
  if (diff === -1 && mode === 'relative') return { text: 'Yesterday', tone: 'neutral' };
  if (diff < 0) {
    const n = -diff;
    const span = n < 14 ? `${n}d` : n < 60 ? `${Math.round(n / 7)}w` : `${Math.round(n / 30)}mo`;
    return mode === 'due'
      ? { text: `Overdue ${span}`, tone: 'overdue' }
      : { text: `${span} ago`, tone: 'neutral' };
  }
  const text = diff < 14 ? `in ${diff} days` : diff < 60 ? `in ${Math.round(diff / 7)} wks` : `in ${Math.round(diff / 30)} mo`;
  return { text, tone: mode === 'due' && diff <= 2 ? 'soon' : 'neutral' };
}

/* ------------------------------------------------------------------ */

export interface DatePickerHandle {
  /** Open the calendar (what `input.showPicker()` used to do). */
  open: () => void;
  focus: () => void;
}

export interface DatePickerProps {
  /** 'YYYY-MM-DD' or '' for no date. An ISO string is accepted; only its date part is read. */
  value: string | null | undefined;
  /** Called with 'YYYY-MM-DD', or '' when cleared. */
  onChange: (value: string) => void;
  /** Earliest selectable day, 'YYYY-MM-DD'. */
  min?: string;
  /** Latest selectable day, 'YYYY-MM-DD'. */
  max?: string;
  disabled?: boolean;
  /** Show a Clear button. Default true; set false when a date is mandatory. */
  clearable?: boolean;
  /** Relative label in the trigger: 'due' (overdue in red) or 'relative' ("in 3 days"). */
  hint?: 'due' | 'relative';
  placeholder?: string;
  /** Called after the calendar closes, however it closed. Use it where the old input saved on blur. */
  onClose?: () => void;
  /** Mirrors the native attribute so <form> validation still blocks an empty submit. */
  required?: boolean;
  name?: string;
  id?: string;
  'aria-label'?: string;
  'aria-labelledby'?: string;
  'aria-describedby'?: string;
  'aria-invalid'?: boolean;
  /** Replaces the default input-like box (border, height, padding) with the caller's class. */
  className?: string;
  style?: React.CSSProperties;
  title?: string;
  autoFocus?: boolean;
  /** Hide the calendar icon in the trigger. */
  hideIcon?: boolean;
  /** Imperative handle: `open()` / `focus()`. */
  pickerRef?: React.Ref<DatePickerHandle>;
  /** Keydown on the closed trigger; call preventDefault() to stop the default (open on Enter/Space). */
  onTriggerKeyDown?: (e: React.KeyboardEvent<HTMLButtonElement>) => void;
  /** Ref to the trigger <button>, for callers that manage focus themselves. */
  triggerRef?: React.Ref<HTMLButtonElement>;
  /** Override the trigger contents entirely (e.g. an icon-only button). */
  renderTrigger?: (args: { value: Date | null; label: string; open: boolean }) => React.ReactNode;
}

const POPOVER_GAP = 4;
const VIEWPORT_PAD = 8;
const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const cssVars = {
  '--dp-primary': tokens.colors.primary[500],
  '--dp-primary-soft': 'rgba(0, 82, 204, 0.18)',
  '--dp-primary-tint': tokens.colors.primary[50],
  '--dp-text': tokens.colors.neutral[900],
  '--dp-muted-strong': tokens.colors.neutral[700],
  '--dp-muted': tokens.colors.neutral[600],
  '--dp-faint': tokens.colors.neutral[400],
  '--dp-border': tokens.colors.neutral[300],
  '--dp-border-soft': tokens.colors.neutral[200],
  '--dp-border-strong': tokens.colors.neutral[400],
  '--dp-soft': tokens.colors.neutral[100],
  '--dp-danger': '#DE350B',
  '--dp-danger-soft': '#FFEBE6',
  '--dp-warning': '#974F0C',
  '--dp-warning-soft': '#FFF4E5',
  '--dp-shadow': tokens.shadows.lg,
} as React.CSSProperties;

function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}

/**
 * Themed replacement for `<input type="date">`.
 *
 * A button-styled trigger opens a light calendar popover rendered in a portal with
 * fixed positioning, so modals, tables and cards never clip it. Min/max
 * with greyed-out days, muted weekends, a highlighted today, Clear, and full keyboard
 * support (arrows, Home/End, PageUp/PageDown, Shift+PageUp/PageDown for years,
 * Enter/Space to pick, Escape to close, focus back on the trigger).
 */
export function DatePicker({
  value,
  onChange,
  min,
  max,
  disabled = false,
  clearable = true,
  hint,
  placeholder = 'Select date',
  onClose,
  required,
  name,
  id,
  className,
  style,
  title,
  autoFocus,
  hideIcon,
  pickerRef,
  triggerRef: externalTriggerRef,
  onTriggerKeyDown,
  renderTrigger,
  ...aria
}: DatePickerProps) {
  const dialogId = useId();
  const labelId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLTableElement>(null);

  const selected = useMemo(() => fromKey(value), [value]);
  const minDate = useMemo(() => fromKey(min), [min]);
  const maxDate = useMemo(() => fromKey(max), [max]);

  const [open, setOpen] = useState(false);
  const [focused, setFocused] = useState<Date>(() => selected ?? startOfToday());
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  // Only move DOM focus into the grid after keyboard navigation or opening,
  // not on every re-render.
  const focusGridRef = useRef(false);

  const isDisabledDay = useCallback(
    (d: Date) => (minDate !== null && dayDiff(minDate, d) < 0) || (maxDate !== null && dayDiff(d, maxDate) < 0),
    [minDate, maxDate],
  );

  const clampToRange = useCallback(
    (d: Date) => {
      if (minDate && dayDiff(minDate, d) < 0) return minDate;
      if (maxDate && dayDiff(d, maxDate) < 0) return maxDate;
      return d;
    },
    [minDate, maxDate],
  );

  const openPicker = useCallback(() => {
    if (disabled) return;
    setFocused(clampToRange(selected ?? startOfToday()));
    focusGridRef.current = true;
    setOpen(true);
  }, [disabled, selected, clampToRange]);

  const close = useCallback(
    (returnFocus: boolean) => {
      setOpen(false);
      setPos(null);
      if (returnFocus) triggerRef.current?.focus();
      onClose?.();
    },
    [onClose],
  );

  useImperativeHandle(externalTriggerRef, () => triggerRef.current as HTMLButtonElement, []);
  useImperativeHandle(pickerRef, () => ({ open: openPicker, focus: () => triggerRef.current?.focus() }), [openPicker]);

  useEffect(() => {
    if (autoFocus) triggerRef.current?.focus();
  }, [autoFocus]);

  const commit = useCallback(
    (d: Date | null) => {
      if (d && isDisabledDay(d)) return;
      const next = d ? toKey(d) : '';
      if (next !== (selected ? toKey(selected) : '')) onChange(next);
      close(true);
    },
    [isDisabledDay, onChange, close, selected],
  );

  /* ---- positioning: below the trigger, flipped above when there's no room ---- */
  const place = useCallback(() => {
    const t = triggerRef.current?.getBoundingClientRect();
    const p = popoverRef.current;
    if (!t || !p) return;
    const w = p.offsetWidth;
    const h = p.offsetHeight;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    let top = t.bottom + POPOVER_GAP;
    if (top + h > vh - VIEWPORT_PAD && t.top - POPOVER_GAP - h >= VIEWPORT_PAD) top = t.top - POPOVER_GAP - h;
    top = Math.max(VIEWPORT_PAD, Math.min(top, vh - h - VIEWPORT_PAD));
    const left = Math.max(VIEWPORT_PAD, Math.min(t.left, vw - w - VIEWPORT_PAD));
    setPos((prev) => (prev && prev.top === top && prev.left === left ? prev : { top, left }));
  }, []);

  useLayoutEffect(() => {
    if (open) place();
  }, [open, place]);

  useEffect(() => {
    if (!open) return;
    const onMove = () => place();
    window.addEventListener('resize', onMove);
    window.addEventListener('scroll', onMove, true);
    return () => {
      window.removeEventListener('resize', onMove);
      window.removeEventListener('scroll', onMove, true);
    };
  }, [open, place]);

  /* ---- outside click closes (without stealing focus) ---- */
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (popoverRef.current?.contains(target) || triggerRef.current?.contains(target)) return;
      close(false);
    };
    document.addEventListener('mousedown', onDown, true);
    return () => document.removeEventListener('mousedown', onDown, true);
  }, [open, close]);

  /* ---- keep DOM focus on the active day after keyboard moves ---- */
  useEffect(() => {
    if (!open || !pos || !focusGridRef.current) return;
    focusGridRef.current = false;
    gridRef.current?.querySelector<HTMLButtonElement>('button[tabindex="0"]')?.focus({ preventScroll: true });
  }, [open, pos, focused]);

  // Keyboard moves stop at min/max: a disabled day can't hold DOM focus.
  const moveFocus = (d: Date) => {
    focusGridRef.current = true;
    setFocused(clampToRange(d));
  };

  const onGridKeyDown = (e: React.KeyboardEvent) => {
    let next: Date | null = null;
    switch (e.key) {
      case 'ArrowLeft': next = addDays(focused, -1); break;
      case 'ArrowRight': next = addDays(focused, 1); break;
      case 'ArrowUp': next = addDays(focused, -7); break;
      case 'ArrowDown': next = addDays(focused, 7); break;
      case 'Home': next = addDays(focused, -focused.getDay()); break;
      case 'End': next = addDays(focused, 6 - focused.getDay()); break;
      case 'PageUp': next = addMonths(focused, e.shiftKey ? -12 : -1); break;
      case 'PageDown': next = addMonths(focused, e.shiftKey ? 12 : 1); break;
      case 'Enter':
      case ' ':
        e.preventDefault();
        commit(focused);
        return;
      default:
        return;
    }
    e.preventDefault();
    moveFocus(next);
  };

  const onPopoverKeyDown = (e: React.KeyboardEvent) => {
    // React bubbles portal events up the component tree: keep Enter/arrows from
    // reaching a surrounding form or list's own key handlers.
    e.stopPropagation();
    if (e.key === 'Escape') {
      e.preventDefault();
      // Stop a surrounding modal from also closing on the same Escape.
      e.nativeEvent.stopImmediatePropagation();
      close(true);
    }
  };

  // Tabbing out of the popover closes it.
  const onPopoverBlur = (e: React.FocusEvent) => {
    const next = e.relatedTarget as Node | null;
    if (!next) return; // focus went to the page body (e.g. click on non-focusable) — mousedown handles it
    if (popoverRef.current?.contains(next) || triggerRef.current?.contains(next)) return;
    close(false);
  };

  /* ---- month grid ---- */
  const viewYear = focused.getFullYear();
  const viewMonth = focused.getMonth();
  const today = startOfToday();
  const weeks = useMemo(() => {
    const first = new Date(viewYear, viewMonth, 1);
    const start = addDays(first, -first.getDay());
    return Array.from({ length: 6 }, (_, w) => Array.from({ length: 7 }, (_, i) => addDays(start, w * 7 + i)));
  }, [viewYear, viewMonth]);

  const monthLabel = new Date(viewYear, viewMonth, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  const prevDisabled = minDate !== null && dayDiff(minDate, new Date(viewYear, viewMonth, 0)) < 0;
  const nextDisabled = maxDate !== null && dayDiff(new Date(viewYear, viewMonth + 1, 1), maxDate) < 0;

  const goMonth = (delta: number) => setFocused((f) => clampToRange(addMonths(f, delta)));

  const label = selected ? formatDisplay(selected) : '';
  const hintInfo = selected && hint ? relativeHint(selected, hint) : null;
  const selectedKey = selected ? toKey(selected) : '';
  const todayAllowed = !isDisabledDay(today);

  // A <label htmlFor={id}> or aria-labelledby names the trigger; only fall back to
  // a generic name when nothing else does.
  const triggerLabel = aria['aria-label'] ?? (aria['aria-labelledby'] || id ? undefined : 'Date');

  return (
    <>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        title={title}
        disabled={disabled}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? dialogId : undefined}
        aria-label={triggerLabel ? (label ? `${triggerLabel}, ${label}` : triggerLabel) : undefined}
        aria-labelledby={aria['aria-labelledby']}
        aria-describedby={aria['aria-describedby']}
        data-invalid={aria['aria-invalid'] || undefined}
        className={cx(s.trigger, !className && s.triggerBox, className, open && s.triggerOpen)}
        style={{ ...cssVars, ...style }}
        onClick={() => (open ? close(false) : openPicker())}
        onKeyDown={(e) => {
          if (!open) onTriggerKeyDown?.(e);
          if (e.defaultPrevented) return;
          if (!open && (e.key === 'ArrowDown' || (e.altKey && e.key === 'ArrowDown'))) {
            e.preventDefault();
            openPicker();
          }
          if ((e.key === 'Backspace' || e.key === 'Delete') && clearable && selected && !open) {
            e.preventDefault();
            onChange('');
            onClose?.();
          }
        }}
      >
        {renderTrigger ? (
          renderTrigger({ value: selected, label, open })
        ) : (
          <>
            {!hideIcon && <Calendar size={15} className={s.triggerIcon} aria-hidden />}
            <span className={cx(s.triggerValue, !label && s.placeholder)}>{label || placeholder}</span>
            {hintInfo && (
              <span
                className={cx(s.hint, hintInfo.tone === 'overdue' && s.hintOverdue, hintInfo.tone === 'soon' && s.hintSoon)}
              >
                {hintInfo.text}
              </span>
            )}
          </>
        )}
      </button>

      {(required || name) && (
        <input
          className={s.validationProxy}
          tabIndex={-1}
          aria-hidden
          name={name}
          required={required}
          disabled={disabled}
          value={selectedKey}
          onChange={() => {}}
          onFocus={() => triggerRef.current?.focus()}
        />
      )}

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={popoverRef}
            id={dialogId}
            role="dialog"
            aria-modal="false"
            aria-labelledby={labelId}
            className={s.popover}
            style={{
              ...cssVars,
              top: pos?.top ?? -9999,
              left: pos?.left ?? -9999,
              visibility: pos ? 'visible' : 'hidden',
            }}
            onKeyDown={onPopoverKeyDown}
            onBlur={onPopoverBlur}
            // The popover lives in a portal, outside its caller's DOM. Stop pointer
            // events here (React's portal listener sits on <body>) so a parent's
            // document-level "click outside closes me" handler doesn't fire.
            onPointerDown={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
            onTouchStart={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
          >
            <div className={s.calendar}>
              <div className={s.header}>
                <button
                  type="button"
                  className={s.navBtn}
                  onClick={() => goMonth(-1)}
                  disabled={prevDisabled}
                  aria-label="Previous month"
                  title="Previous month (PageUp)"
                >
                  <ChevronLeft size={16} />
                </button>
                <span id={labelId} className={s.monthLabel} aria-live="polite">
                  {monthLabel}
                </span>
                <button
                  type="button"
                  className={s.navBtn}
                  onClick={() => goMonth(1)}
                  disabled={nextDisabled}
                  aria-label="Next month"
                  title="Next month (PageDown)"
                >
                  <ChevronRight size={16} />
                </button>
              </div>

              <table ref={gridRef} role="grid" aria-labelledby={labelId} className={s.grid} onKeyDown={onGridKeyDown}>
                <thead>
                  <tr>
                    {WEEKDAYS.map((w, i) => (
                      <th
                        key={w}
                        scope="col"
                        abbr={WEEKDAY_NAMES[i]}
                        className={cx(s.weekday, (i === 0 || i === 6) && s.weekendHead)}
                      >
                        {w}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {weeks.map((week) => (
                    <tr key={toKey(week[0])}>
                      {week.map((d) => {
                        const key = toKey(d);
                        const isSel = key === selectedKey;
                        const isToday = dayDiff(today, d) === 0;
                        const isFocus = dayDiff(focused, d) === 0;
                        const off = isDisabledDay(d);
                        const outside = d.getMonth() !== viewMonth;
                        return (
                          <td key={key} role="gridcell" aria-selected={isSel} className={s.cell}>
                            <button
                              type="button"
                              tabIndex={isFocus ? 0 : -1}
                              disabled={off}
                              aria-current={isToday ? 'date' : undefined}
                              aria-label={d.toLocaleDateString(undefined, {
                                weekday: 'long',
                                day: 'numeric',
                                month: 'long',
                                year: 'numeric',
                              })}
                              className={cx(
                                s.day,
                                isWeekend(d) && s.weekend,
                                outside && s.outside,
                                isToday && s.today,
                                isSel && s.selected,
                              )}
                              onClick={() => commit(d)}
                              onFocus={() => !isFocus && setFocused(d)}
                            >
                              {d.getDate()}
                            </button>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>

              <div className={s.footer}>
                {clearable ? (
                  <button
                    type="button"
                    className={cx(s.linkBtn, s.clearBtn)}
                    onClick={() => commit(null)}
                    disabled={!selected}
                  >
                    Clear
                  </button>
                ) : (
                  <span className={s.footerHint}>{minDate ? `From ${formatShort(minDate)}` : ''}</span>
                )}
                <button
                  type="button"
                  className={s.linkBtn}
                  onClick={() => (todayAllowed ? commit(today) : moveFocus(clampToRange(today)))}
                >
                  Today
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
