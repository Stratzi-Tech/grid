'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';
import { ButtonCore } from '@/components/ui';
import { ticketsAPI } from '@/lib/api/tickets';
import { statusChipStyle } from '@/lib/statusVisual';
import { inputBaseStyle, handleInputFocus, handleInputBlur } from './styles';

interface PickerTicket {
  id: number;
  key: string;
  title: string;
  status_name?: string;
  status_color?: string | null;
  status_category?: string | null;
}

interface AddTicketsDialogProps {
  projectId: number;
  /** Tickets already in the release: not offered again. */
  existingTicketIds: Set<number>;
  onClose: () => void;
  /** Throws on failure; the dialog stays open and shows the reason. */
  onAdd: (ticketIds: number[]) => Promise<void>;
}

/** A picker finds, it does not list: the server returns this many matches at a time. */
const PAGE_SIZE = 20;

/** Epics are containers, not shippable work; the create-release picker leaves them out too. */
const RELEASABLE_TYPES = ['story', 'task', 'bug', 'campaign', 'design', 'engineering'];

/** Pick tickets from the project and add them to a release that already exists. */
export function AddTicketsDialog({ projectId, existingTicketIds, onClose, onAdd }: AddTicketsDialogProps) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<PickerTicket[]>([]);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [cursor, setCursor] = useState<string | null>(null);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !saving) onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose, saving]);

  // Matches come from the server as you type (debounced); an empty search is the most recent issues.
  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      setLoading(true);
      try {
        const page = await ticketsAPI.getTicketsPage(projectId, {
          q: query.trim() || undefined,
          types: RELEASABLE_TYPES,
          limit: PAGE_SIZE,
        });
        if (cancelled) return;
        setResults(page.items);
        setCursor(page.next_cursor);
        setTotal(page.total);
        setError(null);
      } catch (err: any) {
        if (!cancelled) setError(err.message || 'Failed to load tickets');
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    const timer = window.setTimeout(run, query ? 300 : 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [projectId, query]);

  const loadMore = async () => {
    if (!cursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const page = await ticketsAPI.getTicketsPage(projectId, {
        q: query.trim() || undefined,
        types: RELEASABLE_TYPES,
        limit: PAGE_SIZE,
        cursor,
      });
      setResults((prev) => [...prev, ...page.items]);
      setCursor(page.next_cursor);
    } catch (err: any) {
      setError(err.message || 'Failed to load more tickets');
    } finally {
      setLoadingMore(false);
    }
  };

  const toggle = (id: number) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  // Filtered here, not in the fetch, so the list stays right while the release's own tickets load.
  const candidates = results.filter((ticket) => !existingTicketIds.has(ticket.id));

  const submit = async () => {
    if (selected.size === 0 || saving) return;
    setSaving(true);
    setError(null);
    try {
      await onAdd(Array.from(selected));
      onClose();
    } catch (err: any) {
      setError(err.message || 'Could not add the tickets');
      setSaving(false);
    }
  };

  const addLabel = saving
    ? 'Adding...'
    : selected.size === 0
      ? 'Add tickets'
      : `Add ${selected.size} ${selected.size === 1 ? 'ticket' : 'tickets'}`;

  return (
    <div
      onClick={(event) => {
        if (event.target === event.currentTarget && !saving) onClose();
      }}
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(9, 30, 66, 0.54)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        // Above the release modal (1000), which this opens from.
        zIndex: 1100,
        padding: 16,
        fontFamily: 'var(--font-sans)',
      }}
    >
      <div
        role="dialog"
        aria-label="Add tickets to release"
        style={{
          backgroundColor: '#FFFFFF',
          borderRadius: 8,
          width: '100%',
          maxWidth: 560,
          maxHeight: '80vh',
          display: 'flex',
          flexDirection: 'column',
          boxShadow: '0px 8px 24px rgba(9, 30, 66, 0.2)',
        }}
      >
        <div style={{ padding: '16px 20px', borderBottom: '1px solid #DFE1E6', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <h2 style={{ margin: 0, fontSize: 16, fontWeight: 600, color: '#172B4D' }}>Add tickets to this release</h2>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            aria-label="Close"
            style={{ background: 'transparent', border: 'none', cursor: saving ? 'not-allowed' : 'pointer', color: '#42526E', display: 'flex', padding: 4 }}
          >
            <X size={16} />
          </button>
        </div>

        <div style={{ padding: '12px 20px', borderBottom: '1px solid #DFE1E6' }}>
          <div style={{ position: 'relative' }}>
            <Search size={14} color="#8993A4" style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }} />
            <input
              ref={searchRef}
              autoFocus
              type="text"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search tickets by key or title..."
              // Never disabled while searching: a disabled input drops focus mid-word.
              disabled={saving}
              style={{ ...inputBaseStyle, paddingLeft: 32, paddingRight: 32 }}
              onFocus={handleInputFocus}
              onBlur={handleInputBlur}
            />
            {query && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => {
                  setQuery('');
                  searchRef.current?.focus();
                }}
                style={{ position: 'absolute', right: 8, top: '50%', transform: 'translateY(-50%)', background: 'transparent', border: 'none', padding: 4, cursor: 'pointer', fontSize: 13, lineHeight: 1, color: '#8993A4' }}
              >
                &#10005;
              </button>
            )}
          </div>
        </div>

        <div style={{ flex: 1, minHeight: 120, overflowY: 'auto', padding: '8px 12px' }}>
          {error && (
            <div style={{ padding: '10px 12px', backgroundColor: '#FFEBE6', border: '1px solid #FFBDAD', borderRadius: 3, color: '#BF2600', margin: '4px 8px 8px', fontSize: 13 }}>
              {error}
            </div>
          )}

          {loading && results.length === 0 ? (
            <div style={{ textAlign: 'center', padding: 24, color: '#6B778C', fontSize: 13 }}>Loading tickets...</div>
          ) : candidates.length === 0 ? (
            <div style={{ textAlign: 'center', padding: 24, color: '#6B778C', fontSize: 13 }}>
              {query ? 'No matching tickets that are not already in this release.' : 'No more tickets to add.'}
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
              {candidates.map((ticket) => (
                <label
                  key={ticket.id}
                  style={{ display: 'flex', alignItems: 'center', gap: 10, padding: 8, borderRadius: 3, cursor: saving ? 'not-allowed' : 'pointer', backgroundColor: selected.has(ticket.id) ? '#DEEBFF' : 'transparent' }}
                  onMouseEnter={(e) => {
                    if (!selected.has(ticket.id)) e.currentTarget.style.backgroundColor = '#F4F5F7';
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.backgroundColor = selected.has(ticket.id) ? '#DEEBFF' : 'transparent';
                  }}
                >
                  <input
                    type="checkbox"
                    checked={selected.has(ticket.id)}
                    disabled={saving}
                    onChange={() => toggle(ticket.id)}
                    style={{ width: 14, height: 14, accentColor: '#0052CC', cursor: 'inherit' }}
                  />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 13, fontWeight: 500, color: '#172B4D' }}>{ticket.key}</div>
                    <div style={{ fontSize: 12, color: '#6B778C', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{ticket.title}</div>
                  </div>
                  {ticket.status_name && (() => {
                    // The same colours the board and the epic modal use for this status.
                    const chip = statusChipStyle({ color: ticket.status_color, name: ticket.status_name, category: ticket.status_category });
                    return (
                      <span style={{ fontSize: 11, fontWeight: 500, padding: '2px 6px', backgroundColor: chip.bg, borderRadius: 3, color: chip.fg, whiteSpace: 'nowrap' }}>
                        {ticket.status_name}
                      </span>
                    );
                  })()}
                </label>
              ))}

              {cursor && (
                <button
                  type="button"
                  onClick={loadMore}
                  disabled={loadingMore || saving}
                  style={{ marginTop: 4, padding: '6px 8px', background: 'white', border: '1px solid #DFE1E6', borderRadius: 3, fontSize: 12, fontWeight: 600, color: '#44546F', cursor: loadingMore ? 'default' : 'pointer' }}
                >
                  {loadingMore ? 'Loading...' : `Load more (${results.length} of ${total})`}
                </button>
              )}
            </div>
          )}
        </div>

        <div style={{ padding: '12px 20px', borderTop: '1px solid #DFE1E6', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <span style={{ fontSize: 13, color: '#6B778C' }}>{selected.size} selected</span>
          <div style={{ display: 'flex', gap: 8 }}>
            <ButtonCore variant="secondary" onClick={onClose} disabled={saving}>Cancel</ButtonCore>
            <ButtonCore variant="primary" onClick={submit} disabled={saving || selected.size === 0}>
              {addLabel}
            </ButtonCore>
          </div>
        </div>
      </div>
    </div>
  );
}
