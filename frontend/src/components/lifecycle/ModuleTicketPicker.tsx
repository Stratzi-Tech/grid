'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Plus, Search } from 'lucide-react';
import type { StageModuleTicket } from '@/lib/api/lifecycle';
import { ButtonCore } from '@/components/ui';
import { C, CATEGORY_STYLE, RADIUS, space } from './tokens';

interface Props {
  moduleName: string;
  /** Tickets already on this module, so they are not offered again. */
  linkedIds: number[];
  disabled: boolean;
  onSearch: (query: string, signal: AbortSignal) => Promise<StageModuleTicket[]>;
  onPick: (ticketId: number) => Promise<boolean>;
}

/**
 * Finds a ticket on this project and links it to a module. Stays open after a pick,
 * so several can be added in a row; Escape closes it without closing the sidebar.
 */
export function ModuleTicketPicker({ moduleName, linkedIds, disabled, onSearch, onPick }: Props) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<StageModuleTicket[]>([]);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  // The parent hands in a fresh function every render; the search must not restart because of that.
  const inputRef = useRef<HTMLInputElement>(null);
  const searchRef = useRef(onSearch);
  searchRef.current = onSearch;

  // Searches as you type, a moment after you stop, and drops an answer that was overtaken.
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setLoading(true);
      setFailed(false);
      try {
        const found = await searchRef.current(query, controller.signal);
        if (!controller.signal.aborted) setResults(found);
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, query ? 250 : 0);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [open, query]);

  const close = React.useCallback(() => {
    setOpen(false);
    setQuery('');
  }, []);

  // While it is open, Escape closes the picker and goes no further: the sidebar stays. This is
  // listened for on the document because after a pick the clicked row is gone and focus with it.
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      close();
    };
    document.addEventListener('keydown', onKeyDown, true);
    return () => document.removeEventListener('keydown', onKeyDown, true);
  }, [open, close]);

  const pick = async (ticketId: number) => {
    await onPick(ticketId);
    // The row just chosen is gone from the list; keep typing where you were.
    inputRef.current?.focus();
  };

  const choices = results.filter((ticket) => !linkedIds.includes(ticket.id));

  if (!open) {
    return (
      <ButtonCore variant="ghost" size="sm" disabled={disabled} leftIcon={<Plus size={14} aria-hidden />} onClick={() => setOpen(true)}>
        Add ticket
      </ButtonCore>
    );
  }

  return (
    <div
      style={{ border: `1px solid ${C.border}`, borderRadius: RADIUS.lg, padding: space(1), display: 'flex', flexDirection: 'column', gap: space(1) }}
    >
      <div style={{ position: 'relative' }}>
        <Search size={14} aria-hidden style={{ position: 'absolute', left: 10, top: '50%', marginTop: -7, color: C.textMuted, pointerEvents: 'none' }} />
        <input
          ref={inputRef}
          className="lc-input"
          style={{ paddingLeft: 30, height: 34 }}
          value={query}
          autoFocus
          placeholder="Search tickets by key or title"
          aria-label={`Find a ticket for ${moduleName}`}
          onChange={(event) => setQuery(event.target.value)}
        />
      </div>

      <ul role="listbox" aria-label="Tickets" style={{ listStyle: 'none', margin: 0, padding: 0, maxHeight: 200, overflowY: 'auto' }}>
        {choices.map((ticket) => {
          const dot = CATEGORY_STYLE[ticket.category]?.dot ?? C.textMuted;
          return (
            <li key={ticket.id}>
              <button
                type="button"
                role="option"
                aria-selected={false}
                disabled={disabled}
                className="lc-menu-item"
                style={{ width: '100%', height: 'auto', minHeight: 34, padding: '6px 8px', display: 'flex', alignItems: 'center', gap: 8, textAlign: 'left' }}
                onClick={() => pick(ticket.id)}
              >
                <span aria-hidden style={{ width: 8, height: 8, borderRadius: '50%', background: dot, flexShrink: 0 }} />
                <span style={{ fontWeight: 700, fontSize: 12, color: C.textSubtle, flexShrink: 0 }}>{ticket.key}</span>
                <span style={{ fontSize: 13, color: C.text, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{ticket.title}</span>
              </button>
            </li>
          );
        })}
        {!loading && !failed && choices.length === 0 && (
          <li style={{ padding: '8px', fontSize: 13, color: C.textMuted }}>
            {query ? 'No tickets match.' : 'No more tickets to add.'}
          </li>
        )}
        {failed && <li role="alert" style={{ padding: '8px', fontSize: 13, color: C.danger }}>Couldn&apos;t load tickets. Try again.</li>}
      </ul>

      <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
        <ButtonCore variant="secondary" size="sm" onClick={close}>Done</ButtonCore>
      </div>
    </div>
  );
}
