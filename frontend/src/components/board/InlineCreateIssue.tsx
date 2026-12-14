'use client';

import React from 'react';
import { Plus, UserCircle2, CalendarDays, CornerDownLeft, Check } from 'lucide-react';
import { tokens } from '../../design-system/tokens';
import { ticketsAPI } from '../../lib/api/tickets';
import type { ProjectMember } from '../../lib/api/settings';
import { PRIORITY_OPTIONS, priorityColor, type Priority } from '../../lib/priority';
import { todayLocal } from '../../lib/date';
import { useToast } from '../ui';
import { useIsMobile } from '../../hooks/useIsMobile';
import { useAuth } from '../../hooks/useAuth';

/** Values a column fixes for every issue made in it (e.g. the assignee column's person). */
export interface InlineCreatePresets {
  assigneeId?: number;
  priority?: Priority;
  epicId?: number;
}

interface InlineCreateIssueProps {
  projectId: number;
  /** Status every issue created here starts in. */
  statusId: number;
  members: ProjectMember[];
  presets?: InlineCreatePresets;
  /** Refresh the board after a create. */
  onCreated: () => void | Promise<void>;
}

export interface InlineCreateIssueHandle {
  open: () => void;
}

type Field = 'title' | 'assignee' | 'due' | 'priority';
const FIELD_ORDER: Field[] = ['title', 'assignee', 'due', 'priority'];

interface Draft {
  title: string;
  assigneeId: number | null;
  due: string;
  priority: Priority | null;
}

const BLUE = '#0C66E4';
const MUTED = '#626F86';
const TEXT = '#172B4D';
const BORDER = '#DFE1E6';
const HOVER = '#F1F2F4';

function initialsOf(member: ProjectMember): string {
  if (member.initials) return member.initials;
  return member.name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');
}

