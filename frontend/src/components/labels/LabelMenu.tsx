'use client';

import React, { useMemo, useState } from 'react';
import { Check, Pencil, Plus, Trash2 } from 'lucide-react';
import { tokens } from '../../design-system/tokens';
import { Label, labelsAPI } from '../../lib/api/settings';
import { labelChipColors } from '../../lib/labelColors';
import { useProjectContext } from '../../hooks/useProjectContext';

/** Light shades only, so the dark label text always stays readable. */
export const PASTEL_LABEL_COLORS = [
  '#FECACA', '#FED7AA', '#FDE68A', '#D9F99D', '#A7F3D0', '#99F6E4',
  '#A5F3FC', '#BFDBFE', '#C7D2FE', '#DDD6FE', '#F5D0FE', '#FBCFE8',
];

export const randomLabelColor = () =>
  PASTEL_LABEL_COLORS[Math.floor(Math.random() * PASTEL_LABEL_COLORS.length)];

interface LabelMenuProps {
  projectId: number;
  labels: Label[];
  selectedIds: number[];
  onToggle: (id: number) => void;
  /** Called after a label is created so the caller can add it to its list and select it. */
  onCreated: (label: Label) => void;
  onUpdated: (label: Label) => void;
  onDeleted: (id: number) => void;
  /** Called after a label is picked or created, so the host can close the menu. */
  onDone?: () => void;
  closeOnSelect?: boolean;
}

const iconBtn: React.CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  width: 24,
  height: 24,
  border: 'none',
  borderRadius: 4,
  background: 'transparent',
  cursor: 'pointer',
  color: '#6B778C',
  flexShrink: 0,
};

function Chip({ name, color }: { name: string; color: string }) {
  const { bg, fg } = labelChipColors({ color });
  return (
    <span
      style={{
        backgroundColor: bg,
        color: fg,
        fontSize: 12,
        fontWeight: 600,
        padding: '2px 8px',
        borderRadius: 10,
        maxWidth: '100%',
        overflow: 'hidden',
        textOverflow: 'ellipsis',
        whiteSpace: 'nowrap',
      }}
    >
      {name}
    </span>
  );
}

/**
 * Searchable label list with create-on-the-fly and per-row edit/delete. Shared by the
 * ticket detail rail and the create-issue modal so label management lives where labels
 * are picked, not on a separate settings page.
 */
