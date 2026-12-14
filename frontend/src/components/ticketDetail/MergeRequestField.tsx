import React, { useEffect, useRef, useState } from 'react';
import { normalizeUrl, isValidHttpUrl } from './utils';

interface Props {
  value: string;
  savedValue: string;
  editable: boolean;
  error: string | null;
  onChange: (value: string) => void;
  onError: (error: string | null) => void;
  onSave: (value: string) => void;
}

/** Links open on a single click; a double-click edits without navigating away. */
export function MergeRequestField({ value, savedValue, editable, error, onChange, onError, onSave }: Props) {
  const [editing, setEditing] = useState(false);
  const navigation = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancelled = useRef(false);
  const clearNavigation = () => { if (navigation.current) clearTimeout(navigation.current); navigation.current = null; };
  useEffect(() => () => { if (navigation.current) clearTimeout(navigation.current); }, []);
  const edit = () => { clearNavigation(); cancelled.current = false; setEditing(true); };
  const save = () => {
    if (cancelled.current) return;
    const trimmed = value.trim();
    if (trimmed && !isValidHttpUrl(trimmed)) {
      onError('Enter a valid merge request URL.');
      return;
    }
    onError(null);
    if (trimmed !== savedValue) onSave(trimmed ? normalizeUrl(trimmed) : '');
    setEditing(false);
  };
  if (editing && editable) return (
    <div>
      <input data-ticket-field-editor autoFocus aria-label="Merge request URL" value={value} onChange={event => { onChange(event.target.value); onError(null); }} onBlur={save} onKeyDown={event => {
        if (event.key === 'Enter') { event.preventDefault(); event.stopPropagation(); event.currentTarget.blur(); }
        if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); cancelled.current = true; onChange(savedValue); onError(null); setEditing(false); }
      }} placeholder="https://gitlab.com/…" className="td-ghost" style={{ width: '100%', minWidth: 0, boxSizing: 'border-box', padding: '6px 8px', border: '1px solid #b3d4ff', borderRadius: 4, font: 'inherit', fontSize: 'var(--text-body)', color: '#172b4d' }} />
      {error && <p role="alert" style={{ margin: '4px 0 0', color: '#bf2600', fontSize: 'var(--text-caption)' }}>{error}</p>}
    </div>
  );
  if (!value.trim()) return editable ? (
    <button type="button" onClick={edit} style={{ border: 0, background: 'transparent', padding: '6px 8px', color: '#7a869a', font: 'inherit', fontSize: 'var(--text-body)', cursor: 'pointer' }}>Add merge request</button>
  ) : <span style={{ color: '#8993a4', fontSize: 'var(--text-body)' }}>No merge request</span>;
  return (
    <a href={normalizeUrl(value)} target="_blank" rel="noopener noreferrer" title={`${value}${editable ? ' · Double-click or F2 to edit' : ''}`} onClick={event => {
      if (!editable || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      clearNavigation();
      if (event.detail > 1) return;
      if (event.detail === 0) window.open(normalizeUrl(value), '_blank', 'noopener,noreferrer');
      else navigation.current = setTimeout(() => window.open(normalizeUrl(value), '_blank', 'noopener,noreferrer'), 400);
    }} onDoubleClick={event => { if (editable) { event.preventDefault(); edit(); } }} onKeyDown={event => { if (editable && event.key === 'F2') { event.preventDefault(); edit(); } }} style={{ display: 'block', padding: '6px 8px', fontSize: 'var(--text-body)', color: '#0052cc', textDecoration: 'underline', overflowWrap: 'anywhere', lineHeight: 1.5 }}>{value}</a>
  );
}
