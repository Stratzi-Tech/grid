'use client';

import React, { useState, useEffect } from 'react';
import { useProjectIdParam } from '../../../../../../hooks/useProjectContext';
import { SettingsPanel, SettingsNotice, settingsStyles as s } from '@/components/projectSettings/SettingsUI';
import { ButtonCore } from '@/components/ui';
import { Plus, Pencil, Trash2, Check, X, GripVertical, GitBranch, ArrowUp, ArrowDown } from 'lucide-react';
import { workflowAPI, WorkflowStatus } from '../../../../../../lib/api/settings';
import { ConfirmDialog } from '../../../../../../components/ui';

interface EditingStatus {
  id: number;
  name: string;
}

/**
 * Renaming a status is not cosmetic. Several backend rules still recognise statuses
 * by name — DONE_STATUS_NAMES in routes/tickets.py decides what counts as done and
 * when completed_at is set, and EVIDENCE_REQUIRED_STATUS_NAMES decides which moves
 * demand a merge request link or a comment. A rename that leaves those lists behind
 * silently changes project behaviour, so it is worth a sentence before it happens.
 */
const RENAME_WARNING =
  'Reports, done-detection and the review evidence check still match some statuses by name. Renaming one can silently change how this project behaves.';

export default function WorkflowSettings() {
  const projectId = useProjectIdParam();
  const [statuses, setStatuses] = useState<WorkflowStatus[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editingStatus, setEditingStatus] = useState<EditingStatus | null>(null);
  const [draggedIndex, setDraggedIndex] = useState<number | null>(null);
  const [pendingRename, setPendingRename] = useState<{ id: number; from: string; to: string } | null>(null);
  const [pendingDelete, setPendingDelete] = useState<number | null>(null);
  // Dragging now only rearranges the list on screen. The order is written when the
  // admin says so, which also gives them a way to back out of a misdrop.
  const [savedOrder, setSavedOrder] = useState<number[]>([]);

  // Load statuses when project ID changes
  useEffect(() => {
    if (projectId) {
      loadStatuses();
    }
  }, [projectId]);

  const loadStatuses = async () => {
    if (!projectId) return;
    try {
      setLoading(true);
      setError(null);
      const data = await workflowAPI.getStatuses(projectId);
      setSavedOrder(data.map((s) => s.id));
      setStatuses(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load workflow statuses');
      console.error('Error loading workflow statuses:', err);
    } finally {
      setLoading(false);
    }
  };

  const handleAddStatus = async () => {
    try {
      setSaving(true);
      setError(null);

      // Calculate next position
      const nextPosition = statuses.length > 0
        ? Math.max(...statuses.map(s => s.position)) + 1
        : 1;

      if (!projectId) return;
      const newStatus = await workflowAPI.createStatus(projectId, {
        name: `New Status`,
        color: '#dbeafe',
        position: nextPosition
      });

      setStatuses([...statuses, newStatus]);
      setSavedOrder(order => [...order, newStatus.id]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add status');
      console.error('Error adding status:', err);
    } finally {
      setSaving(false);
    }
  };

  const handleEditClick = (status: WorkflowStatus) => {
    setEditingStatus({ id: status.id, name: status.name });
  };

  const handleCancelEdit = () => {
    setEditingStatus(null);
  };

  // The tick now asks first. A no-op rename skips the dialog: confirming that
  // nothing will happen is just friction.
  const handleSaveEdit = () => {
    if (!editingStatus) return;
    const current = statuses.find((s) => s.id === editingStatus.id);
    const name = editingStatus.name.trim();
    if (!name || name === current?.name) {
      setEditingStatus(null);
      return;
    }
    setPendingRename({ id: editingStatus.id, from: current?.name ?? '', to: name });
  };

  const confirmRename = async () => {
    if (!pendingRename) return;
    const editingStatus = { id: pendingRename.id, name: pendingRename.to };

    try {
      setSaving(true);
      setError(null);

      if (!projectId) return;
      const updatedStatus = await workflowAPI.updateStatus(
        projectId,
        editingStatus.id,
        { name: editingStatus.name }
      );

      setStatuses(statuses.map(s => s.id === editingStatus.id ? updatedStatus : s));
      setEditingStatus(null);
      setPendingRename(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update status');
      console.error('Error updating status:', err);
    } finally {
      setSaving(false);
    }
  };

  const confirmDelete = async () => {
    if (pendingDelete === null) return;
    const statusId = pendingDelete;

    try {
      setDeleting(statusId);
      setError(null);

      if (!projectId) return;
      await workflowAPI.deleteStatus(projectId, statusId);
      setStatuses(statuses.filter(s => s.id !== statusId));
      setSavedOrder(order => order.filter(id => id !== statusId));
      setPendingDelete(null);
    } catch (err) {
      // The server refuses to delete a status that tickets still use, and says how
      // many. Keep the dialog open so the message lands next to the action.
      setError(err instanceof Error ? err.message : 'Failed to delete status');
      console.error('Error deleting status:', err);
    } finally {
      setDeleting(null);
    }
  };

  const moveStatus = (index: number, direction: number) => {
    setStatuses(current => {
      const next = [...current];
      [next[index], next[index + direction]] = [next[index + direction], next[index]];
      return next;
    });
  };

  const handleDragStart = (index: number) => {
    setDraggedIndex(index);
  };

  const handleDragOver = (e: React.DragEvent, index: number) => {
    e.preventDefault();
    if (draggedIndex === null || draggedIndex === index) return;

    const newStatuses = [...statuses];
    const draggedItem = newStatuses[draggedIndex];
    newStatuses.splice(draggedIndex, 1);
    newStatuses.splice(index, 0, draggedItem);

    setStatuses(newStatuses);
    setDraggedIndex(index);
  };

  const handleDragEnd = () => {
    setDraggedIndex(null);
  };

  const orderChanged =
    statuses.length === savedOrder.length &&
    statuses.some((status, index) => status.id !== savedOrder[index]);

  const revertOrder = () => {
    const byId = new Map(statuses.map((s) => [s.id, s]));
    setStatuses(savedOrder.map((id) => byId.get(id)!).filter(Boolean));
  };

  const saveOrder = async () => {
    try {
      setSaving(true);
      setError(null);
      if (!projectId) return;

      await Promise.all(
        statuses.map((status, index) =>
          workflowAPI.updateStatus(projectId, status.id, { position: index + 1 })
        )
      );

      await loadStatuses();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to reorder statuses');
      console.error('Error reordering statuses:', err);
      // Fall back to the server's order rather than leaving the screen lying.
      await loadStatuses();
    } finally {
      setSaving(false);
    }
  };

  if (!projectId) return null;
  return <div className={s.stack}>
    {error && <SettingsNotice kind="error">{error}</SettingsNotice>}
    <SettingsPanel title="Issue statuses" description="Drag to reorder, or use the arrows. Apply the order when you’re ready." icon={<GitBranch size={17} />} action={<span className={s.status}>{statuses.length} stages</span>} footer={<>
      <span className={s.footerText}>{orderChanged ? 'You have an unsaved status order' : 'Statuses appear in this order on your board.'}</span>
      <div className={s.actions}>{orderChanged && <><ButtonCore onClick={revertOrder} disabled={saving}>Discard order</ButtonCore><ButtonCore variant="primary" onClick={saveOrder} loading={saving}>Save order</ButtonCore></>}
      <ButtonCore variant="secondary" onClick={handleAddStatus} disabled={saving || loading || orderChanged} leftIcon={<Plus size={14} />}>Add status</ButtonCore></div>
    </>}>
      {loading ? <div className={s.empty} role="status">Loading workflow…</div> : <div className={s.statusList}>{statuses.map((status, index) => <div key={status.id} className={`${s.statusRow} ${draggedIndex === index ? s.dragging : ''}`} draggable={!editingStatus && !saving} onDragStart={() => handleDragStart(index)} onDragOver={e => { if (!saving && !editingStatus) handleDragOver(e, index); }} onDragEnd={handleDragEnd}>
        <GripVertical size={16} className={s.grip} aria-hidden="true" /><span className={s.orderNumber}>{String(index + 1).padStart(2, '0')}</span>
        <span className={s.colorDot} style={{ background: status.color || '#8993a4' }} />
        {editingStatus?.id === status.id ? <input className={s.control} style={{ flex: 1, width: 0 }} aria-label="Status name" value={editingStatus.name} onChange={e => setEditingStatus({ ...editingStatus, name: e.target.value })} autoFocus onKeyDown={e => { if (e.key === 'Enter') handleSaveEdit(); if (e.key === 'Escape') handleCancelEdit(); }} /> : <span className={s.statusName}>{status.name}</span>}
        <div className={s.actions}>
          {editingStatus?.id === status.id ? <><button type="button" className={s.iconButton} aria-label="Save status name" onClick={handleSaveEdit} disabled={saving}><Check size={15} /></button><button type="button" className={s.iconButton} aria-label="Cancel editing" onClick={handleCancelEdit} disabled={saving}><X size={15} /></button></> : <>
            <button type="button" className={s.iconButton} aria-label={`Move ${status.name} up`} disabled={index === 0 || saving || !!editingStatus} onClick={() => moveStatus(index, -1)}><ArrowUp size={14} /></button>
            <button type="button" className={s.iconButton} aria-label={`Move ${status.name} down`} disabled={index === statuses.length - 1 || saving || !!editingStatus} onClick={() => moveStatus(index, 1)}><ArrowDown size={14} /></button>
            <button type="button" className={s.iconButton} aria-label={`Rename ${status.name}`} onClick={() => handleEditClick(status)} disabled={saving}><Pencil size={14} /></button>
            <button type="button" className={`${s.iconButton} ${s.deleteButton}`} aria-label={`Delete ${status.name}`} onClick={() => setPendingDelete(status.id)} disabled={saving || deleting !== null || orderChanged}><Trash2 size={14} /></button>
          </>}
        </div>
      </div>)}</div>}
      {!loading && !statuses.length && !error && <div className={s.empty}>No statuses yet. Add the first stage of your workflow.</div>}
    </SettingsPanel>
      <ConfirmDialog
        isOpen={pendingRename !== null}
        title="Rename this status?"
        confirmLabel="Rename"
        busy={saving}
        onConfirm={confirmRename}
        onCancel={() => setPendingRename(null)}
      >
        <p style={{ margin: '0 0 12px' }}>
          &ldquo;{pendingRename?.from}&rdquo; becomes &ldquo;{pendingRename?.to}&rdquo; for everyone
          working on this project.
        </p>
        <p style={{ margin: 0, color: '#974F0C' }}>{RENAME_WARNING}</p>
      </ConfirmDialog>

      <ConfirmDialog
        isOpen={pendingDelete !== null}
        title="Delete this status?"
        confirmLabel="Delete status"
        destructive
        busy={deleting !== null}
        onConfirm={confirmDelete}
        onCancel={() => setPendingDelete(null)}
      >
        <p style={{ margin: '0 0 12px' }}>
          &ldquo;{statuses.find((s) => s.id === pendingDelete)?.name}&rdquo; will be removed from
          this project&rsquo;s workflow. This cannot be undone.
        </p>
        <p style={{ margin: 0 }}>
          If any ticket is still in this status the server will refuse, and say how many.
        </p>
      </ConfirmDialog>
  </div>;
}
