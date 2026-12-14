'use client';

import React, { useState } from 'react';
import { format, parseISO } from 'date-fns';
import { Lock, Plus, RotateCcw, Trash2, X } from 'lucide-react';
import { TEAMS } from '@/lib/api/lifecycle';
import type { StageModule, StageModuleTicket, StageModules as StageModulesData, TeamStatus } from '@/lib/api/lifecycle';
import { ButtonCore, Select } from '@/components/ui';
import { ModuleTicketPicker } from './ModuleTicketPicker';
import { C, CATEGORY_STYLE, RADIUS, space } from './tokens';

interface Props {
  data: StageModulesData | null;
  loading: boolean;
  saving: boolean;
  onRestore: (globalModuleId: number) => Promise<boolean>;
  onCreate: (name: string) => Promise<boolean>;
  onStatus: (module: StageModule, status: TeamStatus) => void;
  onRename: (module: StageModule, name: string) => void;
  onDeadline: (module: StageModule, deadline: string | null) => void;
  onRemove: (module: StageModule) => void;
  onSearchTickets: (query: string, signal: AbortSignal) => Promise<StageModuleTicket[]>;
  onLinkTicket: (module: StageModule, ticketId: number) => Promise<boolean>;
  onUnlinkTicket: (module: StageModule, ticketId: number) => void;
  onOpenTicket: (ticketId: number) => void;
}

export const STATUS: Record<TeamStatus, { label: string; bg: string; fg: string }> = {
  not_started: { label: 'Not started', bg: '#F1F2F4', fg: '#44546F' },
  in_progress: { label: 'In progress', bg: '#E9F2FF', fg: '#0055CC' },
  done: { label: 'Done', bg: '#E3FCEF', fg: '#216E4E' },
  blocked: { label: 'Blocked', bg: C.dangerSoft, fg: C.danger },
};

const TAG: React.CSSProperties = {
  fontSize: 11, fontWeight: 600, padding: '1px 7px', borderRadius: 999, background: C.surfaceSunken, color: C.textSubtle,
};

/**
 * The modules a stage carries. Every global module is here by default, and a stage
 * can also have modules of its own. Each has a status for the stage's team and its
 * own due date. Only people on that team may change them; everyone else reads.
 */