/** "2026-03-12" -> "12 Mar 2026", the app's one date format. */
function formatDue(value: string): string {
  const [y, m, d] = value.split('-').map(Number);
  if (!y || !m || !d) return value;
  return new Date(y, m - 1, d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

/** Filled dot in the priority's colour; a hollow ring when none is chosen. */
function PriorityDot({ color, size }: { color: string | null; size: number }) {
  return (
    <span
      aria-hidden
      style={{
        width: size,
        height: size,
        flex: 'none',
        borderRadius: '50%',
        background: color ?? 'transparent',
        border: color ? 'none' : `1.5px solid ${MUTED}`,
        boxSizing: 'border-box',
      }}
    />
  );
}

/** Defaults: the column's preset, else the creator (assignee), today (due), medium (priority). */
function emptyDraft(presets?: InlineCreatePresets, creatorId?: number | null): Draft {
  return {
    title: '',
    assigneeId: presets?.assigneeId ?? creatorId ?? null,
    due: todayLocal(),
    priority: presets?.priority ?? 'medium',
  };
}

/**
 * Quick, keyboard-only issue creation at the bottom of a board column.
 * Enter moves to the next empty field; with everything filled, Enter creates
 * a Task and the form resets for the next one. Clicking outside or Escape
 * collapses it and keeps the draft, so nothing typed is lost.
 */
export const InlineCreateIssue = React.forwardRef<InlineCreateIssueHandle, InlineCreateIssueProps>(
  function InlineCreateIssue({ projectId, statusId, members, presets, onCreated }, ref) {
    const toast = useToast();
    const isMobile = useIsMobile();
    const [open, setOpen] = React.useState(false);
    const { user } = useAuth();
    const creatorId = members.find((m) => m.email === user?.email && m.active !== false)?.user_id ?? null;
    const [draft, setDraft] = React.useState<Draft>(() => emptyDraft(presets, creatorId));
    // Members can load after first render; fill the creator in once, only if still unassigned.
    React.useEffect(() => {
      if (creatorId) setDraft((prev) => (prev.assigneeId == null ? { ...prev, assigneeId: creatorId } : prev));
    }, [creatorId]);
    const [active, setActive] = React.useState<Field | null>(null);
    const [error, setError] = React.useState<{ field: Field; message: string } | null>(null);
    const [submitting, setSubmitting] = React.useState(false);
    const [query, setQuery] = React.useState('');
    const [highlight, setHighlight] = React.useState(0);

    const formRef = React.useRef<HTMLDivElement>(null);
    const addButtonRef = React.useRef<HTMLButtonElement>(null);
    const fieldRefs = React.useRef<Record<Field, HTMLElement | null>>({ title: null, assignee: null, due: null, priority: null });
    const saveRef = React.useRef<HTMLButtonElement>(null);
    const errorId = React.useId();

    const assignable = React.useMemo(() => members.filter((m) => m.active !== false), [members]);
    const filteredMembers = React.useMemo(() => {
      const q = query.trim().toLowerCase();
      if (!q) return assignable;
      return assignable.filter((m) => m.name.toLowerCase().includes(q) || m.email.toLowerCase().includes(q));
    }, [assignable, query]);
    const selectedMember = members.find((m) => m.user_id === draft.assigneeId) ?? null;

    const focusField = React.useCallback((field: Field | 'save') => {
      // Wait a frame so a just-opened form or just-closed list has rendered.
      requestAnimationFrame(() => {
        const el = field === 'save' ? saveRef.current : fieldRefs.current[field];
        el?.focus();
        // Phones: open the native date picker straight away, since focus alone shows nothing.
        if (isMobile && field === 'due' && el instanceof HTMLInputElement) {
          try { el.showPicker(); } catch { /* not allowed without a fresh tap; tapping the row opens it */ }
        }
        // On phones keep the form clear of the on-screen keyboard.
        formRef.current?.scrollIntoView({ block: isMobile ? 'center' : 'nearest', behavior: 'smooth' });
      });
    }, [isMobile]);

    React.useImperativeHandle(ref, () => ({
      open: () => {
        setOpen(true);
        focusField('title');
      },
    }), [focusField]);

    const close = React.useCallback((restoreFocus: boolean) => {
      setOpen(false);
      setActive(null);
      setError(null);
      if (restoreFocus) requestAnimationFrame(() => addButtonRef.current?.focus());
    }, []);

    // Outside click collapses the form; the draft stays for next time.
    React.useEffect(() => {
      if (!open) return;
      const onPointerDown = (event: PointerEvent) => {
        if (formRef.current && !formRef.current.contains(event.target as Node)) close(false);
      };
      document.addEventListener('pointerdown', onPointerDown);
      return () => document.removeEventListener('pointerdown', onPointerDown);
    }, [open, close]);

    const validate = React.useCallback((field: Field, d: Draft): string | null => {
      switch (field) {
        case 'title':
          return d.title.trim() ? null : 'Enter a task name';
        case 'assignee':
          return members.some((m) => m.user_id === d.assigneeId) ? null : 'Pick an assignee';
        case 'due':
          if (!d.due) return 'Pick a due date';
          return d.due < todayLocal() ? 'Pick a due date from today onwards' : null;
        case 'priority':
          return d.priority ? null : 'Pick a priority';
      }
    }, [members]);

    /** Move on to the next field still empty, or to Save when everything is set. */
    const advance = React.useCallback((from: Field, d: Draft) => {
      const start = FIELD_ORDER.indexOf(from) + 1;
      const next = [...FIELD_ORDER.slice(start), ...FIELD_ORDER.slice(0, start)].find((f) => validate(f, d));
      focusField(next ?? 'save');
    }, [focusField, validate]);

    const update = (patch: Partial<Draft>, field: Field) => {
      setDraft((prev) => ({ ...prev, ...patch }));
      if (error?.field === field) setError(null);
    };

    /** Enter on a field: keep its value if valid, then move on. */
    const commit = (field: Field, d: Draft = draft) => {
      const message = validate(field, d);
      if (message) {
        setError({ field, message });
        return;
      }
      setError(null);
      advance(field, d);
    };

    const submit = async () => {
      if (submitting) return;
      const invalid = FIELD_ORDER.find((f) => validate(f, draft));
      if (invalid) {
        setError({ field: invalid, message: validate(invalid, draft)! });
        focusField(invalid);
        return;
      }
      setSubmitting(true);
      const submitted = draft;
      let created = false;
      try {
        const ticket = await ticketsAPI.createTicket(projectId, {
          title: draft.title.trim(),
          type: 'task',
          status_id: statusId,
          priority: draft.priority!,
          assignee_email: selectedMember?.email,
          due_date: draft.due,
          epic_id: presets?.epicId,
        });
        created = true;
        toast.success(`${ticket.key} created`);
        // Anything typed while the request was in flight is kept.
        setDraft((prev) => (prev === submitted ? emptyDraft(presets, creatorId) : prev));
        setError(null);
        focusField('title');
      } catch {
        // The API layer already toasted the failure; the draft stays so the user can retry.
        focusField('save');
      } finally {
        setSubmitting(false);
      }
      if (created) {
        try {
          await onCreated();
        } catch (err) {
          // The task exists; a failed board refresh is already toasted by the API layer.
          console.error('Board refresh after inline create failed:', err);
        }
      }
    };

    const onFormKeyDown = (event: React.KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        if (active === 'assignee' || active === 'priority') {
          // First Escape closes an open list (focus stays put), the second the form.
          setActive(null);
          setQuery('');
          return;
        }
        close(true);
        return;
      }
      if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        void submit();
      }
    };

    // ----- per-field key handling -----

    const onTitleKey = (event: React.KeyboardEvent<HTMLInputElement>) => {
      if (event.key === 'Enter' && !event.metaKey && !event.ctrlKey && !event.nativeEvent.isComposing) {
        event.preventDefault();
        commit('title');
      }
    };

    const pickMember = (member: ProjectMember) => {
      const next = { ...draft, assigneeId: member.user_id };
      update({ assigneeId: member.user_id }, 'assignee');
      setQuery('');
      setActive(null);
      commit('assignee', next);
    };

    const onAssigneeKey = (event: React.KeyboardEvent<HTMLInputElement>) => {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        if (active !== 'assignee') setActive('assignee');
        const step = event.key === 'ArrowDown' ? 1 : -1;
        setHighlight((h) => (filteredMembers.length ? (h + step + filteredMembers.length) % filteredMembers.length : 0));
      } else if (event.key === 'Enter' && !event.metaKey && !event.ctrlKey && !event.nativeEvent.isComposing) {
        event.preventDefault();
        const member = filteredMembers[highlight];
        if (active === 'assignee' && member) pickMember(member);
        else commit('assignee');
      }
    };

    const onDueKey = (event: React.KeyboardEvent<HTMLInputElement>) => {
      if (event.key === 'Enter' && !event.metaKey && !event.ctrlKey) {
        event.preventDefault();
        commit('due');
      }
    };

    const pickPriority = (value: Priority) => {
      const next = { ...draft, priority: value };
      update({ priority: value }, 'priority');
      setActive(null);
      commit('priority', next);
    };

    const onPriorityKey = (event: React.KeyboardEvent<HTMLButtonElement>) => {
      const count = PRIORITY_OPTIONS.length;
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        if (active !== 'priority') setActive('priority');
        const step = event.key === 'ArrowDown' ? 1 : -1;
        setHighlight((h) => (h + step + count) % count);
        return;
      }
      if (event.key === 'Enter' && !event.metaKey && !event.ctrlKey) {
        event.preventDefault();
        if (active === 'priority') pickPriority(PRIORITY_OPTIONS[highlight].value);
        else commit('priority');
        return;
      }
      // 1-4 or the first letter (u/h/m/l) picks straight away.
      const byDigit = PRIORITY_OPTIONS[Number(event.key) - 1];
      const byLetter = PRIORITY_OPTIONS.find((o) => o.label[0].toLowerCase() === event.key.toLowerCase());
      const choice = byDigit ?? (event.key.length === 1 ? byLetter : undefined);
      if (choice && !event.metaKey && !event.ctrlKey && !event.altKey) {
        event.preventDefault();
        pickPriority(choice.value);
      }
    };

    const onSaveKey = (event: React.KeyboardEvent<HTMLButtonElement>) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        void submit();
      }
    };

    // ----- rendering -----

    if (!open) {
      return (
        <button
          ref={addButtonRef}
          type="button"
          onClick={() => {
            setOpen(true);
            focusField('title');
          }}
          className="inline-create-add"
          style={{
            width: '100%',
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            minHeight: isMobile ? 44 : 40,
            padding: '8px 12px',
            marginTop: 4,
            border: 'none',
            borderRadius: 8,
            background: 'transparent',
            color: BLUE,
            fontSize: 'var(--text-body)',
            fontWeight: 500,
            fontFamily: tokens.fontFamily.sans,
            cursor: 'pointer',
            textAlign: 'left',
          }}
        >
          <Plus size={16} aria-hidden />
          {draft.title.trim() ? 'Continue Task Draft' : 'Add Task'}
          <style>{`.inline-create-add:hover,.inline-create-add:focus-visible{background:#E9F2FF!important}.inline-create-add:focus-visible{outline:2px solid ${BLUE};outline-offset:-2px}`}</style>
        </button>
      );
    }

    const allFilled = FIELD_ORDER.every((f) => !validate(f, draft));
    const rowStyle = (field: Field): React.CSSProperties => ({
      position: 'relative',
      display: 'flex',
      alignItems: 'center',
      gap: 8,
      minHeight: isMobile ? 44 : 32,
      padding: '0 8px',
      margin: '0 -8px',
      borderRadius: 6,
      background: active === field ? HOVER : 'transparent',
      boxShadow: error?.field === field ? 'inset 0 0 0 1px #C9372C' : undefined,
      transition: 'background-color 120ms ease',
    });
    const rowInput: React.CSSProperties = {
      flex: 1,
      minWidth: 0,
      height: isMobile ? 44 : 32,
      border: 'none',
      outline: 'none',
      background: 'transparent',
      padding: 0,
      fontSize: isMobile ? 16 : 'var(--text-small)',
      fontFamily: tokens.fontFamily.sans,
      color: TEXT,
      cursor: 'pointer',
    };
    const listStyle: React.CSSProperties = {
      listStyle: 'none',
      margin: '2px 0 6px',
      padding: 4,
      maxHeight: 176,
      overflowY: 'auto',
      background: '#FFFFFF',
      border: `1px solid ${BORDER}`,
      borderRadius: 6,
      boxShadow: '0 4px 12px rgba(9,30,66,0.12)',
      animation: 'inlineCreateIn 120ms ease both',
    };
    const optionStyle = (isActive: boolean, isSelected: boolean): React.CSSProperties => ({
      display: 'flex',
      alignItems: 'center',
      gap: 8,
      minHeight: isMobile ? 44 : 32,
      padding: '4px 8px',
      borderRadius: 4,
      background: isActive ? '#E9F2FF' : 'transparent',
      color: TEXT,
      fontSize: isMobile ? 15 : 'var(--text-small)',
      fontWeight: isSelected ? 600 : 400,
      cursor: 'pointer',
    });
    const avatar = (member: ProjectMember, size = 20) => (
      <span
        aria-hidden
        style={{
          width: size,
          height: size,
          flex: 'none',
          borderRadius: '50%',
          background: '#0052CC',
          color: '#FFFFFF',
          fontSize: 10,
          fontWeight: 600,
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        {initialsOf(member)}
      </span>
    );

    return (
      <div
        ref={formRef}
        role="group"
        aria-label="Create task"
        tabIndex={-1}
        onKeyDown={onFormKeyDown}
        // Keep a drag inside the form from swiping the phone board to another column.
        onTouchStart={(e) => e.stopPropagation()}
        onTouchEnd={(e) => e.stopPropagation()}
        style={{
          marginTop: 4,
          padding: '10px 12px 8px',
          background: '#FFFFFF',
          border: `1.5px solid ${BLUE}`,
          borderRadius: 8,
          boxShadow: '0 4px 14px rgba(9,30,66,0.12)',
          fontFamily: tokens.fontFamily.sans,
          outline: 'none',
          animation: 'inlineCreateOpen 240ms cubic-bezier(0.2, 0.8, 0.2, 1) backwards',
          transformOrigin: 'bottom center',
        }}
      >
        <style>{`
          @keyframes spin { to { transform: rotate(360deg); } }
          @keyframes inlineCreateOpen {
            from { opacity: 0; max-height: 40px; transform: translateY(10px) scale(0.97); overflow: hidden; }
            to { opacity: 1; max-height: 360px; transform: none; overflow: hidden; }
          }
          @keyframes inlineCreateIn { from { opacity: 0; transform: translateY(-4px); } to { opacity: 1; transform: none; } }
          .inline-create-date::-webkit-calendar-picker-indicator { opacity: 0; position: absolute; inset: 0; width: 100%; height: 100%; cursor: pointer; }
          .inline-create-row:hover { background: ${HOVER}; }
          .inline-create-save:focus-visible { outline: 2px solid ${BLUE}; outline-offset: 2px; }
        `}</style>

        {/* Title + Save */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <input
            ref={(el) => { fieldRefs.current.title = el; }}
            aria-label="Task name"
            aria-invalid={error?.field === 'title'}
            aria-describedby={error?.field === 'title' ? errorId : undefined}
            placeholder="Task name..."
            enterKeyHint="next"
            value={draft.title}
            maxLength={255}
            onChange={(e) => update({ title: e.target.value }, 'title')}
            onFocus={() => setActive('title')}
            onBlur={() => setActive(null)}
            onKeyDown={onTitleKey}
            style={{
              flex: 1,
              minWidth: 0,
              height: isMobile ? 44 : 32,
              border: 'none',
              outline: 'none',
              background: 'transparent',
              padding: 0,
              fontSize: isMobile ? 16 : 'var(--text-body)',
              fontWeight: 600,
              color: TEXT,
              fontFamily: tokens.fontFamily.sans,
            }}
          />
          <button
            ref={saveRef}
            type="button"
            className="inline-create-save"
            onClick={() => void submit()}
            onKeyDown={onSaveKey}
            disabled={submitting}
            aria-disabled={!allFilled}
            title={allFilled ? 'Create task (Enter)' : 'Fill in every field to create the task'}
            style={{
              flex: 'none',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 4,
              minWidth: 64,
              height: isMobile ? 40 : 28,
              padding: '0 10px',
              border: 'none',
              borderRadius: 6,
              background: allFilled ? BLUE : '#E9EBEE',
              color: allFilled ? '#FFFFFF' : MUTED,
              fontSize: 'var(--text-small)',
              fontWeight: 600,
              fontFamily: tokens.fontFamily.sans,
              cursor: submitting ? 'progress' : 'pointer',
              transition: 'background-color 150ms ease, color 150ms ease',
            }}
          >
            {submitting ? (
              <span
                aria-label="Creating"
                style={{ width: 12, height: 12, border: '2px solid currentColor', borderRightColor: 'transparent', borderRadius: '50%', animation: 'spin 0.7s linear infinite' }}
              />
            ) : (
              <>
                Save <CornerDownLeft size={12} aria-hidden />
              </>
            )}
          </button>
        </div>

        <div style={{ height: 6 }} />

        {/* Assignee */}
        <div className="inline-create-row" style={rowStyle('assignee')}>
          {selectedMember && active !== 'assignee' ? avatar(selectedMember) : <UserCircle2 size={18} color={MUTED} aria-hidden />}
          <input
            ref={(el) => { fieldRefs.current.assignee = el; }}
            role="combobox"
            aria-label="Assignee"
            aria-expanded={active === 'assignee'}
            aria-controls={`${errorId}-assignees`}
            aria-activedescendant={active === 'assignee' && filteredMembers[highlight] ? `${errorId}-m-${filteredMembers[highlight].user_id}` : undefined}
            aria-invalid={error?.field === 'assignee'}
            aria-describedby={error?.field === 'assignee' ? errorId : undefined}
            autoComplete="off"
            enterKeyHint="next"
            placeholder={active === 'assignee' ? 'Search people...' : 'Add assignee'}
            value={active === 'assignee' ? query : selectedMember?.name ?? ''}
            onFocus={() => {
              setActive('assignee');
              setQuery('');
              const idx = assignable.findIndex((m) => m.user_id === draft.assigneeId);
              setHighlight(idx >= 0 ? idx : 0);
            }}
            onChange={(e) => {
              setActive('assignee');
              setQuery(e.target.value);
              setHighlight(0);
            }}
            onBlur={() => {
              setActive(null);
              setQuery('');
            }}
            onKeyDown={onAssigneeKey}
            style={rowInput}
          />
        </div>
        {active === 'assignee' && (
          <ul id={`${errorId}-assignees`} role="listbox" aria-label="People" style={listStyle}>
            {filteredMembers.length === 0 ? (
              <li style={{ padding: '6px 8px', fontSize: 'var(--text-small)', color: MUTED }}>No one matches &ldquo;{query.trim()}&rdquo;</li>
            ) : (
              filteredMembers.map((member, i) => (
                <li
                  key={member.user_id}
                  id={`${errorId}-m-${member.user_id}`}
                  role="option"
                  aria-selected={member.user_id === draft.assigneeId}
                  onMouseEnter={() => setHighlight(i)}
                  // Keep focus in the input so the click doesn't count as leaving it.
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => pickMember(member)}
                  style={optionStyle(i === highlight, member.user_id === draft.assigneeId)}
                >
                  {avatar(member)}
                  <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={member.email}>
                    {member.name}
                  </span>
                  {member.user_id === draft.assigneeId && <Check size={14} color={BLUE} aria-hidden />}
                </li>
              ))
            )}
          </ul>
        )}

        {/* Due date */}
        <div className="inline-create-row" style={rowStyle('due')}>
          <CalendarDays size={18} color={MUTED} aria-hidden />
          <div style={{ position: 'relative', flex: 1, minWidth: 0 }}>
            <input
              ref={(el) => { fieldRefs.current.due = el; }}
              type="date"
              className="inline-create-date"
              aria-label="Due date (DD/MM/YYYY)"
              aria-invalid={error?.field === 'due'}
              aria-describedby={error?.field === 'due' ? errorId : undefined}
              min={todayLocal()}
              value={draft.due}
              onFocus={() => setActive('due')}
              onBlur={() => setActive(null)}
              onChange={(e) => {
                const next = { ...draft, due: e.target.value };
                update({ due: e.target.value }, 'due');
                // Phones pick from a native wheel with no Enter key: a valid pick moves on.
                if (isMobile && !validate('due', next)) commit('due', next);
              }}
              onKeyDown={onDueKey}
              style={{
                ...rowInput,
                width: '100%',
                position: 'relative',
                // The native control shows while editing; otherwise a readable label sits over it.
                color: active === 'due' ? TEXT : 'transparent',
              }}
            />
            {active !== 'due' && (
              <span
                aria-hidden
                style={{
                  position: 'absolute',
                  inset: 0,
                  display: 'flex',
                  alignItems: 'center',
                  pointerEvents: 'none',
                  fontSize: isMobile ? 16 : 'var(--text-small)',
                  color: draft.due ? TEXT : MUTED,
                }}
              >
                {draft.due ? `Due ${formatDue(draft.due)}` : 'Add due date'}
              </span>
            )}
          </div>
        </div>

        {/* Priority */}
        <div className="inline-create-row" style={rowStyle('priority')}>
          <span aria-hidden style={{ width: 18, flex: 'none', display: 'inline-flex', justifyContent: 'center' }}>
            <PriorityDot color={draft.priority ? priorityColor(draft.priority) : null} size={10} />
          </span>
          <button
            ref={(el) => { fieldRefs.current.priority = el; }}
            type="button"
            role="combobox"
            aria-label="Priority"
            aria-haspopup="listbox"
            aria-expanded={active === 'priority'}
            aria-controls={`${errorId}-priorities`}
            aria-activedescendant={active === 'priority' ? `${errorId}-p-${PRIORITY_OPTIONS[highlight]?.value}` : undefined}
            aria-invalid={error?.field === 'priority'}
            aria-describedby={error?.field === 'priority' ? errorId : undefined}
            onFocus={() => {
              setActive('priority');
              const idx = PRIORITY_OPTIONS.findIndex((o) => o.value === draft.priority);
              setHighlight(idx >= 0 ? idx : 2);
            }}
            onBlur={() => setActive(null)}
            onClick={() => setActive('priority')}
            onKeyDown={onPriorityKey}
            style={{ ...rowInput, textAlign: 'left', color: draft.priority ? TEXT : MUTED }}
          >
            {draft.priority ? PRIORITY_OPTIONS.find((o) => o.value === draft.priority)?.label : 'Add priority'}
          </button>
        </div>
        {active === 'priority' && (
          <ul id={`${errorId}-priorities`} role="listbox" aria-label="Priorities" style={listStyle}>
            {PRIORITY_OPTIONS.map((option, i) => (
              <li
                key={option.value}
                id={`${errorId}-p-${option.value}`}
                role="option"
                aria-selected={option.value === draft.priority}
                onMouseEnter={() => setHighlight(i)}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pickPriority(option.value)}
                style={optionStyle(i === highlight, option.value === draft.priority)}
              >
                <PriorityDot color={priorityColor(option.value)} size={10} />
                <span style={{ flex: 1 }}>{option.label}</span>
                <kbd style={{ fontSize: 'var(--text-caption)', color: MUTED, fontFamily: tokens.fontFamily.sans }}>{i + 1}</kbd>
              </li>
            ))}
          </ul>
        )}

        {/* One message at a time: the error, else a hint for the next keystroke. */}
        <div
          id={errorId}
          role="status"
          aria-live="polite"
          style={{
            marginTop: error ? 4 : 0,
            fontSize: 'var(--text-caption)',
            color: error ? '#AE2E24' : MUTED,
          }}
        >
          {error ? error.message : null}
        </div>
      </div>
    );
  },
);
