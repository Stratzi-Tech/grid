'use client';

import React, { useState } from 'react';
import { format, parseISO } from 'date-fns';
import { Download, Plus, Trash2 } from 'lucide-react';
import type { LifecycleModule, StageModule, StageModules as StageModulesData, TeamStatus } from '@/lib/api/lifecycle';
import { ButtonCore, Select } from '@/components/ui';
import { C, RADIUS, space } from './tokens';

interface Props {
  globalModules: LifecycleModule[];
  data: StageModulesData | null;
  loading: boolean;
  saving: boolean;
  onImport: (globalModuleId: number) => Promise<boolean>;
  onCreate: (name: string) => Promise<boolean>;
  onStatus: (module: StageModule, status: TeamStatus) => void;
  onRename: (module: StageModule, name: string) => void;
  onDeadline: (module: StageModule, deadline: string | null) => void;
  onRemove: (module: StageModule) => void;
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
 * The modules a stage is concerned with: imported from the project's global
 * list, or made here and living only in this stage. Each shows one line of
 * progress per team working on it.
 */
export function StageModules({ globalModules, data, loading, saving, onImport, onCreate, onStatus, onRename, onDeadline, onRemove }: Props) {
  const [mode, setMode] = useState<'import' | 'create' | null>(null);
  const [name, setName] = useState('');

  // A stage-only module can be renamed in place; a global one is renamed in the global list.
  const [editingId, setEditingId] = useState<number | null>(null);
  const [draft, setDraft] = useState('');
  const commitRename = (module: StageModule) => {
    const value = draft.trim();
    setEditingId(null);
    // An empty name is a slip, not a rename: the module keeps the one it had.
    if (value && value !== module.name) onRename(module, value);
  };

  const modules = data?.modules ?? [];
  const imported = new Set(modules.map((module) => module.global_module_id).filter((id): id is number => id !== null));
  const available = globalModules.filter((module) => !imported.has(module.id));

  const close = () => {
    setMode(null);
    setName('');
  };

  // Picking a global module is the whole job, so choosing one adds it.
  const importModule = async (id: number | null) => {
    if (id === null || saving) return;
    if (await onImport(id)) close();
  };

  const createModule = async () => {
    const value = name.trim();
    if (!value || saving) return;
    if (await onCreate(value)) close();
  };

  return (
    <section aria-label="Stage modules" style={{ display: 'flex', flexDirection: 'column', gap: space(2) }}>
      <div style={{ display: 'flex', gap: space(1), flexWrap: 'wrap' }}>
        <ButtonCore variant="secondary" size="sm" disabled={saving} leftIcon={<Download size={14} aria-hidden />} onClick={() => setMode(mode === 'import' ? null : 'import')}>
          Import global module
        </ButtonCore>
        <ButtonCore variant="secondary" size="sm" disabled={saving} leftIcon={<Plus size={14} aria-hidden />} onClick={() => setMode(mode === 'create' ? null : 'create')}>
          New stage module
        </ButtonCore>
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
          {mode === 'import' ? (
            available.length === 0 ? (
              <p style={{ margin: 0, fontSize: 13, color: C.textMuted }}>
                {globalModules.length === 0 ? 'No global modules yet. Add them in the Modules list on the Lifecycle page.' : 'Every global module is already in this stage.'}
              </p>
            ) : (
              <Select<number>
                value={null}
                onChange={importModule}
                options={available.map((module) => ({ value: module.id, label: module.name }))}
                placeholder="Choose a global module…"
                ariaLabel="Global module"
                fullWidth
              />
            )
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
          No modules in this stage yet. Import one from the global list, or create one that lives only here.
        </p>
      ) : (
        <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: space(1.5) }}>
          {modules.map((module) => {
            return (
              <li key={module.id} style={{ border: `1px solid ${C.border}`, borderRadius: RADIUS.lg, padding: space(1.5) }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: space(1) }}>
                  {module.is_local && editingId === module.id ? (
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
                          event.stopPropagation();   // keeps the sidebar open
                          setEditingId(null);
                        }
                      }}
                    />
                  ) : module.is_local ? (
                    <button
                      type="button"
                      className="lc-rename"
                      title="Rename"
                      aria-label={`Rename ${module.name}`}
                      disabled={saving}
                      style={{ flex: 1, minWidth: 0, fontSize: 14, fontWeight: 600, color: C.text }}
                      onClick={() => { setEditingId(module.id); setDraft(module.name); }}
                    >
                      {module.name}
                    </button>
                  ) : (
                    <span style={{ flex: 1, minWidth: 0, fontSize: 14, fontWeight: 600, color: C.text }}>{module.name}</span>
                  )}
                  <span style={TAG}>{module.is_local ? 'Stage only' : 'Global'}</span>
                  <button type="button" className="lc-icon-btn" aria-label={`Remove ${module.name} from this stage`} title="Remove from this stage" disabled={saving} onClick={() => onRemove(module)}>
                    <Trash2 size={15} />
                  </button>
                </div>

                {/* This stage's team and where it stands on the module. */}
                {module.team && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: space(1) }}>
                    {module.is_local ? (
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
                      <span
                        title="Set on the global module"
                        style={{ whiteSpace: 'nowrap', fontSize: 12, color: module.is_overdue ? C.danger : C.textSubtle, fontWeight: module.is_overdue ? 600 : 400 }}
                      >
                        {module.deadline ? `Due ${format(parseISO(module.deadline), 'd MMM yyyy')}` : 'No due date'}
                      </span>
                    )}
                    <div style={{ width: 150, flexShrink: 0 }}>
                    <Select<TeamStatus>
                      value={module.status}
                      onChange={(value) => value && onStatus(module, value)}
                      options={(Object.keys(STATUS) as TeamStatus[]).map((value) => ({ value, label: STATUS[value].label, color: STATUS[value].fg }))}
                      ariaLabel={`${module.team} status on ${module.name}`}
                      disabled={saving}
                      size="sm"
                      fullWidth
                    />
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
