import React from 'react';
import { tokens } from '../../design-system/tokens';
import { Avatar } from '../../design-system/components';
import { Lock } from 'lucide-react';
import { Select, Tooltip } from '../ui';
import { todayLocal } from '../../lib/date';
import { DatePicker } from '@/components/ui/DatePicker';
import { ProjectMember, Label } from '../../lib/api/settings';
import { EpicListItem } from '../../lib/api/epics';
import { Sprint } from '../../lib/api/sprints';
import { Ticket, TicketUpdateData } from '../../lib/api/tickets';
import { MergeRequestField } from './MergeRequestField';
import { DetailRow } from './DetailRow';
import { LabelPicker } from './LabelPicker';
import { readValueStyle, readEmptyStyle } from './utils';

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000';

interface DetailsRailProps {
  /** Phone layout: a full-width section in the page flow instead of a side rail. */
  stacked?: boolean;
  ticket: Ticket;
  projectId: number;
  ticketId: number;
  isAdmin: boolean;
  isMember: boolean;
  /** May change ticket fields. Defaults to isAdmin || isMember. */
  canEdit?: boolean;
  /** May set or change the due date (Edit access). Defaults to canEdit. */
  canEditDueDate?: boolean;
  user: { id: number } | null;
  members: ProjectMember[];
  labels: Label[];
  setLabels: React.Dispatch<React.SetStateAction<Label[]>>;
  epics: EpicListItem[];
  sprints: Sprint[];
  editAssigneeId: number | null;
  setEditAssigneeId: React.Dispatch<React.SetStateAction<number | null>>;
  editLabelIds: number[];
  setEditLabelIds: React.Dispatch<React.SetStateAction<number[]>>;
  editEpicId: number | null;
  setEditEpicId: React.Dispatch<React.SetStateAction<number | null>>;
  editSprintId: number | null;
  setEditSprintId: React.Dispatch<React.SetStateAction<number | null>>;
  editDueDate: string;
  setEditDueDate: React.Dispatch<React.SetStateAction<string>>;
  editMergeRequestUrl: string;
  setEditMergeRequestUrl: React.Dispatch<React.SetStateAction<string>>;
  mrError: string | null;
  setMrError: React.Dispatch<React.SetStateAction<string | null>>;
  loadTicketData: (options?: { silent?: boolean }) => void;
  saveFieldDirectly: (updates: TicketUpdateData) => void;
}

/** Right-column metadata rail: assignee, labels, epic, sprint, due date and the
 *  merge-request field, each editable in place. */