export function LabelMenu({ projectId, labels, selectedIds, onToggle, onCreated, onUpdated, onDeleted, onDone, closeOnSelect = true }: LabelMenuProps) {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const listId = React.useId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editName, setEditName] = useState('');
  const [editColor, setEditColor] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [hoverId, setHoverId] = useState<number | null>(null);

  // The API only lets project admins delete a label (it strips it from every ticket),
  // so don't offer the button to anyone else.
  const { projects } = useProjectContext();
  const canDelete = projects.find((p) => p.id === projectId)?.my_role === 'admin';

  const trimmed = query.trim();
  const filtered = useMemo(
    () => labels.filter((l) => l.name.toLowerCase().includes(trimmed.toLowerCase())),
    [labels, trimmed],
  );
  const exactMatch = labels.some((l) => l.name.toLowerCase() === trimmed.toLowerCase());

  const run = async (fn: () => Promise<void>, fallback: string) => {
    try {
      setBusy(true);
      setError(null);
      await fn();
    } catch (err) {
      setError(err instanceof Error ? err.message : fallback);
    } finally {
      setBusy(false);
    }
  };

  const create = () =>
    run(async () => {
      const created = await labelsAPI.createLabel(projectId, { name: trimmed, color: randomLabelColor() });
      onCreated(created);
      setQuery('');
      if (closeOnSelect) onDone?.();
    }, 'Failed to create label');

  const saveEdit = (label: Label) =>
    run(async () => {
      const name = editName.trim();
      if (!name) return;
      const updated = await labelsAPI.updateLabel(projectId, label.id, { name, color: editColor });
      onUpdated(updated);
      setEditingId(null);
      onDone?.();
    }, 'Failed to update label');

  // Picking a swatch saves the colour straight away (name edits still use Save).
  const saveColor = (label: Label, color: string) => {
    if (color === editColor || busy) return;
    const previous = editColor;
    setEditColor(color);
    run(async () => {
      try {
        const updated = await labelsAPI.updateLabel(projectId, label.id, { name: label.name, color });
        onUpdated(updated);
        setEditingId(null);
        onDone?.();
      } catch (err) {
        setEditColor(previous);
        throw err;
      }
    }, 'Failed to update label color');
  };

  const remove = (label: Label) =>
    run(async () => {
      await labelsAPI.deleteLabel(projectId, label.id);
      onDeleted(label.id);
      setConfirmDeleteId(null);
    }, 'Failed to delete label');

  return (
    <div style={{ fontFamily: tokens.fontFamily.sans }} onMouseDown={(e) => e.stopPropagation()}>
      <div style={{ padding: 8, borderBottom: '1px solid rgba(0,0,0,0.06)' }}>
        <input
          autoFocus
          type="text"
          value={query}
          maxLength={30}
          placeholder="Search or create a label…"
          role="combobox"
          aria-label="Search labels"
          aria-controls={listId}
          aria-expanded="true"
          aria-activedescendant={filtered[activeIndex] ? `${listId}-${filtered[activeIndex].id}` : undefined}
          onChange={(e) => {
            setQuery(e.target.value);
            setActiveIndex(0);
            setError(null);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault();
              setActiveIndex(index => Math.max(0, Math.min(filtered.length - 1, index + (e.key === 'ArrowDown' ? 1 : -1))));
            }
            if (e.key === 'Enter' && !busy) {
              e.preventDefault();
              const choice = filtered[activeIndex];
              if (choice) { onToggle(choice.id); if (closeOnSelect) onDone?.(); }
              else if (trimmed && !exactMatch) create();
            }
          }}
          onFocus={(e) => (e.currentTarget.style.borderColor = tokens.colors.primary[500])}
          onBlur={(e) => (e.currentTarget.style.borderColor = 'rgba(0,0,0,0.12)')}
          style={{
            width: '100%',
            boxSizing: 'border-box',
            padding: '6px 10px',
            border: '1px solid rgba(0,0,0,0.12)',
            borderRadius: 6,
            fontSize: 13,
            fontFamily: 'inherit',
            outline: 'none',
          }}
        />
      </div>

      {error && <div style={{ padding: '6px 12px', fontSize: 12, color: tokens.colors.error[500] }}>{error}</div>}

      <div role="listbox" aria-label="Labels" aria-multiselectable="true" id={listId} style={{ maxHeight: 240, overflowY: 'auto' }}>
      {filtered.map((label, index) => {
        const selected = selectedIds.includes(label.id);

        if (editingId === label.id) {
          return (
            <div key={label.id} style={{ padding: 10, display: 'flex', flexDirection: 'column', gap: 8, background: '#F9FAFB' }}>
              <input
                autoFocus
                value={editName}
                maxLength={30}
                disabled={busy}
                onChange={(e) => setEditName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') saveEdit(label);
                  if (e.key === 'Escape') setEditingId(null);
                }}
                style={{
                  padding: '5px 8px',
                  border: '1px solid rgba(0,0,0,0.12)',
                  borderRadius: 6,
                  fontSize: 13,
                  fontFamily: 'inherit',
                  outline: 'none',
                }}
              />
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {PASTEL_LABEL_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    aria-label={`Color ${c}`}
                    onClick={() => saveColor(label, c)}
                    disabled={busy}
                    style={{
                      opacity: busy && editColor !== c ? 0.5 : 1,
                      width: 20,
                      height: 20,
                      borderRadius: '50%',
                      background: c,
                      cursor: busy ? 'default' : 'pointer',
                      border: editColor === c ? `2px solid ${tokens.colors.primary[500]}` : '1px solid rgba(0,0,0,0.12)',
                      padding: 0,
                    }}
                  />
                ))}
              </div>
              <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end', alignItems: 'center' }}>
                {busy && <span style={{ marginRight: 'auto', fontSize: 12, color: '#6B7280' }}>Saving...</span>}
                <button type="button" disabled={busy} onClick={() => setEditingId(null)} style={{ ...iconBtn, width: 'auto', padding: '0 8px', fontSize: 12 }}>
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={busy || !editName.trim()}
                  onClick={() => saveEdit(label)}
                  style={{ ...iconBtn, width: 'auto', padding: '0 10px', fontSize: 12, background: tokens.colors.primary[500], color: '#fff' }}
                >
                  {busy ? 'Saving...' : 'Save'}
                </button>
              </div>
            </div>
          );
        }

        if (confirmDeleteId === label.id) {
          return (
            <div key={label.id} style={{ padding: '8px 12px', background: '#FEF2F2', fontSize: 12.5 }}>
              <div style={{ marginBottom: 6, color: '#991B1B' }}>
                Delete “{label.name}”? It’s removed from every ticket.
              </div>
              <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
                <button type="button" onClick={() => setConfirmDeleteId(null)} style={{ ...iconBtn, width: 'auto', padding: '0 8px', fontSize: 12 }}>
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => remove(label)}
                  style={{ ...iconBtn, width: 'auto', padding: '0 10px', fontSize: 12, background: '#DC2626', color: '#fff' }}
                >
                  Delete
                </button>
              </div>
            </div>
          );
        }

        return (
          <div
            key={label.id}
            role="option"
            id={`${listId}-${label.id}`}
            aria-selected={selected}
            onClick={() => {
              if (busy) return;
              onToggle(label.id);
              if (closeOnSelect) onDone?.();
            }}
            onMouseEnter={() => setHoverId(label.id)}
            onMouseLeave={() => setHoverId(null)}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              padding: '6px 10px',
              cursor: 'pointer',
              background: index === activeIndex || hoverId === label.id ? '#F3F6FB' : 'transparent',
            }}
          >
            <span style={{ width: 14, display: 'inline-flex', flexShrink: 0 }}>
              {selected && <Check size={14} />}
            </span>
            <span style={{ flex: 1, minWidth: 0, display: 'flex' }}>
              <Chip name={label.name} color={label.color} />
            </span>
            <span style={{ display: 'inline-flex', opacity: hoverId === label.id ? 1 : 0, transition: 'opacity 0.1s' }}>
              <button
                type="button"
                title="Edit label"
                aria-label={`Edit label ${label.name}`}
                style={iconBtn}
                onClick={(e) => {
                  e.stopPropagation();
                  setEditingId(label.id);
                  setEditName(label.name);
                  setEditColor(label.color);
                  setError(null);
                }}
              >
                <Pencil size={13} />
              </button>
              {canDelete && (
                <button
                  type="button"
                  title="Delete label"
                  aria-label={`Delete label ${label.name}`}
                  style={{ ...iconBtn, color: '#DC2626' }}
                  onClick={(e) => {
                    e.stopPropagation();
                    setConfirmDeleteId(label.id);
                    setError(null);
                  }}
                >
                  <Trash2 size={13} />
                </button>
              )}
            </span>
          </div>
        );
      })}

      </div>
      {trimmed && !exactMatch && (
        <div
          onClick={() => !busy && create()}
          onMouseEnter={(e) => (e.currentTarget.style.background = 'rgba(248,250,252,0.9)')}
          onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            padding: '8px 10px',
            cursor: 'pointer',
            fontSize: 13,
            color: tokens.colors.primary[600],
            borderTop: filtered.length ? '1px solid rgba(0,0,0,0.06)' : 'none',
          }}
        >
          <Plus size={14} />
          <span>
            Create “<strong>{trimmed}</strong>”
          </span>
        </div>
      )}

      {!trimmed && labels.length === 0 && (
        <div style={{ padding: '10px 12px', fontSize: 13, color: '#6B778C' }}>
          No labels yet — type a name above to create one.
        </div>
      )}
      {!closeOnSelect && <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderTop: '1px solid #ebecf0', padding: '9px 12px', fontSize: 11, color: '#7a869a' }}><span>{selectedIds.length} selected</span><button type="button" onClick={onDone} style={{ border: 0, background: '#edf3ff', color: '#0052cc', borderRadius: 5, padding: '5px 10px', cursor: 'pointer', fontSize: 12 }}>Done</button></div>}
    </div>
  );
}
