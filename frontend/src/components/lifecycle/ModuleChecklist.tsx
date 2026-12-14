'use client';

import React, { useId, useState } from 'react';
import { format, parseISO } from 'date-fns';
import { Check, GripVertical, ListChecks, Plus, Trash2 } from 'lucide-react';
import type { LifecycleModule, ModulePatch } from '@/lib/api/lifecycle';
import { AssigneePicker, type MemberOption } from './AssigneePicker';
import { ConfirmDialog } from '@/components/ui';
import { STATUS } from './StageModules';
import { C, RADIUS, VISUALLY_HIDDEN, space } from './tokens';

interface Props {
  modules: LifecycleModule[];
  members: MemberOption[];
  saving: boolean;
  onAdd: (name: string) => Promise<boolean>;
  onChange: (module: LifecycleModule, patch: ModulePatch) => void;
  onRemove: (module: LifecycleModule) => void;
  onReorder: (moduleIds: number[]) => void;
}

/**
 * The modules a project is split into after scoping, in priority order: name,
 * owner, deadline, done. Drag to reorder.
 */
export function ModuleChecklist({ modules, members, saving, onAdd, onChange, onRemove, onReorder }: Props) {
  const inputId = useId();
  const [name, setName] = useState('');
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dragId, setDragId] = useState<number | null>(null);
  // The module waiting on a yes before it is deleted.
  const [pendingRemove, setPendingRemove] = useState<LifecycleModule | null>(null);
  // Which module is being renamed, and what it is being renamed to.
  const [editingId, setEditingId] = useState<number | null>(null);
  const [draft, setDraft] = useState('');

  const startRename = (module: LifecycleModule) => {
    setEditingId(module.id);
    setDraft(module.name);
  };

  const commitRename = (module: LifecycleModule) => {
    const value = draft.trim();
    setEditingId(null);
    // An empty name is not a rename, it is a slip: the module keeps the one it had.
    if (value && value !== module.name) onChange(module, { name: value });
  };

  const submit = async () => {
    const value = name.trim();
    if (!value || adding) {
      if (!value) setError('Name the module first.');
      return;
    }
    setAdding(true);
    setError(null);
    setName('');
    const added = await onAdd(value);
    setAdding(false);
    if (!added) {
      setName(value);
      setError("Couldn't add the module. Try again.");
    }
  };

  const drop = (target: LifecycleModule) => {
    if (dragId === null || dragId === target.id) return;
    const ids = modules.map((module) => module.id).filter((id) => id !== dragId);
    ids.splice(modules.findIndex((module) => module.id === target.id), 0, dragId);
    setDragId(null);
    onReorder(ids);
  };

  return (
    <section className="lc-card" aria-label="Modules">
      <header className="lc-card-head">
        <h2 className="lc-card-title" style={{ flex: 1, minWidth: 0 }}>Modules</h2>
      </header>

      <div className="lc-card-body">
        {modules.length === 0 ? (
          <div style={{ textAlign: 'center', padding: `${space(2)}px 0 ${space(3)}px` }}>
            <span
              aria-hidden
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                width: 42,
                height: 42,
                borderRadius: 13,
                background: C.surfaceSunken,
                color: C.textDisabled,
                marginBottom: space(1),
              }}
            >
              <ListChecks size={20} />
            </span>
            <p style={{ margin: 0, fontSize: 14, fontWeight: 600, color: C.text }}>No modules yet</p>
            <p style={{ margin: '4px 0 0', fontSize: 13, color: C.textMuted, lineHeight: 1.5 }}>
              Once the work is scoped, list the modules here so the team can pull them into each stage.
            </p>
          </div>
        ) : (
          <div className="lc-rows" style={{ marginBottom: space(2) }}>
            {modules.map((module) => (
              <div
                key={module.id}
                className={`lc-row${dragId === module.id ? ' lc-row--dragging' : ''}`}
                // Dragging a row would fight with selecting the text inside it.
                draggable={!saving && editingId !== module.id}
                onDragStart={(event) => {
                  event.dataTransfer.effectAllowed = 'move';
                  event.dataTransfer.setData('text/plain', String(module.id));
                  setDragId(module.id);
                }}
                onDragEnd={() => setDragId(null)}
                onDragOver={(event) => dragId !== null && event.preventDefault()}
                onDrop={(event) => {
                  event.preventDefault();
                  drop(module);
                }}
              >
                <span className="lc-grip" aria-hidden style={{ color: C.textDisabled, paddingTop: 9 }}>
                  <GripVertical size={16} />
                </span>

                <button
                  type="button"
                  className="lc-check"
                  role="checkbox"
                  aria-checked={module.done}
                  aria-label={`${module.name} done`}
                  // Once teams have pulled it into their stages, their statuses decide.
                  aria-readonly={module.teams.length > 0}
                  title={module.teams.length > 0 ? 'Done once every team working on it marks it done.' : undefined}
                  disabled={saving || module.teams.length > 0}
                  style={{ marginTop: 7, ...(module.teams.length > 0 ? { opacity: 1, cursor: 'default' } : null) }}
                  onClick={() => module.teams.length === 0 && onChange(module, { done: !module.done })}
                >
                  <Check size={13} strokeWidth={3} aria-hidden />
                </button>

                <div style={{ flex: 1, minWidth: 0 }}>
                  {editingId === module.id ? (
                    <input
                      className="lc-input lc-input--sm"
                      value={draft}
                      maxLength={200}
                      autoFocus
                      aria-label={`Name of ${module.name}`}
                      disabled={saving}
                      onChange={(event) => setDraft(event.target.value)}
                      onBlur={() => commitRename(module)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                          event.preventDefault();
                          commitRename(module);
                        } else if (event.key === 'Escape') {
                          event.stopPropagation();
                          setEditingId(null);   // leaves the name exactly as it was
                        }
                      }}
                    />
                  ) : (
                    <button
                      type="button"
                      className="lc-rename"
                      title="Rename"
                      aria-label={`Rename ${module.name}`}
                      disabled={saving}
                      style={{
                        color: module.done ? C.textMuted : C.text,
                        textDecoration: module.done ? 'line-through' : 'none',
                      }}
                      onClick={() => startRename(module)}
                    >
                      {module.name}
                    </button>
                  )}
                  <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: space(1), marginTop: 4 }}>
                    <AssigneePicker
                      stageName={module.name}
                      assignees={module.assignees}
                      members={members}
                      disabled={saving}
                      onChange={(emails) => onChange(module, emails.length ? { assignees: emails } : { clear: ['assignees'] })}
                    />
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      <span style={VISUALLY_HIDDEN}>Deadline for {module.name}</span>
                      <input
                        type="date"
                        value={module.deadline ?? ''}
                        disabled={saving}
                        onChange={(event) => onChange(module, event.target.value ? { deadline: event.target.value } : { clear: ['deadline'] })}
                        style={{
                          height: 28,
                          padding: '0 6px',
                          border: `1px solid ${module.is_overdue ? C.dangerDot : 'transparent'}`,
                          borderRadius: RADIUS.md,
                          background: module.is_overdue ? C.dangerSoft : 'transparent',
                          color: module.is_overdue ? C.danger : C.textSubtle,
                          font: 'inherit',
                          fontSize: 12,
                          fontWeight: module.is_overdue ? 600 : 400,
                        }}
                      />
                    </label>
                    {module.done && module.done_at && (
                      <span style={{ fontSize: 12, color: C.textMuted }}>Done {format(parseISO(module.done_at), 'd MMM')}</span>
                    )}
                  </div>
                  {module.teams.length > 0 && (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 6 }} aria-label={`Team progress on ${module.name}`}>
                      {module.teams.map(({ team, status }) => (
                        <span key={team} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, color: C.textSubtle }}>
                          <span style={{ fontWeight: 600 }}>{team}</span>
                          <span style={{ padding: '2px 8px', borderRadius: 999, fontWeight: 600, background: STATUS[status].bg, color: STATUS[status].fg }}>{STATUS[status].label}</span>
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                <span className="lc-row-actions">
                  <button
                    type="button"
                    className="lc-icon-btn"
                    aria-label={`Remove ${module.name}`}
                    title="Remove module"
                    disabled={saving}
                    onClick={() => setPendingRemove(module)}
                  >
                    <Trash2 size={16} />
                  </button>
                </span>
              </div>
            ))}
          </div>
        )}

        <form
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <label htmlFor={inputId} style={VISUALLY_HIDDEN}>Add a module</label>
          <div style={{ display: 'flex', gap: space(1) }}>
            <input
              id={inputId}
              className="lc-input"
              value={name}
              maxLength={200}
              placeholder="Add a module, e.g. User onboarding"
              aria-invalid={Boolean(error)}
              disabled={saving}
              onChange={(event) => {
                setName(event.target.value);
                if (error && event.target.value.trim()) setError(null);
              }}
            />
            <span title={name.trim() ? undefined : 'Name the module first'} style={{ display: 'inline-flex' }}>
              <button type="submit" className="lc-btn" disabled={adding || saving || !name.trim()}>
                <Plus size={16} aria-hidden /> Add
              </button>
            </span>
          </div>
          {error && <div role="alert" style={{ fontSize: 12, color: C.danger, marginTop: 4 }}>{error}</div>}
        </form>
      </div>
      <ConfirmDialog
        isOpen={pendingRemove !== null}
        title="Delete this module?"
        confirmLabel="Delete module"
        destructive
        busy={saving}
        onCancel={() => setPendingRemove(null)}
        onConfirm={() => {
          if (pendingRemove) onRemove(pendingRemove);
          setPendingRemove(null);
        }}
      >
        {pendingRemove && (
          <div style={{ fontSize: 14, lineHeight: 1.55, color: C.textBody }}>
            <p style={{ margin: 0 }}>
              <strong>{pendingRemove.name}</strong>{' '}
              {pendingRemove.stage_count > 0
                ? `is imported in ${pendingRemove.stage_count} ${pendingRemove.stage_count === 1 ? 'stage' : 'stages'}.`
                : 'is not imported in any stage yet.'}
            </p>
            {pendingRemove.stage_count > 0 && (
              <>
                <ul style={{ margin: '8px 0', paddingLeft: 18 }}>
                  {pendingRemove.teams.map(({ team, status }) => (
                    <li key={team}>{team}: {STATUS[status].label}</li>
                  ))}
                </ul>
                <p style={{ margin: 0 }}>Deleting it removes it from all of them, along with each team&apos;s status.</p>
              </>
            )}
            <p style={{ margin: '8px 0 0', fontWeight: 600 }}>This can&apos;t be undone.</p>
          </div>
        )}
      </ConfirmDialog>
    </section>
  );
}
