'use client';

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { X, Upload, File, XCircle, Download, MessageSquare, Paperclip, ChevronDown, Check, Calendar, User, Tag, AlertCircle, Copy, Clock, Eye, Plus, Archive, ArchiveRestore, Trash2, MoreHorizontal, ExternalLink, Camera, Link as LinkIcon } from 'lucide-react';
import { ticketsAPI, ticketFileUrl, Ticket, TicketFile, TicketComment, TicketUpdateData, TicketHistory, TicketDeleteImpact } from '../../lib/api/tickets';
import { tokens } from '../../design-system/tokens';
import { priorityColor, priorityLabel, PRIORITIES, type Priority } from '../../lib/priority';
import { todayLocal } from '../../lib/date';
import { sanitizeHtml } from '../../lib/sanitize';
import { apiDelete, apiErrorMessage, apiGet, apiPost } from '../../lib/api/client';
import { splitAttachments } from '../../lib/attachments';
import { hasPendingImages, type InlineImageResult } from '../editor/imagePaste';
import { useInlineImageCleanup } from '../editor/useInlineImageCleanup';
import TicketComments from '../TicketComments';
import { Select, ButtonCore } from '../ui';
import { Avatar } from '../../design-system/components';
import { useAuth } from '../../hooks/useAuth';
import { useTicketPermissions } from '../../hooks/useProjectContext';
import { workflowAPI, WorkflowStatus, membersAPI, ProjectMember, labelsAPI, Label } from '../../lib/api/settings';
import { epicsApi, EpicListItem } from '../../lib/api/epics';
import { sprintsAPI, Sprint } from '../../lib/api/sprints';
import type { DescriptionSaveState } from './DescriptionSection';
import { ConfirmDialog, useToast } from '../ui';
import CreateIssueModal from '../CreateIssueModal';
import DoneEvidenceModal, { EVIDENCE_REQUIRED_STATUS_NAMES } from '../DoneEvidenceModal';
import IssueHierarchyBreadcrumb from '../issue/IssueHierarchyBreadcrumb';
import SubtaskList from '../issue/SubtaskList';
import IssueLinkList from '../issue/IssueLinkList';
import TimeTrackingBar from '../time/TimeTrackingBar';
import WorklogModal from '../time/WorklogModal';
import { issueLinksAPI, IssueLinkGrouped } from '../../lib/api/issue-links';
import { Worklog } from '../time/WorklogList';
import { canMoveTo, transitionBlockReason } from '../../lib/statusFlow';

interface TicketDetailModalProps {
  isOpen: boolean;
  onClose: () => void;
  projectId: number;
  ticketId: number;
  onTicketUpdated?: () => void;
  nestingLevel?: number;
}

import { FileAttachment } from './types';
import { getFileVisual, normalizeUrl, isValidHttpUrl, readValueStyle, readEmptyStyle } from './utils';
import { DetailRow } from './DetailRow';
import { LabelPicker } from './LabelPicker';
import { ActivityTabs } from './ActivityTabs';
import { StatusPipeline } from './StatusPipeline';
import { DescriptionSection } from './DescriptionSection';
import { AttachmentsSection } from './AttachmentsSection';
import { DetailsRail } from './DetailsRail';
import { StickyHeader } from './StickyHeader';
import { IssueLinksSection } from './IssueLinksSection';

export interface UseTicketDetailParams {
  isOpen: boolean;
  onClose: () => void;
  projectId: number;
  ticketId: number;
  onTicketUpdated?: () => void;
  nestingLevel?: number;
}

