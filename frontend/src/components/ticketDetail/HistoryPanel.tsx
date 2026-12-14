import React, { useId, useState } from 'react';
import { tokens } from '../../design-system/tokens';
import { TicketHistory } from '../../lib/api/tickets';

type DiffLine = { op: 'removed' | 'added'; text: string };

/** Values up to this long (on one line) read fine inline: "changed status from To Do to Done". */
const INLINE_LIMIT = 80;
const isShort = (value?: string | null) => !value || (value.length <= INLINE_LIMIT && !value.includes('\n'));

const srOnly: React.CSSProperties = {
  position: 'absolute', width: 1, height: 1, padding: 0, margin: -1, overflow: 'hidden', clip: 'rect(0 0 0 0)', whiteSpace: 'nowrap', border: 0,
};

/** Removed lines struck through in red with "−", added lines in green with "+" (the signs carry it without colour). */
function DiffLines({ id, lines }: { id: string; lines: DiffLine[] }) {
  return (
    <ul id={id} style={{ listStyle: 'none', margin: '8px 0 0', padding: 0, display: 'flex', flexDirection: 'column', gap: 4 }}>
      {lines.map((line, index) => {
        const removed = line.op === 'removed';
        return (
          <li
            key={index}
            style={{
              display: 'flex',
              gap: 8,
              padding: '4px 8px',
              borderRadius: 4,
              fontSize: 'var(--text-body)',
              lineHeight: 1.5,
              backgroundColor: removed ? tokens.colors.error[50] : tokens.colors.success[50],
              color: removed ? tokens.colors.error[700] : tokens.colors.success[800],
            }}
          >
            <span aria-hidden="true" style={{ fontWeight: 600, flexShrink: 0 }}>{removed ? '−' : '+'}</span>
            <span style={srOnly}>{removed ? 'Removed: ' : 'Added: '}</span>
            <span style={{ minWidth: 0, whiteSpace: 'pre-wrap', wordBreak: 'break-word', textDecoration: removed ? 'line-through' : 'none' }}>
              {line.text}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/** "Updated <field>" with a View changes toggle, for changes too long to read inline. */
function ExpandableChange({ field, lines }: { field: string; lines: DiffLine[] }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <>
      <span>Updated <strong>{field}</strong></span>
      {lines.length > 0 && (
        <button
          type="button"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen((value) => !value)}
          style={{
            minHeight: 40,
            padding: '0 8px',
            marginLeft: 4,
            border: 'none',
            background: 'none',
            cursor: 'pointer',
            color: tokens.colors.primary[600],
            fontSize: 'var(--text-body)',
            fontFamily: 'inherit',
            fontWeight: 600,
          }}
        >
          {open ? 'Hide changes' : 'View changes'}
        </button>
      )}
      {open && <DiffLines id={id} lines={lines} />}
    </>
  );
}

function ChangeText({ entry }: { entry: TicketHistory }) {
  if (entry.field === 'description') return <ExpandableChange field="description" lines={entry.diff ?? []} />;
  if (!entry.field) return null;
  if (isShort(entry.old_value) && isShort(entry.new_value)) {
    return (
      <>changed <strong>{entry.field}</strong>
        {entry.old_value && <> from <span style={{ textDecoration: 'line-through', color: tokens.colors.neutral[500] }}>{entry.old_value}</span></>}
        {entry.new_value && <> to <strong>{entry.new_value}</strong></>}
      </>
    );
  }
  const lines: DiffLine[] = [];
  if (entry.old_value) lines.push({ op: 'removed', text: entry.old_value });
  if (entry.new_value) lines.push({ op: 'added', text: entry.new_value });
  return <ExpandableChange field={entry.field} lines={lines} />;
}

function SkeletonRows() {
  const bar = (width: string | number): React.CSSProperties => ({ height: 12, width, borderRadius: 4, backgroundColor: tokens.colors.neutral[100] });
  return (
    <div aria-busy="true" aria-label="Loading history">
      {[0, 1, 2].map((row) => (
        <div key={row} style={{ padding: 16, display: 'flex', gap: 12 }}>
          <div style={{ width: 32, height: 32, borderRadius: '50%', backgroundColor: tokens.colors.neutral[100], flexShrink: 0 }} />
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 8, paddingTop: 4 }}>
            <div style={bar(160)} />
            <div style={bar('60%')} />
          </div>
        </div>
      ))}
    </div>
  );
}

interface HistoryPanelProps {
  history: TicketHistory[];
  loading: boolean;
  error: string | null;
  onRetry: () => void;
}

/** Read-only activity feed for the ticket's change history (History tab). */
export function HistoryPanel({ history, loading, error, onRetry }: HistoryPanelProps) {
  if (error) {
    return (
      <div
        role="alert"
        style={{
          padding: 16,
          display: 'flex',
          alignItems: 'center',
          gap: 12,
          borderRadius: 8,
          backgroundColor: tokens.colors.error[50],
          border: `1px solid ${tokens.colors.error[200]}`,
          color: tokens.colors.error[700],
          fontSize: 'var(--text-body-lg)',
        }}
      >
        <span style={{ flex: 1 }}>{error}</span>
        <button
          type="button"
          onClick={onRetry}
          style={{
            minHeight: 40,
            padding: '0 16px',
            borderRadius: 6,
            border: `1px solid ${tokens.colors.error[200]}`,
            backgroundColor: tokens.colors.semantic.background.default,
            color: tokens.colors.error[700],
            fontFamily: 'inherit',
            fontWeight: 600,
            cursor: 'pointer',
          }}
        >
          Retry
        </button>
      </div>
    );
  }
  if (loading && history.length === 0) return <SkeletonRows />;
  return (
    <div
      style={{
        maxHeight: 600,
        overflowY: 'auto',
      }}
    >
      {history.length > 0 ? (
        history.map((entry, index) => (
          <div
            key={entry.id}
            style={{
              padding: '16px',
              borderBottom: index < history.length - 1 ? `1px solid ${tokens.colors.neutral[200]}` : 'none',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
              <div
                style={{
                  width: 32,
                  height: 32,
                  borderRadius: '50%',
                  backgroundColor: tokens.colors.primary[100],
                  color: tokens.colors.primary[700],
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: 'var(--text-small)',
                  fontWeight: 600,
                  flexShrink: 0,
                }}
              >
                {entry.changed_by?.name?.split(' ').map((n) => n[0]).join('').substring(0, 2).toUpperCase()}
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ marginBottom: 4 }}>
                  <span style={{ fontWeight: 600, color: tokens.colors.neutral[900], fontSize: 'var(--text-body-lg)' }}>
                    {entry.changed_by?.name}
                  </span>
                  <span style={{ color: tokens.colors.neutral[500], fontSize: 'var(--text-body)', marginLeft: 8 }}>
                    {new Date(entry.created_at).toLocaleString()}
                  </span>
                </div>
                <div style={{ fontSize: 'var(--text-body-lg)', color: tokens.colors.neutral[700], lineHeight: 1.5 }}>
                  <ChangeText entry={entry} />
                </div>
              </div>
            </div>
          </div>
        ))
      ) : (
        <div
          style={{
            padding: '40px',
            textAlign: 'center',
            color: tokens.colors.neutral[500],
            fontSize: 'var(--text-body-lg)',
          }}
        >
          No history available
        </div>
      )}
    </div>
  );
}