export function StageModules({ data, loading, saving, onRestore, onCreate, onStatus, onRename, onDeadline, onRemove, onSearchTickets, onLinkTicket, onUnlinkTicket, onOpenTicket }: Props) {
  const [mode, setMode] = useState<'restore' | 'create' | null>(null);
  const [name, setName] = useState('');
  // A stage-only module can be renamed in place; a global one is renamed in the global list.
  const [editingRef, setEditingRef] = useState<string | null>(null);
  const [draft, setDraft] = useState('');

  const modules = data?.modules ?? [];
  const removed = data?.removed ?? [];
  const canEdit = data?.can_edit ?? false;
  const busy = saving || !canEdit;

  const close = () => {
    setMode(null);
    setName('');
  };

  const restoreModule = async (id: number | null) => {
    if (id === null || saving) return;
    if (await onRestore(id)) close();
  };

  const createModule = async () => {
    const value = name.trim();
    if (!value || saving) return;
    if (await onCreate(value)) close();
  };

  const commitRename = (module: StageModule) => {
    const value = draft.trim();
    setEditingRef(null);
    // An empty name is a slip, not a rename: the module keeps the one it had.
    if (value && value !== module.name) onRename(module, value);
  };

  const knownTeam = Boolean(data?.team && (TEAMS as readonly string[]).includes(data.team));

  return (
    <section aria-label="Stage modules" style={{ display: 'flex', flexDirection: 'column', gap: space(2) }}>
      {data && !canEdit && (
        <div
          role="note"
          style={{
            display: 'flex', gap: 8, alignItems: 'flex-start', padding: '10px 12px', borderRadius: RADIUS.lg,
            background: C.surfaceSunken, color: C.textSubtle, fontSize: 13, lineHeight: 1.45,
          }}
        >
          <Lock size={14} aria-hidden style={{ marginTop: 2, flexShrink: 0 }} />
          <span>
            {knownTeam
              ? `Read only. Only people assigned to the ${data?.team} team can change these modules.`
              : 'Read only. This stage has no team, so only an admin can change its modules.'}
          </span>
        </div>
      )}

      <div style={{ display: 'flex', gap: space(1), flexWrap: 'wrap' }}>
        <ButtonCore variant="secondary" size="sm" disabled={busy} leftIcon={<Plus size={14} aria-hidden />} onClick={() => setMode(mode === 'create' ? null : 'create')}>
          New stage module
        </ButtonCore>
        {removed.length > 0 && (
          <ButtonCore variant="secondary" size="sm" disabled={busy} leftIcon={<RotateCcw size={14} aria-hidden />} onClick={() => setMode(mode === 'restore' ? null : 'restore')}>
            Add back a module
          </ButtonCore>
        )}
      </div>

      {mode && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (mode === 'create') createModule();
          }}
          onKeyDown={(event) => event.key === 'Escape' && (event.stopPropagation(), close())}
          style={{ border: `1px solid ${C.border}`, borderRadius: RADIUS.lg, padding: space(1.5), display: 'flex', flexDirection: 'column', gap: space(1.5) }}
        >
          {mode === 'restore' ? (
            <Select<number>
              value={null}
              onChange={restoreModule}
              options={removed.map((module) => ({ value: module.global_module_id, label: module.name }))}
              placeholder="Choose a module to add back…"
              ariaLabel="Removed global module"
              fullWidth
            />
          ) : (
            <input className="lc-input" value={name} maxLength={200} autoFocus placeholder="Module name, only for this stage" aria-label="Module name" onChange={(event) => setName(event.target.value)} />
          )}
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: space(1) }}>
            <ButtonCore variant="secondary" size="sm" onClick={close}>Cancel</ButtonCore>
            {mode === 'create' && <ButtonCore variant="primary" size="sm" type="submit" disabled={saving || !name.trim()}>Add</ButtonCore>}
          </div>
        </form>
      )}

      {loading && !data ? (
        <div className="lc-skeleton" style={{ height: 64, borderRadius: RADIUS.lg }} />
      ) : modules.length === 0 ? (
        <p style={{ margin: 0, fontSize: 13, color: C.textMuted, lineHeight: 1.5 }}>
          No modules in this stage. Global modules appear here automatically once they are added on the Lifecycle page, or create one that lives only here.
        </p>
      ) : (
        <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: space(1.5) }}>
          {modules.map((module) => (
            <li key={module.ref} style={{ border: `1px solid ${C.border}`, borderRadius: RADIUS.lg, padding: space(1.5) }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: space(1) }}>
                {module.is_local && canEdit && editingRef === module.ref ? (
                  <input
                    className="lc-input lc-input--sm"
                    style={{ flex: 1, minWidth: 0, marginTop: 0 }}
                    value={draft}
                    maxLength={200}
                    autoFocus
                    aria-label={`Name of ${module.name}`}
                    onChange={(event) => setDraft(event.target.value)}
                    onBlur={() => commitRename(module)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                        event.preventDefault();
                        commitRename(module);
                      } else if (event.key === 'Escape') {
                        event.stopPropagation(); // keeps the sidebar open
                        setEditingRef(null);
                      }
                    }}
                  />
                ) : module.is_local && canEdit ? (
                  <button
                    type="button"
                    className="lc-rename"
                    title="Rename"
                    aria-label={`Rename ${module.name}`}
                    disabled={saving}
                    style={{ flex: 1, minWidth: 0, fontSize: 14, fontWeight: 600, color: C.text }}
                    onClick={() => {
                      setEditingRef(module.ref);
                      setDraft(module.name);
                    }}
                  >
                    {module.name}
                  </button>
                ) : (
                  <span style={{ flex: 1, minWidth: 0, fontSize: 14, fontWeight: 600, color: C.text }}>{module.name}</span>
                )}
                <span style={TAG}>{module.is_local ? 'Stage only' : 'Global'}</span>
                <button
                  type="button"
                  className="lc-icon-btn"
                  aria-label={`Remove ${module.name} from this stage`}
                  title={module.is_local ? 'Delete this module' : 'Take out of this stage'}
                  disabled={busy}
                  onClick={() => onRemove(module)}
                >
                  <Trash2 size={15} />
                </button>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: space(1) }}>
                {canEdit ? (
                  <input
                    type="date"
                    value={module.deadline ?? ''}
                    disabled={saving}
                    aria-label={`Due date for ${module.name}`}
                    onChange={(event) => onDeadline(module, event.target.value || null)}
                    style={{
                      height: 28, padding: '0 6px', font: 'inherit', fontSize: 12, borderRadius: RADIUS.md,
                      border: `1px solid ${module.is_overdue ? C.dangerDot : C.border}`,
                      background: module.is_overdue ? C.dangerSoft : 'transparent',
                      color: module.is_overdue ? C.danger : C.textSubtle,
                    }}
                  />
                ) : (
                  <span style={{ whiteSpace: 'nowrap', fontSize: 12, color: module.is_overdue ? C.danger : C.textSubtle, fontWeight: module.is_overdue ? 600 : 400 }}>
                    {module.deadline ? `Due ${format(parseISO(module.deadline), 'd MMM yyyy')}` : 'No due date'}
                  </span>
                )}
                <div style={{ width: 150, flexShrink: 0 }}>
                  <Select<TeamStatus>
                    value={module.status}
                    onChange={(value) => value && onStatus(module, value)}
                    options={(Object.keys(STATUS) as TeamStatus[]).map((value) => ({ value, label: STATUS[value].label, color: STATUS[value].fg }))}
                    ariaLabel={`${module.team ?? 'Stage'} status on ${module.name}`}
                    disabled={busy}
                    size="sm"
                    fullWidth
                  />
                </div>
              </div>

              <div style={{ marginTop: space(1), display: 'flex', flexDirection: 'column', gap: 6 }}>
                {module.tickets.length > 0 && (
                  <ul aria-label={`Tickets on ${module.name}`} style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 4 }}>
                    {module.tickets.map((ticket) => {
                      const style = CATEGORY_STYLE[ticket.category];
                      return (
                        <li
                          key={ticket.id}
                          title={`${ticket.key} ${ticket.title}: ${ticket.status}`}
                          style={{ display: 'flex', alignItems: 'center', gap: 8, minHeight: 28, padding: '2px 4px 2px 8px', borderRadius: RADIUS.md, background: C.surfaceSunken }}
                        >
                          <span aria-hidden style={{ width: 8, height: 8, borderRadius: '50%', background: style?.dot ?? C.textMuted, flexShrink: 0 }} />
                          <button
                            type="button"
                            className="lc-rename"
                            title={`Open ${ticket.key}`}
                            aria-label={`Open ${ticket.key}: ${ticket.title}`}
                            onClick={() => onOpenTicket(ticket.id)}
                            style={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: 8, textAlign: 'left', cursor: 'pointer' }}
                          >
                            <span style={{ fontWeight: 700, fontSize: 12, color: C.textSubtle, flexShrink: 0 }}>{ticket.key}</span>
                            <span
                              style={{
                                flex: 1, minWidth: 0, fontSize: 13, color: ticket.done ? C.textMuted : C.text, overflow: 'hidden', textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap', textDecoration: ticket.done ? 'line-through' : 'none',
                              }}
                            >
                              {ticket.title}
                            </span>
                          </button>
                          <span style={{ fontSize: 11, fontWeight: 600, color: style?.fg ?? C.textSubtle, flexShrink: 0 }}>{ticket.status}</span>
                          {canEdit && (
                            <button
                              type="button"
                              className="lc-icon-btn"
                              style={{ width: 24, height: 24 }}
                              aria-label={`Remove ${ticket.key} from ${module.name}`}
                              title="Remove from this module"
                              disabled={saving}
                              onClick={() => onUnlinkTicket(module, ticket.id)}
                            >
                              <X size={13} />
                            </button>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
                {canEdit && (
                  <div style={{ alignSelf: 'flex-start', width: '100%' }}>
                    <ModuleTicketPicker
                      moduleName={module.name}
                      linkedIds={module.tickets.map((ticket) => ticket.id)}
                      disabled={saving}
                      onSearch={onSearchTickets}
                      onPick={(ticketId) => onLinkTicket(module, ticketId)}
                    />
                  </div>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
