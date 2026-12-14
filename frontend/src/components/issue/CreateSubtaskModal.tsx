'use client';

import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X, GitBranch, Plus } from 'lucide-react';
import { ButtonCore, Select, ConfirmDialog } from '@/components/ui';
import { apiErrorMessage } from '../../lib/api/client';
import { subtasksAPI, SubtaskPriority } from '../../lib/api/subtasks';
import { RichEditor } from '../editor/RichEditor';
import { membersAPI, ProjectMember } from '../../lib/api/settings';
import { tokens } from '../../design-system/tokens';
import s from '../createIssue/CreateIssueModal.module.css';
import inlineStyles from './InlineSubtask.module.css';
import fields from '../createIssue/CreateIssueFields.module.css';
import { PRIORITY_OPTIONS, priorityColor } from '../../lib/priority';
import { todayLocal } from '../../lib/date';
import { useAuth } from '../../hooks/useAuth';
import { DatePicker } from '@/components/ui/DatePicker';

interface CreateSubtaskModalProps {
  isOpen: boolean;
  inline?: boolean;
  onClose: () => void;
  projectId: number;
  parentIssueId: number;
  onSubtaskCreated: (subtaskId: number) => void;
}

export default function CreateSubtaskModal({
  isOpen,
  inline = false,
  onClose,
  projectId,
  parentIssueId,
  onSubtaskCreated,
}: CreateSubtaskModalProps) {
  const inlineForm = useRef<HTMLFormElement>(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [assigneeId, setAssigneeId] = useState<number | null>(null);
  const [priority, setPriority] = useState<SubtaskPriority>('medium');
  const [dueDate, setDueDate] = useState<string>('');
  const [members, setMembers] = useState<ProjectMember[]>([]);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmClose, setConfirmClose] = useState(false);
  const { user } = useAuth();
  // Tracks whether the creator-as-assignee default has been applied for this open cycle.
  const assigneeDefaultedRef = useRef(false);

  useEffect(() => {
    if (isOpen) {
      loadMembers();
      // Reset form when opened
      setTitle('');
      setDescription('');
      setAssigneeId(null);
      assigneeDefaultedRef.current = false;
      setPriority('medium');
      setDueDate('');
      setError(null);
    }
  }, [isOpen, projectId]);

  // Default the assignee to the reporter (the creator). Applied once per open so a manual
  // choice, including "Unassigned", is never overwritten; stays unassigned if the creator
  // isn't a project member.
  useEffect(() => {
    if (!isOpen || assigneeDefaultedRef.current) return;
    if (!user || members.length === 0) return;

    const me = members.find((m) => m.email === user.email);
    if (me) {
      setAssigneeId(me.user_id);
    }
    assigneeDefaultedRef.current = true;
  }, [isOpen, user, members]);

  const loadMembers = async () => {
    try {
      const data = await membersAPI.getMembers(projectId);
      setMembers(data);
    } catch (err) {
      console.error('Failed to load members:', err);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!title.trim()) {
      setError('Title is required');
      return;
    }

    if (dueDate && dueDate < todayLocal()) {
      setError('Due date cannot be in the past');
      return;
    }

    try {
      setCreating(true);
      setError(null);

      // Resolve assignee numeric id to email (API now keys assignee by email).
      const selectedMember = assigneeId
        ? members.find((m) => m.user_id === assigneeId)
        : null;

      const createdSubtask = await subtasksAPI.create(projectId, parentIssueId, {
        title: title.trim(),
        description: description.trim() || undefined,
        // null (not omitted) so the backend's reporter default doesn't override "Unassigned".
        assignee_email: selectedMember?.email ?? null,
        priority,
        due_date: dueDate || undefined,
      });

      onSubtaskCreated(createdSubtask.id);
      onClose();
    } catch (err) {
      console.error('Failed to create subtask:', err);
      setError(apiErrorMessage(err, 'Failed to create subtask'));
    } finally {
      setCreating(false);
    }
  };

  const hasDraft = Boolean(title.trim() || description.replace(/<[^>]*>/g, '').trim() || /<img\b/i.test(description) || assigneeId || priority !== 'medium' || dueDate);
  const requestClose = () => {
    if (creating) return;
    if (hasDraft) setConfirmClose(true);
    else onClose();
  };

  useEffect(() => {
    if (!isOpen) { setConfirmClose(false); return; }
    const overflow = document.body.style.overflow;
    if (!inline) document.body.style.overflow = 'hidden';
    const key = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || document.querySelector('[data-image-preview], [data-link-editor], .rich-expanded-overlay, [role="listbox"]')) return;
      if (inline && !confirmClose && !inlineForm.current?.contains(event.target as Node)) return;
      event.preventDefault(); event.stopImmediatePropagation();
      if (confirmClose) setConfirmClose(false);
      else requestClose();
    };
    window.addEventListener('keydown', key, true);
    return () => { window.removeEventListener('keydown', key, true); if (!inline) document.body.style.overflow = overflow; };
  // requestClose reads the current draft instead of closing over its initial empty state.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, inline, hasDraft, confirmClose, creating, onClose]);

  if (!isOpen) return null;

  if (inline) return (
    <>
      <form ref={inlineForm} className={inlineStyles.form} onSubmit={handleSubmit} onKeyDown={event => event.stopPropagation()} aria-label="Add subtask inline">
        <div className={inlineStyles.row}>
          <GitBranch size={15} color="#8993a4" />
          <input autoFocus aria-label="Subtask title" placeholder="Subtask name…" value={title} onChange={event => setTitle(event.target.value)} disabled={creating} required />
          <ButtonCore type="submit" variant="primary" size="sm" disabled={!title.trim() || creating} loading={creating}>Add</ButtonCore>
          <button type="button" className={s.iconButton} aria-label="Cancel subtask" onClick={requestClose} disabled={creating}><X size={15} /></button>
        </div>
        <details className={inlineStyles.details}>
          <summary>More details</summary>
          <div className={inlineStyles.properties}>
            <label>Priority<Select ariaLabel="Subtask priority" size="sm" value={priority} onChange={value => setPriority(value || 'medium')} options={PRIORITY_OPTIONS.map(option => ({ ...option, color: priorityColor(option.value) }))} searchable={false} disabled={creating} /></label>
            <label>Assignee<Select<number> ariaLabel="Subtask assignee" size="sm" value={assigneeId} onChange={setAssigneeId} options={members.map(member => ({ value: member.user_id, label: member.name, hint: member.role }))} placeholder="Unassigned" clearable clearLabel="Unassigned" searchable searchPlaceholder="Find a teammate…" disabled={creating} /></label>
            <label>Due date · optional<DatePicker aria-label="Due date" className={s.dateInput} hint="due" min={todayLocal()} value={dueDate} onChange={(v) => setDueDate(v)} disabled={creating} /></label>
          </div>
          <section data-description-field>
            <span className={s.fieldLabel}>Description</span>
            <RichEditor format="html" variant="compact" editable={!creating} expandable mentionProjectId={projectId} minHeight={160} value={description} onChange={setDescription} placeholder="Add context for this subtask…" />
          </section>
        </details>
        {error && <p className={inlineStyles.error} role="alert">{error}</p>}
        <span className={inlineStyles.hint}>{creating ? 'Creating subtask…' : 'Enter to create · Esc to cancel'}</span>
      </form>
      <ConfirmDialog isOpen={confirmClose} title="Discard this subtask draft?" confirmLabel="Discard draft" destructive onCancel={() => setConfirmClose(false)} onConfirm={onClose}>Your unsaved text and changes will be lost.</ConfirmDialog>
    </>
  );

  return createPortal(
    <>
      <div className={s.backdrop} style={{ zIndex: 100005 }} onMouseDown={event => { if (event.target === event.currentTarget) requestClose(); }}>
        <form className={s.dialog} role="dialog" aria-modal="true" aria-labelledby="create-subtask-heading" onSubmit={handleSubmit} style={{ fontFamily: tokens.fontFamily.sans }}>
          <header className={s.header}>
            <div className={s.headingGroup}>
              <span className={s.headerIcon}><GitBranch size={18} /></span>
              <div><h2 id="create-subtask-heading">Create subtask</h2><p>Linked to parent ticket #{parentIssueId}</p></div>
            </div>
            <button type="button" className={s.iconButton} onClick={requestClose} disabled={creating} aria-label="Close create subtask"><X size={18} /></button>
          </header>
          {error && <div className={s.error} role="alert">{error}</div>}
          <div className={s.body} inert={creating || confirmClose}>
            <main className={s.composer}>
              <div className={s.destinationRow}>
                <span className={s.hint} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><GitBranch size={14} /> Subtask · Parent ticket #{parentIssueId}</span>
              </div>
              <label className={s.titleLabel} htmlFor="subtask-title">Title <span>*</span></label>
              <input autoFocus id="subtask-title" className={s.titleInput} value={title} onChange={event => setTitle(event.target.value)} placeholder="What needs to be done?" disabled={creating} required />
              <section data-description-field className={fields.descriptionSection}>
                <div className={fields.sectionHeader}><span className={fields.label}>Description</span><span className={fields.hint}>Use / for formatting · @ to mention</span></div>
                <RichEditor format="html" variant="compact" editable={!creating} expandable mentionProjectId={projectId} minHeight={440} value={description} onChange={setDescription} frameStyle={{ border: '1px solid #dfe4ec', borderRadius: 8, background: 'transparent' }} placeholder="Describe this subtask and its expected outcome…" />
              </section>
            </main>
            <aside className={s.properties} aria-label="Subtask properties">
              <div className={s.propertyHeading}><span>Properties</span><span className={s.hint}>Optional</span></div>
              <div className={s.dueField}>
                <label className={s.fieldLabel} htmlFor="subtask-due-date">Due date</label>
                <DatePicker id="subtask-due-date" className={s.dateInput} hint="due" min={todayLocal()} value={dueDate} onChange={(v) => setDueDate(v)} />
                <p className={s.hint}>Optional for subtasks</p>
              </div>
              <div className={s.dueField}>
                <span className={s.fieldLabel}>Priority</span>
                <Select ariaLabel="Subtask priority" size="sm" value={priority} onChange={value => setPriority(value || 'medium')} options={PRIORITY_OPTIONS.map(option => ({ ...option, color: priorityColor(option.value) }))} searchable={false} />
              </div>
              <div className={s.dueField}>
                <span className={s.fieldLabel}>Assignee</span>
                <Select<number> ariaLabel="Subtask assignee" size="sm" value={assigneeId} onChange={setAssigneeId} options={members.map(member => ({ value: member.user_id, label: member.name, hint: member.role }))} placeholder="Unassigned" clearable clearLabel="Unassigned" searchable searchPlaceholder="Find a teammate…" />
              </div>
            </aside>
          </div>
          <footer className={s.footer}>
            <span className={s.footerHint}>{creating ? 'Creating your subtask…' : title.trim() ? 'Ready to create' : 'Add a title to continue'}</span>
            <div className={s.footerActions}>
              <ButtonCore type="button" variant="secondary" onClick={requestClose} disabled={creating}>Cancel</ButtonCore>
              <ButtonCore type="submit" variant="primary" disabled={!title.trim() || creating} loading={creating} leftIcon={<Plus size={15} />}>{creating ? 'Creating…' : 'Create Subtask'}</ButtonCore>
            </div>
          </footer>
        </form>
      </div>
      <ConfirmDialog isOpen={confirmClose} title="Discard this subtask draft?" confirmLabel="Discard draft" destructive onCancel={() => setConfirmClose(false)} onConfirm={onClose}>Your unsaved text and changes will be lost.</ConfirmDialog>
    </>, document.body,
  );
}
