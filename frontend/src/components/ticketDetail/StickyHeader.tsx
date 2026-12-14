import React from 'react';
import { createPortal } from 'react-dom';
import { X, Copy, Eye, ChevronDown, ChevronLeft, Check, Archive, ArchiveRestore, Trash2, MoreHorizontal, Link as LinkIcon } from 'lucide-react';
import { tokens } from '../../design-system/tokens';
import { ButtonCore, useToast } from '../ui';
import { apiFetch } from '../../lib/api/client';
import IssueHierarchyBreadcrumb from '../issue/IssueHierarchyBreadcrumb';
import { PRIORITIES, priorityColor, priorityLabel, type Priority } from '../../lib/priority';
import { Ticket } from '../../lib/api/tickets';
import { WorkflowStatus } from '../../lib/api/settings';
import { EpicListItem } from '../../lib/api/epics';
import { IssueTypePicker, SWITCHABLE_TYPES, type SwitchableType } from './IssueTypePicker';


type MenuPos = { top: number; left: number } | null;

interface StickyHeaderProps {
  /** Phone layout: back arrow on the left, only the essential actions on the right. */
  compact?: boolean;
  ticket: Ticket;
  projectId: number;
  ticketId: number;
  onClose: () => void;
  isAdmin: boolean;
  isMember: boolean;
  /** May change ticket fields. Defaults to isAdmin || isMember. */
  canEdit?: boolean;
  user: { id: number } | null;
  saving: boolean;
  statuses: WorkflowStatus[];
  epics: EpicListItem[];
  editStatusId: number | null;
  editPriority: Priority | undefined;
  parentTicket: Ticket | null;
  currentStatusColor: string;
  canDelete: boolean;
  hasChanges: () => boolean;
  showStatusDropdown: boolean;
  setShowStatusDropdown: React.Dispatch<React.SetStateAction<boolean>>;
  showPriorityDropdown: boolean;
  setShowPriorityDropdown: React.Dispatch<React.SetStateAction<boolean>>;
  showMoreMenu: boolean;
  setShowMoreMenu: React.Dispatch<React.SetStateAction<boolean>>;
  setShowAssigneeDropdown: React.Dispatch<React.SetStateAction<boolean>>;
  setShowLabelsDropdown: React.Dispatch<React.SetStateAction<boolean>>;
  setShowEpicDropdown: React.Dispatch<React.SetStateAction<boolean>>;
  setShowSprintDropdown: React.Dispatch<React.SetStateAction<boolean>>;
  setShowCloneModal: React.Dispatch<React.SetStateAction<boolean>>;
  statusMenuPos: MenuPos;
  setStatusMenuPos: React.Dispatch<React.SetStateAction<MenuPos>>;
  priorityMenuPos: MenuPos;
  setPriorityMenuPos: React.Dispatch<React.SetStateAction<MenuPos>>;
  statusButtonRef: React.RefObject<HTMLButtonElement | null>;
  statusDropdownRef: React.RefObject<HTMLDivElement | null>;
  statusMenuRef: React.RefObject<HTMLDivElement | null>;
  priorityButtonRef: React.RefObject<HTMLButtonElement | null>;
  priorityDropdownRef: React.RefObject<HTMLDivElement | null>;
  priorityMenuRef: React.RefObject<HTMLDivElement | null>;
  moreMenuRef: React.RefObject<HTMLDivElement | null>;
  handleStatusChange: (newStatusId: number) => void;
  handlePriorityChange: (newPriority: Priority) => void;
  handleTypeChange: (newType: SwitchableType) => void;
  handleSave: () => void;
  handleToggleArchive: () => void;
  openDeleteConfirm: () => void;
  handleNavigateToIssue: (issueId: number) => void;
  loadTicketData: (options?: { silent?: boolean }) => void;
}

/** The modal's sticky header: issue key/type/breadcrumb, inline status and
 *  priority pickers, and the actions row (copy, watch, more-menu, save, close). */