export function useTicketDetail({
  isOpen, onClose, projectId, ticketId, onTicketUpdated, nestingLevel = 0,
}: UseTicketDetailParams) {
  const [ticket, setTicket] = useState<Ticket | null>(null);
  const [files, setFiles] = useState<TicketFile[]>([]);
  const [newFiles, setNewFiles] = useState<FileAttachment[]>([]);
  const [history, setHistory] = useState<TicketHistory[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [uploadingScreenshot, setUploadingScreenshot] = useState(false);
  const inlineUploadCount = useRef(0);
  let trackInlineImage: (attachmentId: string) => void = () => undefined;
  const addInlineImage = async (file: File): Promise<InlineImageResult> => {
    if (!canEdit) throw new Error('You cannot edit this ticket.');
    if (file.size > 10 * 1024 * 1024) throw new Error('That image is larger than 10 MB.');
    inlineUploadCount.current += 1; setUploadingScreenshot(true);
    try {
      const data = new FormData(); data.append('files',file,file.name || `screenshot-${Date.now()}.png`);
      const result = await ticketsAPI.uploadFiles(projectId,ticketId,data);
      const saved = result.files[0];
      if (!saved) throw new Error('The screenshot could not be saved.');
      setFiles(previous => previous.some(value => value.id === saved.id) ? previous : [...previous,saved]);
      trackInlineImage(String(saved.id));
      return { src:ticketFileUrl(projectId, ticketId, saved.id, true), alt:saved.filename, attachmentId:String(saved.id) };
    } finally { inlineUploadCount.current -= 1; setUploadingScreenshot(inlineUploadCount.current > 0); }
  };
  /** A document dropped on the description: attached to the ticket, and linked in the text. */
  const addInlineFile = async (file: File) => {
    const data = new FormData();
    data.append('files', file);
    let saved: TicketFile;
    try {
      // Silent: the editor shows the error beside the text.
      saved = (await ticketsAPI.uploadFiles(projectId, ticketId, data, { silent: true })).files[0];
    } catch (err) {
      throw new Error(apiErrorMessage(err, `Could not upload ${file.name}. Please try again.`));
    }
    setFiles(previous => [...previous, saved]);
    return { href: ticketFileUrl(projectId, ticketId, saved.id), name: saved.filename };
  };
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // For editing fields
  const { user, isAdmin, isMember, loading: authLoading } = useAuth();
  // Ticket permissions on this project (the API enforces the same rules).
  const ticketPerms = useTicketPermissions(projectId);
  // Ticket fields stay open to everyone on the project; only the due date needs Edit access.
  const canEdit = isAdmin || isMember;
  const canEditDueDate = canEdit && ticketPerms.edit;
  const canMove = (isAdmin || isMember) && ticketPerms.move;
  const toast = useToast();
  const [statuses, setStatuses] = useState<WorkflowStatus[]>([]);
  const [members, setMembers] = useState<ProjectMember[]>([]);
  const [labels, setLabels] = useState<Label[]>([]);
  const [epics, setEpics] = useState<EpicListItem[]>([]);
  const [sprints, setSprints] = useState<Sprint[]>([]);
  const [editTitle, setEditTitle] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editPriority, setEditPriority] = useState<Priority | undefined>(undefined);
  const [editAssigneeId, setEditAssigneeId] = useState<number | null>(null);
  const [editStatusId, setEditStatusId] = useState<number | null>(null);
  const [editLabelIds, setEditLabelIds] = useState<number[]>([]);
  const [editEpicId, setEditEpicId] = useState<number | null>(null);
  const [editSprintId, setEditSprintId] = useState<number | null>(null);
  const [editDueDate, setEditDueDate] = useState<string>('');
  const [editMergeRequestUrl, setEditMergeRequestUrl] = useState<string>('');
  // Inline validation message for the merge-request URL while editing details.
  const [mrError, setMrError] = useState<string | null>(null);

  const [saving, setSaving] = useState(false);
  // Holds a pending "move to Done" while we ask for a merge request link or comment.
  const [pendingDoneStatusId, setPendingDoneStatusId] = useState<number | null>(null);
  const [showPriorityDropdown, setShowPriorityDropdown] = useState(false);
  const [showAssigneeDropdown, setShowAssigneeDropdown] = useState(false);
  const [showStatusDropdown, setShowStatusDropdown] = useState(false);
  const [assigneeSearchTerm, setAssigneeSearchTerm] = useState('');
  const [showLabelsDropdown, setShowLabelsDropdown] = useState(false);
  const [showEpicDropdown, setShowEpicDropdown] = useState(false);
  const [showSprintDropdown, setShowSprintDropdown] = useState(false);
  const [showCloneModal, setShowCloneModal] = useState(false);
  const [showMoreMenu, setShowMoreMenu] = useState(false);
  const moreMenuRef = useRef<HTMLDivElement>(null);

  // Archive / delete
  const [archiving, setArchiving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteImpact, setDeleteImpact] = useState<TicketDeleteImpact | null>(null);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [issueLinks, setIssueLinks] = useState<IssueLinkGrouped>({
    blocks: [],
    blocked_by: [],
    relates_to: [],
    duplicates: [],
    duplicated_by: [],
  });
  const [worklogs, setWorklogs] = useState<Worklog[]>([]);
  const [showWorklogModal, setShowWorklogModal] = useState(false);
  const [showWorklogsExpanded, setShowWorklogsExpanded] = useState(false);
  const [editStoryPoints, setEditStoryPoints] = useState<number | null>(null);
  const [editOriginalEstimate, setEditOriginalEstimate] = useState<number>(0);
  const [editRemainingEstimate, setEditRemainingEstimate] = useState<number>(0);
  const [showAddLinkModal, setShowAddLinkModal] = useState(false);
  const [linkSearchQuery, setLinkSearchQuery] = useState('');
  const [linkSearchResults, setLinkSearchResults] = useState<Array<{ id: number; key: string; title: string; type: string }>>([]);
  const [linkSearchLoading, setLinkSearchLoading] = useState(false);
  const [newLinkType, setNewLinkType] = useState<'blocks' | 'is_blocked_by' | 'relates_to' | 'duplicates'>('relates_to');
  const [selectedLinkTarget, setSelectedLinkTarget] = useState<{ id: number; key: string; title: string } | null>(null);
  const [activeTab, setActiveTab] = useState<'comments' | 'history' | 'worklogs'>('comments');
  const activeTabRef = useRef(activeTab);
  activeTabRef.current = activeTab;
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const historyRequest = useRef(0);
  const [selectedSubtaskId, setSelectedSubtaskId] = useState<number | null>(null);
  // Bumped whenever a nested subtask modal reports a change, so SubtaskList (which
  // owns its own fetched state) re-fetches and reflects edits made inside that modal.
  const [subtaskRefreshKey, setSubtaskRefreshKey] = useState(0);
  // Bumped when a comment is added outside TicketComments (the evidence prompt on a status
  // move), so the comments panel — which owns its own fetched list — re-fetches and shows it.
  const [commentsRefreshKey, setCommentsRefreshKey] = useState(0);
  const [parentTicket, setParentTicket] = useState<Ticket | null>(null);
  // The parent fetch isn't awaited, so a late answer must not land on a different ticket.
  const ticketIdRef = useRef(ticketId);
  ticketIdRef.current = ticketId;

  // Refs for dropdown click-outside handling
  const statusDropdownRef = useRef<HTMLDivElement | null>(null);
  const priorityDropdownRef = useRef<HTMLDivElement | null>(null);
  // The priority menu is portaled to <body> with fixed positioning so it can't be
  // clipped by the modal header / scroll container.
  const priorityButtonRef = useRef<HTMLButtonElement | null>(null);
  const priorityMenuRef = useRef<HTMLDivElement | null>(null);
  const [priorityMenuPos, setPriorityMenuPos] = useState<{ top: number; left: number } | null>(null);
  // Status menu uses the same clip-proof portal treatment as priority.
  const statusButtonRef = useRef<HTMLButtonElement | null>(null);
  const statusMenuRef = useRef<HTMLDivElement | null>(null);
  const [statusMenuPos, setStatusMenuPos] = useState<{ top: number; left: number } | null>(null);
  const assigneeDropdownRef = useRef<HTMLDivElement | null>(null);
  const labelsDropdownRef = useRef<HTMLDivElement | null>(null);
  const epicDropdownRef = useRef<HTMLDivElement | null>(null);
  const sprintDropdownRef = useRef<HTMLDivElement | null>(null);

  // Close modal on Escape key and handle paste events + keyboard shortcuts
  useEffect(() => {
    const handleKeyboard = (e: KeyboardEvent) => {
      // A nested subtask modal is on top and owns the keyboard (Escape closes only it).
      if (selectedSubtaskId !== null) return;
      // Inline field/dialog editors own their Escape and Enter interactions.
      if (e.defaultPrevented || (e.target as HTMLElement | null)?.closest?.('[data-ticket-field-editor], [data-link-editor]')) return;
      // Escape to close
      if (e.key === 'Escape') {
        onClose();
        return;
      }

      // Check if we're in an input/textarea (don't trigger shortcuts)
      const target = e.target as HTMLElement;
      const isInInput = target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable;

      // Cmd/Ctrl + Enter to save and close
      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && canEdit) {
        e.preventDefault();
        handleSave();
        return;
      }

      // Don't process other shortcuts if in input
      if (isInInput) return;

      // E to edit description
      if (e.key === 'e' && canEdit) {
        e.preventDefault();
        const descriptionField = document.querySelector('[data-ticket-description] .ProseMirror') as HTMLElement | null;
        descriptionField?.focus();
        return;
      }

      // A to assign to me
      if (e.key === 'a' && canEdit && user) {
        e.preventDefault();
        setEditAssigneeId(user.id);
        return;
      }

      // I to toggle status dropdown (for sprint-like interaction)
      if (e.key === 'i' && canMove) {
        e.preventDefault();
        setShowStatusDropdown((prev) => !prev);
        return;
      }
    };

    const handlePaste = async (e: ClipboardEvent) => {
      if (e.defaultPrevented || selectedSubtaskId !== null) return;
      // Only allow paste if user has permissions
      if (!isAdmin && !isMember) return;

      // Check if the paste event contains images
      const items = e.clipboardData?.items;
      if (!items) return;

      const pastedFiles: File[] = [];

      for (let i = 0; i < items.length; i++) {
        const item = items[i];

        // Check if it's an image
        if (item.type.indexOf('image/') === 0) {
          e.preventDefault(); // Prevent default paste behavior

          const blob = item.getAsFile();
          if (blob) {
            // Create file with proper name
            const timestamp = Date.now();
            const fileName = `screenshot-${timestamp}.png`;

            // Try to create a File object, fallback to using the blob directly
            let file: File;
            try {
              file = new window.File([blob], fileName, { type: blob.type || 'image/png' });
            } catch (error) {
              // If File constructor fails, use the blob with a name property
              file = blob as File;
              Object.defineProperty(file, 'name', {
                value: fileName,
                writable: false,
                enumerable: true,
                configurable: true
              });
            }

            pastedFiles.push(file);
          }
        }
      }

      // Upload pasted files if any
      if (pastedFiles.length > 0) {
        try {
          setUploadingScreenshot(true);
          const result = await ticketsAPI.uploadFile(projectId, ticketId, pastedFiles);

          // Small delay to ensure backend processing is complete
          await new Promise(resolve => setTimeout(resolve, 500));

          await loadTicketData({ silent: true });
          // Force re-render with fresh files
          const freshFiles = await ticketsAPI.getFiles(projectId, ticketId);
          setFiles(freshFiles);
        } catch (err) {
          console.error('Failed to upload pasted images:', err);
        } finally {
          setUploadingScreenshot(false);
        }
      }
    };

    if (isOpen) {
      document.addEventListener('keydown', handleKeyboard);
      document.addEventListener('paste', handlePaste);
      return () => {
        document.removeEventListener('keydown', handleKeyboard);
        document.removeEventListener('paste', handlePaste);
      };
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, onClose, isAdmin, isMember, canEdit, canMove, projectId, ticketId, user, selectedSubtaskId]);

  // Keep ?ticketId= (when the page uses it) pointing at the ticket on top: the nested
  // subtask while it is open, this ticket again once it closes.
  useEffect(() => {
    if (!isOpen) return;
    const url = new URL(window.location.href);
    const current = url.searchParams.get('ticketId');
    const next = String(selectedSubtaskId ?? ticketId);
    if (current === null || current === next) return;
    url.searchParams.set('ticketId', next);
    // The native method, not window.history.replaceState: Next patches that one to sync
    // useSearchParams, which re-rendered the whole board (~0.5s) and retargeted its root
    // modal. Keep history.state so Next's back/forward data survives.
    History.prototype.replaceState.call(window.history, window.history.state, '', url.toString());
  }, [isOpen, selectedSubtaskId, ticketId]);

  useEffect(() => {
    if (isOpen && ticketId) {
      loadTicketData();
    }
  }, [isOpen, ticketId, projectId]);

  /**
   * The History tab fetches its own list when it is shown, so opening a ticket doesn't wait
   * for a long change log. Only the newest request may land: switching tickets or tabs
   * quickly must not show another ticket's history.
   */
  const loadHistory = useCallback(async () => {
    const request = ++historyRequest.current;
    setHistoryLoading(true);
    setHistoryError(null);
    try {
      // Silent: the panel shows its own error with a retry.
      const data = await apiGet<TicketHistory[]>(`/projects/${projectId}/tickets/${ticketId}/history`, { silent: true });
      if (request === historyRequest.current) setHistory(data);
    } catch (err) {
      if (request === historyRequest.current) setHistoryError(apiErrorMessage(err, 'Could not load the history.'));
    } finally {
      if (request === historyRequest.current) setHistoryLoading(false);
    }
  }, [projectId, ticketId]);

  useEffect(() => {
    setHistory([]);
    if (isOpen && ticketId && activeTab === 'history') void loadHistory();
  }, [isOpen, ticketId, activeTab, loadHistory]);

  /**
   * `silent` refreshes the data without blanking the modal. An inline edit —
   * changing status, archiving — used to flip the global loading flag, so a
   * one-field change replaced the whole modal with a spinner while it refetched
   * the ticket, files, comments, history, statuses, members, labels, epics and
   * sprints. That flash is what made a simple status change feel heavy.
   */
  const loadTicketData = async (options?: { silent?: boolean }) => {
    try {
      if (!options?.silent) setLoading(true);
      setError(null);
      const [
        ticketData,
        filesData,
        statusesData,
        membersData,
        labelsData,
        epicsData,
        sprintsData,
        watchersData,
        linksData,
        worklogsData,
      ] = await Promise.all([
        ticketsAPI.getTicket(projectId, ticketId),
        ticketsAPI.getFiles?.(projectId, ticketId).catch(() => []) || Promise.resolve([]),
        workflowAPI.getStatuses(projectId),
        membersAPI.getMembers(projectId),
        labelsAPI.getLabels(projectId),
        epicsApi.listEpics(projectId).catch(() => []),
        sprintsAPI.getSprints(projectId).catch(() => []),
        // Optional panel data: a failure here must not block the modal, so it is silent.
        apiGet<NonNullable<Ticket['watchers']>>(`/projects/${projectId}/issues/${ticketId}/watchers`, { silent: true })
          .catch(() => []),
        issueLinksAPI.list(projectId, ticketId).catch(() => ({
          blocks: [],
          blocked_by: [],
          relates_to: [],
          duplicates: [],
          duplicated_by: [],
        })),
        apiGet<Worklog[]>(`/projects/${projectId}/issues/${ticketId}/worklogs`, { silent: true })
          .catch(() => []),
      ]);

      setTicket({ ...ticketData, watchers: watchersData });
      setFiles(filesData);
      setStatuses(statusesData);
      setMembers(membersData);
      setLabels(labelsData);
      setEpics(epicsData);
      setSprints(sprintsData);
      // History loads with its tab, not with the ticket; an open tab catches up after a change.
      if (options?.silent && activeTabRef.current === 'history') void loadHistory();
      setIssueLinks(linksData);
      setWorklogs(worklogsData);

      // Fetch parent ticket if this is a subtask. Not awaited: only the breadcrumb needs it,
      // so it must not hold the whole modal on its spinner for another round trip.
      if (ticketData.parent_id) {
        const forTicket = ticketId;
        ticketsAPI.getTicket(projectId, ticketData.parent_id)
          .then((parent) => { if (ticketIdRef.current === forTicket) setParentTicket(parent); })
          .catch((err) => {
            console.error('Failed to load parent ticket:', err);
            if (ticketIdRef.current === forTicket) setParentTicket(null);
          });
      } else {
        setParentTicket(null);
      }

      // Populate edit states
      setEditTitle(ticketData.title);
      setEditDescription(ticketData.description || '');
      setEditPriority(ticketData.priority);
      setEditAssigneeId(ticketData.assignee?.id || null);
      setEditStatusId(ticketData.status_id);
      setEditEpicId(ticketData.epic_id || null);
      setEditSprintId(ticketData.sprint_id || null);
      setEditStoryPoints(ticketData.story_points || null);
      setEditOriginalEstimate(ticketData.original_estimate_seconds || 0);
      setEditRemainingEstimate(ticketData.remaining_estimate_seconds || 0);
      // Convert label strings to label IDs by matching with the labels array
      const labelIds = (ticketData.labels || [])
        .map((labelName) => labelsData.find((l) => l.name === labelName)?.id)
        .filter((id): id is number => id !== undefined);
      setEditLabelIds(labelIds);
      setEditDueDate(ticketData.due_date || '');
      setEditMergeRequestUrl(ticketData.merge_request_url || '');
      setMrError(null);
    } catch (err) {
      setError(apiErrorMessage(err, 'Failed to load ticket details'));
    } finally {
      setLoading(false);
    }
  };

  // Check if there are any unsaved changes
  const hasChanges = () => {
    if (!ticket) return false;

    if (editTitle !== ticket.title) return true;
    if (editDescription !== (ticket.description || '')) return true;
    if (editPriority !== ticket.priority) return true;
    if (editAssigneeId !== (ticket.assignee?.id || null)) return true;
    if (editStatusId !== ticket.status_id) return true;
    if (editEpicId !== (ticket.epic_id || null)) return true;
    if (editSprintId !== (ticket.sprint_id || null)) return true;
    if (editStoryPoints !== (ticket.story_points || null)) return true;
    if (editDueDate !== (ticket.due_date || '')) return true;
    if (editMergeRequestUrl !== (ticket.merge_request_url || '')) return true;

    // Check labels
    const currentLabelIds = (ticket.labels || [])
      .map(labelName => labels.find(l => l.name === labelName)?.id)
      .filter((id): id is number => id !== undefined);
    const labelsChanged =
      editLabelIds.length !== currentLabelIds.length ||
      !editLabelIds.every((id) => currentLabelIds.includes(id));
    if (labelsChanged) return true;

    return false;
  };

  // ---- Description autosave ----------------------------------------------------------
  // The description saves as you type (a second after you pause), like the wiki. The header's
  // Save button is still there for every other field and also sends whatever is waiting.
  const [descriptionSaveState, setDescriptionSaveState] = useState<DescriptionSaveState>('saved');
  const descriptionSavingRef = useRef(false);
  const latestRef = useRef({ ticket, editDescription });
  latestRef.current = { ticket, editDescription };

  const saveDescription = useCallback(async () => {
    const { ticket: current, editDescription: text } = latestRef.current;
    if (!current || descriptionSavingRef.current || hasPendingImages(text)) return;
    if (text === (current.description || '')) {
      setDescriptionSaveState('saved');
      return;
    }
    descriptionSavingRef.current = true;
    setDescriptionSaveState('saving');
    try {
      await ticketsAPI.updateTicket(projectId, current.id, { description: text });
      // Record it on the local copy so it no longer counts as an unsaved change. If more was
      // typed while this was in flight, the effect below sees the difference and saves again.
      setTicket((prev) => (prev && prev.id === current.id ? { ...prev, description: text } : prev));
      setDescriptionSaveState('saved');
    } catch (err) {
      console.error('Failed to save description:', err);
      setDescriptionSaveState('error');
    } finally {
      descriptionSavingRef.current = false;
    }
  }, [projectId]);

  const ticketLoaded = !!ticket;
  const savedDescription = ticket?.description || '';
  const savedTicketId = ticket?.id;
  useEffect(() => {
    if (!ticketLoaded || !canEdit) return;
    if (editDescription === savedDescription) {
      setDescriptionSaveState((state) => (state === 'error' ? state : 'saved'));
      return;
    }
    setDescriptionSaveState((state) => (state === 'saving' ? state : 'dirty'));
    const timer = window.setTimeout(() => void saveDescription(), 1000);
    return () => window.clearTimeout(timer);
  }, [editDescription, savedDescription, savedTicketId, ticketLoaded, canEdit, saveDescription]);

  // Opening another ticket, or leaving: send what is waiting for the one being left.
  useEffect(
    () => () => {
      void saveDescription();
    },
    [ticketId, saveDescription],
  );

  const retryDescriptionSave = useCallback(() => void saveDescription(), [saveDescription]);

  // Priority changes save immediately (inline edit) rather than waiting for the
  // main Save button — this is the field users most often expect to "just stick".
  /** Switch between Story / Task / Bug. Optimistic; reverts if the save fails (the API layer toasts why). */
  const handleTypeChange = async (newType: 'story' | 'task' | 'bug') => {
    if (!ticket || !canEdit || newType === ticket.type) return;
    const previousType = ticket.type;
    setTicket((prev) => (prev ? { ...prev, type: newType } : prev));
    try {
      setSaving(true);
      await ticketsAPI.updateTicket(projectId, ticketId, { type: newType });
      if (onTicketUpdated) onTicketUpdated();
    } catch (err) {
      console.error('Failed to update issue type:', err);
      setTicket((prev) => (prev ? { ...prev, type: previousType } : prev));
    } finally {
      setSaving(false);
    }
  };

  const handlePriorityChange = async (newPriority: Priority) => {
    if (!ticket || !canEdit) return;

    const previousPriority = editPriority;
    setEditPriority(newPriority);
    setShowPriorityDropdown(false);

    if (newPriority === ticket.priority) return;

    try {
      setSaving(true);
      await ticketsAPI.updateTicket(projectId, ticketId, { priority: newPriority });
      // Keep local ticket in sync so hasChanges() and the read-only view stay correct.
      setTicket((prev) => (prev ? { ...prev, priority: newPriority } : prev));
      if (onTicketUpdated) onTicketUpdated();
    } catch (err) {
      console.error('Failed to update priority:', err);
      setEditPriority(previousPriority);
    } finally {
      setSaving(false);
    }
  };

  // Applies a status change (optionally attaching a merge request link and/or a
  // comment first, e.g. the evidence collected before a move to Done). Reverts the
  // optimistic status on failure and rethrows so callers can react.
  const performStatusChange = async (
    newStatusId: number,
    extra?: { mergeRequestUrl?: string; comment?: string }
  ) => {
    const previousStatusId = editStatusId;
    setEditStatusId(newStatusId);
    try {
      setSaving(true);
      // Add the comment first so it counts as evidence when the status update runs.
      if (extra?.comment?.trim()) {
        await ticketsAPI.addComment(projectId, ticketId, extra.comment.trim());
        setCommentsRefreshKey((k) => k + 1);
      }
      const updates: TicketUpdateData = { status_id: newStatusId };
      if (extra?.mergeRequestUrl?.trim()) {
        updates.merge_request_url = extra.mergeRequestUrl.trim();
      }
      await ticketsAPI.updateTicket(projectId, ticketId, updates);
      if (onTicketUpdated) onTicketUpdated();
      // Refresh in the background so status_name / completed_at / history catch up
      // without the modal disappearing under the user.
      await loadTicketData({ silent: true });
    } catch (err) {
      console.error('Failed to update status:', err);
      setEditStatusId(previousStatusId);
      throw err;
    } finally {
      setSaving(false);
    }
  };

  // Status changes save immediately too (matches the priority behavior). Moving into an
  // evidence-required status (In Review, Testing, Done, …) needs a merge request link; if
  // there isn't one we ask for an MR link or a comment via DoneEvidenceModal. The backend
  // also enforces this as a safety net.
  const handleStatusChange = async (newStatusId: number) => {
    if (!ticket || !canMove) return;

    setShowStatusDropdown(false);

    if (newStatusId === ticket.status_id) {
      setEditStatusId(newStatusId);
      return;
    }

    const targetStatus = statuses.find((s) => s.id === newStatusId);
    const currentStatus = statuses.find((s) => s.id === ticket.status_id);
    const isEvidenceTarget = !!targetStatus && EVIDENCE_REQUIRED_STATUS_NAMES.includes(targetStatus.name);
    const wasEvidenceStatus = !!currentStatus && EVIDENCE_REQUIRED_STATUS_NAMES.includes(currentStatus.name);
    const typedMr = (editMergeRequestUrl || '').trim();
    const effectiveMr = typedMr || (ticket.merge_request_url || '').trim();

    // Only prompt on entry from a non-evidence status, so the normal In Review -> Testing
    // hand-off isn't re-prompted (evidence was already required at In Review).
    if (isEvidenceTarget && !wasEvidenceStatus && !effectiveMr) {
      // No merge request link yet — collect an MR link or a comment before moving.
      setPendingDoneStatusId(newStatusId);
      return;
    }

    try {
      // Carry a typed-but-unsaved MR link along so the move isn't blocked.
      const extra =
        typedMr && typedMr !== (ticket.merge_request_url || '')
          ? { mergeRequestUrl: typedMr }
          : undefined;
      await performStatusChange(newStatusId, extra);
    } catch {
      // Already reported by the global API error toast; performStatusChange rolled the status back.
    }
  };

  useEffect(() => {
    if (!showMoreMenu) return;
    const close = (event: MouseEvent) => {
      if (!moreMenuRef.current?.contains(event.target as Node)) setShowMoreMenu(false);
    };
    const onEsc = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setShowMoreMenu(false);
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', onEsc);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', onEsc);
    };
  }, [showMoreMenu]);

  const currentStatusColor =
    statuses.find((status) => status.id === editStatusId)?.color || tokens.colors.neutral[400];

  // Only the reporter or an admin may delete; the backend enforces the same rule.
  const canDelete = !!ticket && (isAdmin || isMember) && ticketPerms.delete;
  const canCreate = (isAdmin || isMember) && ticketPerms.create;

  const hasDeleteImpact =
    !!deleteImpact &&
    (deleteImpact.subtasks > 0 ||
      deleteImpact.comments > 0 ||
      deleteImpact.attachments > 0 ||
      deleteImpact.worklogs > 0);

  const handleToggleArchive = async () => {
    if (!ticket || !canEdit) return;

    setArchiving(true);
    try {
      if (ticket.archived) {
        await ticketsAPI.unarchiveTicket(projectId, ticket.id);
      } else {
        await ticketsAPI.archiveTicket(projectId, ticket.id);
      }
      onTicketUpdated?.();
      onClose();
      toast.success(ticket.archived ? 'Issue restored' : 'Issue archived');
    } catch {
      // Already reported by the global API error toast.
    } finally {
      setArchiving(false);
    }
  };

  // Fetch what the delete would destroy before asking, so the warning is specific.
  const openDeleteConfirm = async () => {
    if (!ticket) return;
    setDeleteImpact(null);
    setShowDeleteConfirm(true);
    try {
      setDeleteImpact(await ticketsAPI.getDeleteImpact(projectId, ticket.id));
    } catch {
      // Fall back to a generic warning rather than blocking the delete.
    }
  };

  const handleDelete = async () => {
    if (!ticket) return;

    setDeleting(true);
    try {
      await ticketsAPI.deleteTicket(projectId, ticket.id);
      setShowDeleteConfirm(false);
      onTicketUpdated?.();
      onClose();
      toast.success('Issue deleted');
    } catch {
      // Already reported by the global API error toast.
    } finally {
      setDeleting(false);
    }
  };

  const handleSave = async () => {
    if (hasPendingImages(editDescription) || uploadingScreenshot) { toast.error('Wait for the screenshot uploads to finish.'); return; }
    if (!ticket || !canEdit) return;

    try {
      setSaving(true);
      const updates: TicketUpdateData = {};

      if (editTitle !== ticket.title) updates.title = editTitle;
      if (editDescription !== (ticket.description || '')) updates.description = editDescription;
      if (editPriority !== ticket.priority) updates.priority = editPriority;
      if (editAssigneeId !== (ticket.assignee?.id || null)) {
        // API now keys assignee by email; resolve member by id and send email (or null to unassign).
        const selectedMember = editAssigneeId
          ? members.find((m) => m.user_id === editAssigneeId)
          : null;
        updates.assignee_email = selectedMember?.email ?? null;
      }
      if (editStatusId !== ticket.status_id) updates.status_id = editStatusId || undefined;
      if (editEpicId !== (ticket.epic_id || null)) updates.epic_id = editEpicId || undefined;
      if (editSprintId !== (ticket.sprint_id || null)) updates.sprint_id = editSprintId || undefined;
      if (editStoryPoints !== (ticket.story_points || null)) updates.story_points = editStoryPoints || undefined;

      // Convert current label strings to IDs for comparison
      const currentLabelIds = (ticket.labels || [])
        .map(labelName => labels.find(l => l.name === labelName)?.id)
        .filter((id): id is number => id !== undefined);
      const labelsChanged =
        editLabelIds.length !== currentLabelIds.length ||
        !editLabelIds.every((id) => currentLabelIds.includes(id));
      if (labelsChanged) {
        // Convert label IDs to label names for the API
        const labelNames = editLabelIds
          .map(id => labels.find(l => l.id === id)?.name)
          .filter((name): name is string => name !== undefined);
        updates.labels = labelNames;
      }
      if (editDueDate !== (ticket.due_date || '')) updates.due_date = editDueDate || undefined;
      if (editMergeRequestUrl !== (ticket.merge_request_url || '')) {
        // Store a normalized, clickable link (or clear it when emptied).
        updates.merge_request_url = editMergeRequestUrl.trim()
          ? normalizeUrl(editMergeRequestUrl)
          : undefined;
      }

      if (Object.keys(updates).length > 0) {
        await ticketsAPI.updateTicket(projectId, ticketId, updates);
        if (onTicketUpdated) onTicketUpdated();
        // Reload ticket data to show updated values
        loadTicketData({ silent: true });
        toast.success('Changes saved');
      }
    } catch (err) {
      console.error('Failed to update ticket:', err);
    } finally {
      setSaving(false);
    }
  };

  // Details rail: save a single field change directly to the API without diffing state.
  const saveFieldDirectly = async (updates: TicketUpdateData) => {
    if (!ticket || !canEdit) return;
    try {
      setSaving(true);
      await ticketsAPI.updateTicket(projectId, ticketId, updates);
      if (onTicketUpdated) onTicketUpdated();
      loadTicketData({ silent: true });
    } catch {
      // Already reported by the global API error toast.
    } finally {
      setSaving(false);
    }
  };

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const selected = Array.from(e.target.files || []);
    e.target.value = '';  // picking the same file again still uploads it
    await uploadAttachments(selected);
  };

  /** Attach files to the ticket: from the file picker or dropped anywhere on the ticket. */
  const uploadAttachments = async (picked: File[]) => {
    if (!picked.length || (!isAdmin && !isMember)) return;
    // Checked here first so a wrong file says why at once; the server checks the same rules.
    const { accepted: selectedFiles, problem } = splitAttachments(picked);
    if (problem) toast.error(problem);
    if (!selectedFiles.length) return;

    const attachments: FileAttachment[] = selectedFiles.map((file) => ({
      file,
      id: Math.random().toString(36).substring(7),
      preview: file.type.startsWith('image/') ? URL.createObjectURL(file) : undefined,
    }));

    setNewFiles((prev) => [...prev, ...attachments]);

    try {
      setUploading(true);
      await ticketsAPI.uploadFile(projectId, ticketId, selectedFiles);
      await loadTicketData({ silent: true });
      setNewFiles([]);
    } catch (err) {
      console.error('Failed to upload files:', err);
      // Drop the optimistic entries that never made it to the server.
      setNewFiles([]);
    } finally {
      setUploading(false);
    }
  };

  const handleDeleteFile = async (fileId: number) => {
    try {
      await ticketsAPI.deleteFile(projectId, ticketId, fileId);
      await loadTicketData({ silent: true });
    } catch (err) {
      console.error('Failed to delete file:', err);
    }
  };

  // A pasted image that is deleted from the description is deleted as an attachment too.
  const inlineImages = useInlineImageCleanup(editDescription, id => { void handleDeleteFile(Number(id)); });
  trackInlineImage = inlineImages.track;

  const handleRemoveLink = async (linkId: number) => {
    try {
      await issueLinksAPI.delete(projectId, linkId);
      await loadTicketData({ silent: true });
    } catch (err) {
      console.error('Failed to remove link:', err);
      throw err;
    }
  };

  const handleLinkSearch = async (query: string) => {
    setLinkSearchQuery(query);
    setSelectedLinkTarget(null);
    if (!query.trim()) { setLinkSearchResults([]); return; }
    setLinkSearchLoading(true);
    try {
      // Typeahead lookup: a failure just shows no results, so it is silent.
      const all = await apiGet<Array<{ id: number; key: string; title: string; type: string }>>(
        `/projects/${projectId}/tickets?include_subtasks=true`,
        { silent: true },
      );
      const q = query.toLowerCase();
      setLinkSearchResults(
        all
          .filter(t => t.id !== ticketId && (t.key.toLowerCase().includes(q) || t.title.toLowerCase().includes(q)))
          .slice(0, 8)
      );
    } catch {
      setLinkSearchResults([]);
    } finally {
      setLinkSearchLoading(false);
    }
  };

  const handleAddLink = async () => {
    if (!selectedLinkTarget) return;
    try {
      await issueLinksAPI.create(projectId, ticketId, {
        target_issue_id: selectedLinkTarget.id,
        link_type: newLinkType,
      });
      setShowAddLinkModal(false);
      setLinkSearchQuery('');
      setLinkSearchResults([]);
      setSelectedLinkTarget(null);
      await loadTicketData({ silent: true });
      toast.success(`Linked ${selectedLinkTarget.key}`);
    } catch {
      // Already reported by the global API error toast.
    }
  };

  const handleLogWork = async (worklogData: any) => {
    try {
      // silent: WorklogModal shows the error inline.
      await apiPost(`/projects/${projectId}/issues/${ticketId}/worklogs`, worklogData, { silent: true });
      await loadTicketData({ silent: true });
    } catch (err) {
      console.error('Failed to log work:', err);
      throw err;
    }
  };

  const handleDeleteWorklog = async (worklogId: number) => {
    if (!confirm('Are you sure you want to delete this worklog?')) return;

    try {
      await apiDelete(`/projects/${projectId}/issues/${ticketId}/worklogs/${worklogId}`);
      await loadTicketData({ silent: true });
    } catch (err) {
      console.error('Failed to delete worklog:', err);
    }
  };

  const handleNavigateToIssue = (issueId: number) => {
    // Open the subtask/linked issue in a new modal
    setSelectedSubtaskId(issueId);
  };

  // The priority & status menus are fixed-positioned; close them if the user
  // scrolls the underlying page/modal so they can't linger detached from their
  // trigger. Scrolling WITHIN a menu (its own list overflows) must NOT close it —
  // the capture-phase listener otherwise catches the menu's own scroll too.
  useEffect(() => {
    if (!showPriorityDropdown && !showStatusDropdown) return;
    const close = (e?: Event) => {
      if (e && e.type === 'scroll') {
        const target = e.target as Node | null;
        if (
          target &&
          ((statusMenuRef.current && statusMenuRef.current.contains(target)) ||
            (priorityMenuRef.current && priorityMenuRef.current.contains(target)))
        ) {
          return;
        }
      }
      setShowPriorityDropdown(false);
      setShowStatusDropdown(false);
    };
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    return () => {
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
    };
  }, [showPriorityDropdown, showStatusDropdown]);

  // Close dropdowns when clicking outside
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (
        statusDropdownRef.current && !statusDropdownRef.current.contains(e.target as Node) &&
        (!statusMenuRef.current || !statusMenuRef.current.contains(e.target as Node))
      ) {
        setShowStatusDropdown(false);
      }
      if (
        priorityDropdownRef.current && !priorityDropdownRef.current.contains(e.target as Node) &&
        (!priorityMenuRef.current || !priorityMenuRef.current.contains(e.target as Node))
      ) {
        setShowPriorityDropdown(false);
      }
      if (assigneeDropdownRef.current && !assigneeDropdownRef.current.contains(e.target as Node)) {
        setShowAssigneeDropdown(false);
        setAssigneeSearchTerm('');
      }
      if (labelsDropdownRef.current && !labelsDropdownRef.current.contains(e.target as Node)) {
        setShowLabelsDropdown(false);
      }
      if (epicDropdownRef.current && !epicDropdownRef.current.contains(e.target as Node)) {
        setShowEpicDropdown(false);
      }
      if (sprintDropdownRef.current && !sprintDropdownRef.current.contains(e.target as Node)) {
        setShowSprintDropdown(false);
      }
    };

    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
      return () => {
        document.removeEventListener('mousedown', handleClickOutside);
      };
    }
  }, [isOpen]);


  // Filter members based on search term
  const filteredMembers = members.filter(member => {
    if (assigneeSearchTerm) {
      const searchLower = assigneeSearchTerm.toLowerCase();
      const nameMatch = member.name.toLowerCase().includes(searchLower);
      const emailMatch = member.email.toLowerCase().includes(searchLower);
      return nameMatch || emailMatch;
    }
    return true;
  });


  return {
    addInlineImage,
    addInlineFile,
    history,
    historyLoading,
    historyError,
    loadHistory,
    activeTab,
    authLoading,
    canDelete,
    canEdit,
    canEditDueDate,
    canMove,
    canCreate,
    currentStatusColor,
    deleteImpact,
    deleting,
    editAssigneeId,
    editDescription,
    editDueDate,
    editEpicId,
    editLabelIds,
    editMergeRequestUrl,
    editPriority,
    editSprintId,
    editStatusId,
    editTitle,
    descriptionSaveState,
    retryDescriptionSave,
    epics,
    error,
    fileInputRef,
    // Pictures in the description or a comment show there, not under Attachments.
    files: files.filter(file => !inlineImages.isInline(String(file.id)) && !(file.for_comment && file.file_type.startsWith('image/'))),
    handleAddLink,
    handleDelete,
    handleDeleteFile,
    handleFileSelect,
    uploadAttachments,
    handleLinkSearch,
    handleLogWork,
    handleNavigateToIssue,
    handlePriorityChange,
    handleTypeChange,
    handleRemoveLink,
    handleSave,
    handleStatusChange,
    handleToggleArchive,
    hasChanges,
    hasDeleteImpact,
    isAdmin,
    isMember,
    issueLinks,
    labels,
    setLabels,
    linkSearchLoading,
    linkSearchQuery,
    linkSearchResults,
    loadTicketData,
    loading,
    members,
    moreMenuRef,
    mrError,
    newLinkType,
    openDeleteConfirm,
    parentTicket,
    pendingDoneStatusId,
    performStatusChange,
    priorityButtonRef,
    priorityDropdownRef,
    priorityMenuPos,
    priorityMenuRef,
    saveFieldDirectly,
    saving,
    selectedLinkTarget,
    selectedSubtaskId,
    setActiveTab,
    setEditAssigneeId,
    setEditDescription,
    setEditDueDate,
    setEditEpicId,
    setEditLabelIds,
    setEditMergeRequestUrl,
    setEditSprintId,
    setEditTitle,
    setLinkSearchQuery,
    setLinkSearchResults,
    setMrError,
    setNewLinkType,
    setPendingDoneStatusId,
    setPriorityMenuPos,
    setSelectedLinkTarget,
    setSelectedSubtaskId,
    setShowAddLinkModal,
    setShowAssigneeDropdown,
    setShowCloneModal,
    setShowDeleteConfirm,
    setShowEpicDropdown,
    setShowLabelsDropdown,
    setShowMoreMenu,
    setShowPriorityDropdown,
    setShowSprintDropdown,
    setShowStatusDropdown,
    setShowWorklogModal,
    setStatusMenuPos,
    setSubtaskRefreshKey,
    showAddLinkModal,
    showCloneModal,
    showDeleteConfirm,
    showMoreMenu,
    showPriorityDropdown,
    showStatusDropdown,
    showWorklogModal,
    sprints,
    statusButtonRef,
    statusDropdownRef,
    statusMenuPos,
    statusMenuRef,
    statuses,
    subtaskRefreshKey,
    commentsRefreshKey,
    ticket,
    toast,
    uploading,
    uploadingScreenshot,
    user,
  };
}