export function DetailsRail({
  ticket, projectId, ticketId, isAdmin, isMember, canEdit: canEditProp, canEditDueDate: canEditDueDateProp, user,
  members, labels, setLabels, epics, sprints,
  editAssigneeId, setEditAssigneeId, editLabelIds, setEditLabelIds,
  editEpicId, setEditEpicId, editSprintId, setEditSprintId,
  editDueDate, setEditDueDate, editMergeRequestUrl, setEditMergeRequestUrl,
  mrError, setMrError, loadTicketData, saveFieldDirectly, stacked = false,
}: DetailsRailProps) {
  const canEdit = canEditProp ?? (isAdmin || isMember);
  const canEditDueDate = canEditDueDateProp ?? canEdit;
  return (
              <div
                style={{
                  flex: stacked ? 'none' : '0 0 280px',
                  minWidth: 0,
                  overflowY: stacked ? 'visible' : 'auto',
                  overflowX: 'hidden',
                  boxSizing: 'border-box',
                  padding: stacked ? '16px' : '32px 16px',
                  margin: stacked ? '0 -16px 24px' : undefined,
                  borderTop: stacked ? `1px solid ${tokens.colors.neutral[200]}` : undefined,
                  borderBottom: stacked ? `1px solid ${tokens.colors.neutral[200]}` : undefined,
                  backgroundColor: tokens.colors.neutral[50],
                }}
              >
                {/* Header: title on the left, an explicit Edit / Save·Cancel affordance
                    on the right so it's obvious the rail is editable (and when it isn't). */}
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    margin: '0 0 20px',
                    minHeight: 28,
                  }}
                >
                  <h4
                    style={{
                      margin: 0,
                      fontSize: 'var(--text-caption)',
                      fontWeight: 600,
                      color: tokens.colors.neutral[600],
                      textTransform: 'uppercase',
                      letterSpacing: '1px',
                    }}
                  >
                    Details
                  </h4>

                </div>

                {/* One compact row per field — always editable for members/admins via
                    ghost-quiet controls that reveal on hover; read-only span for viewers. */}
                <div style={{ display: 'flex', flexDirection: 'column' }}>
                  <DetailRow label="Assignee">
                    {canEdit ? (
                      <Select<number>
                        value={editAssigneeId}
                        onChange={(next) => {
                          setEditAssigneeId(next);
                          const member = next ? members.find((m) => m.user_id === next) : null;
                          saveFieldDirectly({ assignee_email: member?.email ?? null });
                        }}
                        options={members.map((member) => ({
                          value: member.user_id,
                          label: member.name || member.email,
                        }))}
                        clearable
                        clearLabel="Unassigned"
                        placeholder="Unassigned"
                        emptyLabel="Unassigned"
                        ariaLabel="Assignee"
                        size="sm"
                        variant="ghost"
                        minMenuWidth={260}
                        renderTrigger={(option) =>
                          option ? (
                            <span style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                              <Avatar name={option.label} size={20} />
                              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                {option.label}
                              </span>
                            </span>
                          ) : (
                            <span style={{ color: tokens.colors.neutral[500] }}>Unassigned</span>
                          )
                        }
                      />
                    ) : ticket.assignee ? (
                      <span style={readValueStyle}>
                        <Avatar name={ticket.assignee.name} size={20} />
                        {ticket.assignee.name}
                      </span>
                    ) : (
                      <span style={readEmptyStyle}>Unassigned</span>
                    )}
                  </DetailRow>

                  <DetailRow label="Epic">
                    {canEdit ? (
                      <Select<number>
                        value={editEpicId}
                        onChange={(next) => {
                          setEditEpicId(next);
                          saveFieldDirectly({ epic_id: next });
                        }}
                        options={epics.map((epic) => ({ value: epic.id, label: epic.title }))}
                        clearable
                        clearLabel="No epic"
                        placeholder="No epic"
                        emptyLabel="No epic"
                        ariaLabel="Epic"
                        size="sm"
                        variant="ghost"
                        minMenuWidth={260}
                      />
                    ) : (
                      <span style={ticket.epic_id ? readValueStyle : readEmptyStyle}>
                        {epics.find((e) => e.id === ticket.epic_id)?.title || 'No epic'}
                      </span>
                    )}
                  </DetailRow>

                  <DetailRow label="Sprint">
                    {canEdit ? (
                      <Select<number>
                        value={editSprintId}
                        onChange={(next) => {
                          setEditSprintId(next);
                          saveFieldDirectly({ sprint_id: next });
                        }}
                        options={sprints.map((sprint) => ({ value: sprint.id, label: sprint.name }))}
                        clearable
                        clearLabel="No sprint"
                        placeholder="No sprint"
                        emptyLabel="No sprint"
                        ariaLabel="Sprint"
                        size="sm"
                        variant="ghost"
                        minMenuWidth={260}
                      />
                    ) : (
                      <span style={ticket.sprint_id ? readValueStyle : readEmptyStyle}>
                        {sprints.find((s) => s.id === ticket.sprint_id)?.name || 'No sprint'}
                      </span>
                    )}
                  </DetailRow>

                  <DetailRow label="Labels" align="flex-start">
                    {canEdit ? (
                      <LabelPicker
                        projectId={projectId}
                        labels={labels}
                        onLabelsChange={setLabels}
                        selectedIds={editLabelIds}
                        onChange={(next, knownLabels = labels) => {
                          setEditLabelIds(next);
                          const labelNames = next
                            .map((id) => knownLabels.find((l) => l.id === id)?.name)
                            .filter((n): n is string => n !== undefined);
                          saveFieldDirectly({ labels: labelNames });
                        }}
                      />
                    ) : (ticket.labels || []).length > 0 ? (
                      <span style={{ ...readValueStyle, flexWrap: 'wrap', gap: 4 }}>
                        {(ticket.labels || []).map((name) => (
                          <span
                            key={name}
                            style={{
                              fontSize: 'var(--text-caption)',
                              padding: '2px 8px',
                              borderRadius: 10,
                              background: labels.find((l) => l.name === name)?.color || tokens.colors.neutral[200],
                              color: tokens.colors.neutral[900],
                            }}
                          >
                            {name}
                          </span>
                        ))}
                      </span>
                    ) : (
                      <span style={readEmptyStyle}>No labels</span>
                    )}
                  </DetailRow>

                  {/* Only users with Edit access can set or change the due date. */}
                  <DetailRow label="Due date">
                    {canEditDueDate ? (
                      <DatePicker
                        value={editDueDate ? editDueDate.slice(0, 10) : ''}
                        min={todayLocal()}
                        aria-label="Due date"
                        placeholder="Add due date"
                        hint="due"
                        // An empty due date is never saved, so don't offer Clear.
                        clearable={false}
                        // Picking a date saves it straight away (once); the old input saved on blur.
                        onChange={(v) => {
                          const next = v ? `${v}T00:00:00Z` : '';
                          setEditDueDate(next);
                          if (next) saveFieldDirectly({ due_date: next });
                        }}
                        style={{
                          width: '100%',
                          height: 30,
                          padding: '0 8px',
                          border: `1px solid ${tokens.colors.neutral[300]}`,
                          borderRadius: 4,
                          fontSize: 'var(--text-body)',
                          background: '#fff',
                        }}
                      />
                    ) : (
                      <span style={ticket.due_date ? readValueStyle : readEmptyStyle}>
                        {ticket.due_date
                          ? new Date(ticket.due_date).toLocaleDateString(undefined, {
                              day: '2-digit',
                              month: 'short',
                              year: 'numeric',
                            })
                          : 'No due date'}
                        {canEdit && (
                          <Tooltip content="You need Edit access to change the due date. Ask a project admin.">
                            <span tabIndex={0} aria-label="Due date is locked" style={{ display: 'inline-flex', marginLeft: 6, color: tokens.colors.neutral[400], cursor: 'help' }}>
                              <Lock size={12} />
                            </span>
                          </Tooltip>
                        )}
                      </span>
                    )}
                  </DetailRow>

                  <DetailRow label="Reporter">
                    <span style={readValueStyle}>
                      <Avatar name={ticket.reporter?.name || 'Unknown'} size={20} />
                      {ticket.reporter?.name || 'Unknown'}
                    </span>
                  </DetailRow>

                  <DetailRow label="Merge request" align="flex-start">
                    <MergeRequestField key={ticketId} value={editMergeRequestUrl} savedValue={ticket.merge_request_url || ''} editable={canEdit} error={mrError} onChange={setEditMergeRequestUrl} onError={setMrError} onSave={value => saveFieldDirectly({ merge_request_url: value })} />
                  </DetailRow>

                </div>

                {/* HIDDEN (open-source launch): divider + Time Tracking section (heading, Log Work button, TimeTrackingBar) */}

                {/* HIDDEN (open-source launch): Worklogs collapsible list in right panel
                {worklogs.length > 0 && (
                  <div style={{ marginBottom: 24 }}>
                    <details open={showWorklogsExpanded} onToggle={...}>
                      ... worklog entries ...
                    </details>
                  </div>
                )}
                */}

                {/* Divider */}
                <div
                  style={{
                    height: 1,
                    backgroundColor: tokens.colors.neutral[200],
                    margin: '24px 0',
                  }}
                />

                {/* Watchers */}
                <div style={{ marginBottom: 20 }}>
                  <label style={{ display: 'block', fontSize: 'var(--text-caption)', fontWeight: 600, color: tokens.colors.neutral[600], marginBottom: 8 }}>
                    WATCHERS
                  </label>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 8 }}>
                    {ticket.watchers?.map((watcher: any) => (
                      <div
                        key={watcher.user_id}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 6,
                          padding: '4px 8px',
                          backgroundColor: tokens.colors.neutral[100],
                          borderRadius: 6,
                          fontSize: 'var(--text-small)',
                        }}
                      >
                        <div
                          style={{
                            width: 20,
                            height: 20,
                            borderRadius: '50%',
                            backgroundColor: tokens.colors.primary[500],
                            color: 'white',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            fontSize: 'var(--text-caption)',
                            fontWeight: 600,
                          }}
                        >
                          {watcher.initials}
                        </div>
                        <span>{watcher.name}</span>
                      </div>
                    )) || []}
                  </div>
                  {(isAdmin || isMember) && (
                    <button
                      onClick={async () => {
                        try {
                          const isWatching = ticket.watchers?.some((w: any) => w.user_id === user?.id);
                          const endpoint = isWatching
                            ? `${API_URL}/projects/${projectId}/issues/${ticketId}/watch`
                            : `${API_URL}/projects/${projectId}/issues/${ticketId}/watch`;

                          const response = await fetch(endpoint, {
                            method: isWatching ? 'DELETE' : 'POST',
                            credentials: 'include',
                          });

                          if (response.ok) {
                            // Refresh ticket data
                            loadTicketData({ silent: true });
                          }
                        } catch (error) {
                          console.error('Error updating watchers:', error);
                        }
                      }}
                      style={{
                        padding: '6px 12px',
                        fontSize: 'var(--text-body)',
                        fontWeight: 500,
                        color: tokens.colors.primary[600],
                        backgroundColor: 'white',
                        border: `1px solid ${tokens.colors.neutral[300]}`,
                        borderRadius: 6,
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        gap: 6,
                      }}
                    >
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                      </svg>
                      {ticket.watchers?.some((w: any) => w.user_id === user?.id) ? 'Stop watching' : 'Start watching'}
                    </button>
                  )}
                </div>

                {/* Dates Section */}
                <h4
                  style={{
                    margin: '32px 0 20px',
                    fontSize: 'var(--text-caption)',
                    fontWeight: 600,
                    color: tokens.colors.neutral[600],
                    textTransform: 'uppercase',
                    letterSpacing: '1px',
                  }}
                >
                  Dates
                </h4>

                {/* Created */}
                <div style={{ marginBottom: 16 }}>
                  <label style={{ display: 'block', fontSize: 'var(--text-caption)', fontWeight: 600, color: tokens.colors.neutral[600], marginBottom: 6 }}>
                    CREATED
                  </label>
                  <div style={{ fontSize: 'var(--text-body)', color: tokens.colors.neutral[700] }}>
                    {new Date(ticket.created_at).toLocaleDateString('en-US', {
                      month: 'short',
                      day: 'numeric',
                      year: 'numeric',
                    })}
                  </div>
                </div>

                {/* Updated */}
                <div style={{ marginBottom: 16 }}>
                  <label style={{ display: 'block', fontSize: 'var(--text-caption)', fontWeight: 600, color: tokens.colors.neutral[600], marginBottom: 6 }}>
                    UPDATED
                  </label>
                  <div style={{ fontSize: 'var(--text-body)', color: tokens.colors.neutral[700] }}>
                    {ticket.updated_at ? new Date(ticket.updated_at).toLocaleDateString('en-US', {
                      month: 'short',
                      day: 'numeric',
                      year: 'numeric',
                    }) : 'N/A'}
                  </div>
                </div>

                {/* Resolved - only show if ticket is in Done status */}
                {ticket.status_name?.toLowerCase().includes('done') && (
                  <div style={{ marginBottom: 16 }}>
                    <label style={{ display: 'block', fontSize: 'var(--text-caption)', fontWeight: 600, color: tokens.colors.neutral[600], marginBottom: 6 }}>
                      RESOLVED
                    </label>
                    <div style={{ fontSize: 'var(--text-body)', color: tokens.colors.success[600] }}>
                      {ticket.updated_at ? new Date(ticket.updated_at).toLocaleDateString('en-US', {
                        month: 'short',
                        day: 'numeric',
                        year: 'numeric',
                      }) : 'N/A'}
                    </div>
                  </div>
                )}
              </div>
  );
}