export function StickyHeader({
  compact = false,
  ticket, projectId, ticketId, onClose, isAdmin, isMember, canEdit: canEditProp, user, saving,
  statuses, epics, editStatusId, editPriority, parentTicket, currentStatusColor,
  canDelete, hasChanges,
  showStatusDropdown, setShowStatusDropdown, showPriorityDropdown, setShowPriorityDropdown,
  showMoreMenu, setShowMoreMenu, setShowAssigneeDropdown, setShowLabelsDropdown,
  setShowEpicDropdown, setShowSprintDropdown, setShowCloneModal,
  statusMenuPos, setStatusMenuPos, priorityMenuPos, setPriorityMenuPos,
  statusButtonRef, statusDropdownRef, statusMenuRef,
  priorityButtonRef, priorityDropdownRef, priorityMenuRef, moreMenuRef,
  handleStatusChange, handlePriorityChange, handleTypeChange, handleSave, handleToggleArchive,
  openDeleteConfirm, handleNavigateToIssue, loadTicketData,
}: StickyHeaderProps) {
  const canEdit = canEditProp ?? (isAdmin || isMember);
  const toast = useToast();
  const isWatching = Boolean(ticket.watchers?.some((w: any) => w.user_id === user?.id));
  const toggleWatch = async () => {
    try {
      await apiFetch(`/projects/${projectId}/issues/${ticketId}/watch`, { method: isWatching ? 'DELETE' : 'POST' });
      loadTicketData({ silent: true });
    } catch {
      // The global toast has already said why; the button keeps its old state.
    }
  };
  const copyLink = async () => {
    const url = `${window.location.origin}/projects/${projectId}/board?ticketId=${ticketId}`;
    try {
      await navigator.clipboard.writeText(url);
      toast.success('Ticket link copied to clipboard');
    } catch {
      window.prompt('Copy this link:', url);
    }
  };
  return (
            <div
              style={{
                position: 'sticky',
                top: 0,
                zIndex: 100,
                backgroundColor: 'white',
                borderBottom: `1px solid ${tokens.colors.neutral[200]}`,
                flexShrink: 0,
              }}
            >
              {/* Top Header Row */}
              <div
                style={{
                  padding: compact ? '8px 8px 8px 4px' : '16px 32px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  minHeight: compact ? 52 : 60,
                }}
              >
                {/* Left: Issue Key + Type + Breadcrumb */}
                <div style={{ display: 'flex', alignItems: 'center', gap: compact ? 8 : 12, flex: 1, minWidth: 0, overflow: 'hidden' }}>
                  {compact && (
                    <button
                      type="button"
                      onClick={onClose}
                      aria-label="Close ticket"
                      style={{ width: 40, height: 40, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', border: 'none', background: 'none', color: tokens.colors.neutral[700], cursor: 'pointer', borderRadius: 8 }}
                    >
                      <ChevronLeft size={22} />
                    </button>
                  )}
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    {/* Issue Type Badge */}
                    <IssueTypePicker
                      type={ticket.type ?? 'task'}
                      editable={canEdit && (SWITCHABLE_TYPES as readonly string[]).includes(ticket.type ?? 'task')}
                      saving={saving}
                      onChange={handleTypeChange}
                    />

                    {/* Issue Key */}
                    <span
                      style={{
                        fontSize: 'var(--text-body-lg)',
                        fontWeight: 600,
                        color: tokens.colors.neutral[700],
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {ticket.key}
                    </span>
                  </div>

                  {/* Breadcrumb */}
                  {!compact && (() => {
                    const breadcrumbItems: Array<{
                      id: number;
                      key: string;
                      title: string;
                      type: 'epic' | 'story' | 'task' | 'bug';
                    }> = [];

                    // Add epic if exists
                    const epic = epics.find((e) => e.id === ticket.epic_id);
                    if (epic && ticket.epic_id) {
                      breadcrumbItems.push({
                        id: ticket.epic_id,
                        key: epic.key || `EPIC-${ticket.epic_id}`,
                        title: epic.title,
                        type: 'epic' as const,
                      });
                    }

                    // Add parent if exists
                    if (parentTicket && ticket.parent_id) {
                      breadcrumbItems.push({
                        id: ticket.parent_id,
                        key: parentTicket.key,
                        title: parentTicket.title,
                        type: (parentTicket.type as 'story' | 'task' | 'bug') || 'task',
                      });
                    }

                    return breadcrumbItems.length > 0 ? (
                      <IssueHierarchyBreadcrumb
                        items={breadcrumbItems}
                        onNavigate={handleNavigateToIssue}
                      />
                    ) : null;
                  })()}

                  <div style={{ position: 'relative' }} ref={priorityDropdownRef}>
                    {canEdit ? (
                      <button
                        ref={priorityButtonRef}
                        onClick={() => {
                          if (!showPriorityDropdown) {
                            const rect = priorityButtonRef.current?.getBoundingClientRect();
                            if (rect) setPriorityMenuPos({ top: rect.bottom + 4, left: rect.left });
                          }
                          setShowPriorityDropdown(!showPriorityDropdown);
                          setShowStatusDropdown(false);
                          setShowAssigneeDropdown(false);
                          setShowLabelsDropdown(false);
                          setShowEpicDropdown(false);
                          setShowSprintDropdown(false);
                        }}
                        style={{
                          padding: '6px 12px',
                          borderRadius: 6,
                          border: `1px solid ${tokens.colors.neutral[300]}`,
                          backgroundColor: tokens.colors.neutral[50],
                          display: 'flex',
                          alignItems: 'center',
                          gap: 6,
                          cursor: 'pointer',
                          fontSize: 'var(--text-body)',
                          fontWeight: 500,
                          color: tokens.colors.neutral[700],
                          transition: 'all 0.15s',
                        }}
                        onMouseEnter={(e) => {
                          e.currentTarget.style.backgroundColor = tokens.colors.neutral[100];
                        }}
                        onMouseLeave={(e) => {
                          e.currentTarget.style.backgroundColor = tokens.colors.neutral[50];
                        }}
                      >
                        <div
                          style={{
                            width: 8,
                            height: 8,
                            borderRadius: '50%',
                            backgroundColor: editPriority ? priorityColor(editPriority) : tokens.colors.neutral[400],
                          }}
                        />
                        <span style={{ textTransform: 'capitalize' }}>
                          {editPriority ? (editPriority === 'urgent' ? 'Urgent' : editPriority.toUpperCase()) : 'None'}
                        </span>
                        <ChevronDown size={14} />
                      </button>
                    ) : (
                      <span
                        style={{
                          padding: '6px 12px',
                          borderRadius: 6,
                          backgroundColor: tokens.colors.neutral[100],
                          fontSize: 'var(--text-body)',
                          fontWeight: 500,
                          color: tokens.colors.neutral[700],
                          display: 'flex',
                          alignItems: 'center',
                          gap: 6,
                        }}
                      >
                        <div
                          style={{
                            width: 8,
                            height: 8,
                            borderRadius: '50%',
                            backgroundColor: ticket.priority ? priorityColor(ticket.priority) : tokens.colors.neutral[400],
                          }}
                        />
                        {ticket.priority ? (ticket.priority === 'urgent' ? 'Urgent' : ticket.priority.toUpperCase()) : 'None'}
                      </span>
                    )}
                    {showPriorityDropdown && priorityMenuPos && createPortal(
                      <div
                        ref={priorityMenuRef}
                        style={{
                          position: 'fixed',
                          top: priorityMenuPos.top,
                          left: priorityMenuPos.left,
                          minWidth: 140,
                          backgroundColor: 'white',
                          border: `1px solid ${tokens.colors.neutral[300]}`,
                          borderRadius: 8,
                          boxShadow: tokens.shadows.lg,
                          zIndex: 100000,
                        }}
                      >
                        {PRIORITIES.map((priority) => (
                          <button
                            key={priority}
                            onClick={() => {
                              handlePriorityChange(priority);
                            }}
                            style={{
                              width: '100%',
                              padding: '10px 12px',
                              display: 'flex',
                              alignItems: 'center',
                              gap: 8,
                              backgroundColor: editPriority === priority ? tokens.colors.primary[50] : 'white',
                              border: 'none',
                              cursor: 'pointer',
                              fontSize: 'var(--text-body)',
                              textAlign: 'left',
                              color: tokens.colors.neutral[900],
                            }}
                            onMouseEnter={(e) => {
                              if (editPriority !== priority) {
                                e.currentTarget.style.backgroundColor = tokens.colors.neutral[50];
                              }
                            }}
                            onMouseLeave={(e) => {
                              if (editPriority !== priority) {
                                e.currentTarget.style.backgroundColor = 'white';
                              }
                            }}
                          >
                            <div
                              style={{
                                width: 8,
                                height: 8,
                                borderRadius: '50%',
                                backgroundColor: priorityColor(priority),
                              }}
                            />
                            <span style={{ textTransform: 'capitalize' }}>
                              {priorityLabel(priority)}
                            </span>
                          </button>
                        ))}
                      </div>,
                      document.body
                    )}
                  </div>
                </div>

                {/* Right: Actions */}
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
                  {/* Copy link: one click beats hand-selecting the URL from the address bar. */}
                  {!compact && <button
                    onClick={copyLink}
                    title="Copy link to this ticket"
                    aria-label="Copy link to this ticket"
                    style={{
                      padding: 6,
                      borderRadius: 6,
                      border: `1px solid ${tokens.colors.neutral[300]}`,
                      backgroundColor: 'white',
                      color: tokens.colors.neutral[700],
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      transition: 'all 0.15s',
                    }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.backgroundColor = tokens.colors.neutral[50];
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.backgroundColor = 'white';
                    }}
                  >
                    <LinkIcon size={16} />
                  </button>}

                  {/* Watch Button: blue "Unwatch" while watching, plain "Watch" otherwise */}
                  {/* Phones: Watch moves into the ⋯ menu to leave room for the key and priority. */}
                  {!compact && (isAdmin || isMember) && (() => {
                    const restBackground = isWatching ? tokens.colors.primary[50] : 'white';
                    return (
                    <button
                      onClick={toggleWatch}
                      aria-label={isWatching ? 'Unwatch' : 'Watch'}
                      aria-pressed={isWatching}
                      style={{
                        padding: compact ? 8 : '6px 12px',
                        borderRadius: 6,
                        border: `1px solid ${isWatching ? tokens.colors.primary[300] : tokens.colors.neutral[300]}`,
                        backgroundColor: restBackground,
                        color: isWatching ? tokens.colors.primary[600] : tokens.colors.neutral[700],
                        fontSize: 'var(--text-body)',
                        fontWeight: 500,
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        gap: 6,
                        transition: 'all 0.15s',
                      }}
                      onMouseEnter={(e) => {
                        e.currentTarget.style.backgroundColor = isWatching ? tokens.colors.primary[100] : tokens.colors.neutral[50];
                      }}
                      onMouseLeave={(e) => {
                        e.currentTarget.style.backgroundColor = restBackground;
                      }}
                    >
                      <Eye size={compact ? 16 : 14} />
                      {!compact && (isWatching ? 'Unwatch' : 'Watch')}
                    </button>
                    );
                  })()}

                  {/* Clone / Archive / Delete live behind one menu. As five peer
                      buttons — with Delete red and permanently visible — the header
                      gave a destructive action the same weight as opening a clone. */}
                  {(isAdmin || isMember) && (
                    <div style={{ position: 'relative' }} ref={moreMenuRef}>
                      <button
                        onClick={() => setShowMoreMenu((current) => !current)}
                        aria-label="More actions"
                        aria-haspopup="menu"
                        aria-expanded={showMoreMenu}
                        style={{
                          width: 32,
                          height: 32,
                          borderRadius: 6,
                          border: `1px solid ${tokens.colors.neutral[300]}`,
                          backgroundColor: showMoreMenu ? tokens.colors.neutral[100] : 'white',
                          color: tokens.colors.neutral[700],
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        <MoreHorizontal size={16} />
                      </button>

                      {showMoreMenu && (
                        <div
                          role="menu"
                          style={{
                            position: 'absolute',
                            top: 'calc(100% + 4px)',
                            right: 0,
                            minWidth: 184,
                            background: '#FFFFFF',
                            border: `1px solid ${tokens.colors.neutral[200]}`,
                            borderRadius: 8,
                            boxShadow: '0 8px 24px rgba(9,30,66,0.18)',
                            padding: '4px 0',
                            zIndex: 1200,
                          }}
                        >
                          {[
                            {
                              label: isWatching ? 'Unwatch' : 'Watch',
                              icon: <Eye size={14} />,
                              run: () => { void toggleWatch(); },
                              show: compact,
                              danger: false,
                            },
                            {
                              label: 'Copy link',
                              icon: <LinkIcon size={14} />,
                              run: () => { void copyLink(); },
                              show: compact,
                              danger: false,
                            },
                            {
                              label: 'Clone issue',
                              icon: <Copy size={14} />,
                              run: () => setShowCloneModal(true),
                              show: true,
                              danger: false,
                            },
                            {
                              label: ticket.archived ? 'Unarchive' : 'Archive',
                              icon: ticket.archived ? <ArchiveRestore size={14} /> : <Archive size={14} />,
                              run: handleToggleArchive,
                              show: canEdit,
                              danger: false,
                            },
                            {
                              label: 'Delete issue',
                              icon: <Trash2 size={14} />,
                              run: openDeleteConfirm,
                              show: canDelete,
                              danger: true,
                            },
                          ]
                            .filter((item) => item.show)
                            .map((item) => (
                              <button
                                key={item.label}
                                role="menuitem"
                                onClick={() => {
                                  setShowMoreMenu(false);
                                  item.run();
                                }}
                                style={{
                                  width: '100%',
                                  display: 'flex',
                                  alignItems: 'center',
                                  gap: 8,
                                  padding: '8px 12px',
                                  border: 'none',
                                  background: 'none',
                                  fontSize: 'var(--text-body)',
                                  fontFamily: 'inherit',
                                  textAlign: 'left',
                                  cursor: 'pointer',
                                  color: item.danger
                                    ? tokens.colors.error[600]
                                    : tokens.colors.neutral[800],
                                }}
                                onMouseEnter={(e) =>
                                  (e.currentTarget.style.background = tokens.colors.neutral[100])
                                }
                                onMouseLeave={(e) => (e.currentTarget.style.background = 'none')}
                              >
                                {item.icon}
                                {item.label}
                              </button>
                            ))}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Save Button — only present when there is a change to commit.
                      Hidden while the Details rail is in edit mode, which shows its
                      own Save/Cancel and would otherwise give two Save buttons. */}
                  {canEdit && (hasChanges() || saving) && (
                    <ButtonCore
                      variant="primary"
                      size="sm"
                      onClick={handleSave}
                      loading={saving}
                      leftIcon={<Check size={14} />}
                    >
                      {saving ? 'Saving...' : 'Save'}
                    </ButtonCore>
                  )}

                  {/* Close Button (the phone layout has a back arrow instead) */}
                  {!compact && <button
                    onClick={onClose}
                    style={{
                      background: 'none',
                      border: 'none',
                      padding: 8,
                      cursor: 'pointer',
                      color: tokens.colors.neutral[500],
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      borderRadius: 6,
                      transition: 'all 0.15s',
                    }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.backgroundColor = tokens.colors.neutral[100];
                      e.currentTarget.style.color = tokens.colors.neutral[700];
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.backgroundColor = 'transparent';
                      e.currentTarget.style.color = tokens.colors.neutral[500];
                    }}
                  >
                    <X size={20} />
                  </button>}
                </div>
              </div>
            </div>
  );
}
