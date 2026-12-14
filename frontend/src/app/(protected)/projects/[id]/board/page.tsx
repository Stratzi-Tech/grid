'use client';

import React, { useRef, useState } from 'react';
import { ListFilter, X } from 'lucide-react';
import { useIsMobile } from '../../../../../hooks/useIsMobile';
import { tokens } from '../../../../../design-system/tokens';
import CreateIssueModal from '../../../../../components/CreateIssueModal';
import TicketDetailModal from '../../../../../components/TicketDetailModal';
import { BoardToolbar } from '../../../../../components/board/BoardToolbar';
import { BoardColumn } from '../../../../../components/board/BoardColumn';
import type { InlineCreatePresets } from '../../../../../components/board/InlineCreateIssue';
import { PRIORITIES, type Priority } from '../../../../../lib/priority';
import { BulkActionBar } from '../../../../../components/board/BulkActionBar';
import { useTicketPermissions } from '../../../../../hooks/useProjectContext';
import DoneEvidenceModal from '../../../../../components/DoneEvidenceModal';
import { DEFAULT_BOARD_FILTERS } from '../../../../../lib/boardFilters';
import { ActiveFilterChips } from '../../../../../components/board/ActiveFilterChips';
import { useBoardPage } from './useBoardPage';
import { CardDeleteDialog } from './CardDeleteDialog';
import { BulkDeleteDialog } from './BulkDeleteDialog';
import { NoFilterMatchBanner } from './NoFilterMatchBanner';
import { UnassignedSubtasksWarning } from './UnassignedSubtasksWarning';

/** Phones: the filter bar lives in a sidebar that slides in from the left. Desktop renders it inline. */
function FilterDrawer({ mobile, onClose, children }: { mobile: boolean; onClose: () => void; children: React.ReactNode }) {
  React.useEffect(() => {
    if (!mobile) return;
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [mobile, onClose]);
  if (!mobile) return <>{children}</>;
  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 300 }}>
      <style>{`@keyframes filterDrawerIn { from { transform: translateX(-100%); } to { transform: none; } }`}</style>
      <div onClick={onClose} style={{ position: 'absolute', inset: 0, background: 'rgba(9,30,66,0.5)' }} />
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="Filters"
        style={{ position: 'absolute', top: 0, bottom: 0, left: 0, width: 'min(88vw, 360px)', background: '#FFFFFF', display: 'flex', flexDirection: 'column', boxShadow: '8px 0 24px rgba(9,30,66,0.25)', animation: 'filterDrawerIn 200ms ease both' }}
      >
        <div style={{ height: 52, flex: 'none', display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 12px 0 16px', borderBottom: '1px solid #DFE1E6' }}>
          <strong style={{ fontSize: 16, color: '#172B4D' }}>Filters</strong>
          <button type="button" onClick={onClose} aria-label="Close filters" style={{ width: 40, height: 40, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', border: 'none', background: 'none', color: '#42526E', cursor: 'pointer' }}>
            <X size={20} aria-hidden />
          </button>
        </div>
        <div style={{ flex: 1, minHeight: 0, overflowY: 'auto' }}>{children}</div>
        <div style={{ flex: 'none', padding: '12px 16px calc(12px + env(safe-area-inset-bottom))', borderTop: '1px solid #DFE1E6' }}>
          <button type="button" onClick={onClose} style={{ width: '100%', height: 46, border: 'none', borderRadius: 6, background: '#0052CC', color: '#FFFFFF', fontSize: 15, fontWeight: 600, cursor: 'pointer' }}>Done</button>
        </div>
      </aside>
    </div>
  );
}

/** What a column stands for, carried into issues created inline in it. */
function inlinePresetsFor(groupBy: string, columnKey: string): InlineCreatePresets | undefined {
  const asId = Number(columnKey);
  if (groupBy === 'assignee' && Number.isFinite(asId)) return { assigneeId: asId };
  if (groupBy === 'epic' && Number.isFinite(asId)) return { epicId: asId };
  if (groupBy === 'priority' && (PRIORITIES as readonly string[]).includes(columnKey)) return { priority: columnKey as Priority };
  return undefined;
}

export default function BoardPage() {
  const b = useBoardPage();
  const ticketPerms = useTicketPermissions(b.projectId);
  // Phones show one status column at a time, picked from a strip of tabs or by swiping,
  // and keep the filter bar behind a button.
  const isMobile = useIsMobile();
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [mobileColumnId, setMobileColumnId] = useState<string | null>(null);
  const swipeStart = useRef<{ x: number; y: number } | null>(null);

  // Loading state
  if (b.loading) {
    return (
      <div
        style={{
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'center',
          height: '100vh',
          backgroundColor: '#FBFBFC',
          fontFamily: tokens.fontFamily.sans,
        }}
      >
        <div style={{ fontSize: 'var(--text-body-lg)', color: '#5E6C84' }}>Loading board...</div>
      </div>
    );
  }

  // Error state
  if (b.error) {
    return (
      <div
        style={{
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'center',
          height: '100vh',
          backgroundColor: '#FBFBFC',
          fontFamily: tokens.fontFamily.sans,
        }}
      >
        <div
          style={{
            textAlign: 'center',
            padding: '24px',
            backgroundColor: '#FFFFFF',
            borderRadius: '3px',
            border: '1px solid #DFE1E6',
            maxWidth: '400px',
          }}
        >
          <div style={{ fontSize: 'var(--text-subtitle)', fontWeight: 600, color: '#E34935', marginBottom: '8px' }}>
            Error
          </div>
          <div style={{ fontSize: 'var(--text-body-lg)', color: '#5E6C84', marginBottom: '16px' }}>
            {b.error}
          </div>
          <button
            onClick={() => window.location.reload()}
            style={{
              backgroundColor: '#0052CC',
              color: '#FFFFFF',
              border: 'none',
              borderRadius: '3px',
              padding: '8px 16px',
              fontSize: 'var(--text-body-lg)',
              fontWeight: 500,
              cursor: 'pointer',
              fontFamily: tokens.fontFamily.sans,
            }}
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  // Empty state
  if (b.statuses.length === 0) {
    return (
      <div
        style={{
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'center',
          height: '100vh',
          backgroundColor: '#FBFBFC',
          fontFamily: tokens.fontFamily.sans,
        }}
      >
        <div style={{ textAlign: 'center', padding: '24px' }}>
          <div style={{ fontSize: 'var(--text-subtitle)', fontWeight: 600, color: '#172B4D', marginBottom: '8px' }}>
            No workflow statuses found
          </div>
          <div style={{ fontSize: 'var(--text-body-lg)', color: '#5E6C84', marginBottom: '16px' }}>
            Please configure workflow statuses in project settings to use the board.
          </div>
          <button
            onClick={() => (window.location.href = `/settings/workflow`)}
            style={{
              backgroundColor: '#0052CC',
              color: '#FFFFFF',
              border: 'none',
              borderRadius: '3px',
              padding: '8px 16px',
              fontSize: 'var(--text-body-lg)',
              fontWeight: 500,
              cursor: 'pointer',
              fontFamily: tokens.fontFamily.sans,
            }}
          >
            Go to Settings
          </button>
        </div>
      </div>
    );
  }

  const activeIndex = Math.max(0, b.groupColumns.findIndex((column) => String(column.id) === mobileColumnId));
  const activeColumn = b.groupColumns[activeIndex];
  const visibleColumns = isMobile && activeColumn ? [activeColumn] : b.groupColumns;

  return (
    <div
      style={{
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        backgroundColor: '#FBFBFC',
        fontFamily: tokens.fontFamily.sans,
      }}
    >
      {isMobile && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 12px', background: '#FFFFFF', borderBottom: '1px solid #DFE1E6', flex: 'none' }}>
          <button
            type="button"
            onClick={() => setFiltersOpen((open) => !open)}
            aria-expanded={filtersOpen}
            style={{ height: 40, display: 'inline-flex', alignItems: 'center', gap: 6, padding: '0 14px', border: `1px solid ${b.activeFilterCount > 0 ? '#0052CC' : '#B3BAC5'}`, borderRadius: 6, background: b.activeFilterCount > 0 ? '#DEEBFF' : '#FFFFFF', color: b.activeFilterCount > 0 ? '#0052CC' : '#172B4D', fontSize: 14, fontWeight: 600, fontFamily: tokens.fontFamily.sans, cursor: 'pointer' }}
          >
            <ListFilter size={16} aria-hidden />
            Filters{b.activeFilterCount > 0 ? ` (${b.activeFilterCount})` : ''}
          </button>
        </div>
      )}

      {/* Toolbar */}
      {(!isMobile || filtersOpen) && <FilterDrawer mobile={isMobile} onClose={() => setFiltersOpen(false)}><BoardToolbar
        compact={isMobile}
        boardName={b.boardName}
        isEditingName={b.isEditingName}
        onNameChange={b.setBoardName}
        onToggleEditName={() => b.setIsEditingName(!b.isEditingName)}
        searchQuery={b.searchDraft}
        onSearchChange={b.setSearchDraft}
        assigneeFilter={b.assigneeFilter}
        onAssigneeFilterChange={(v) => b.setFilter('assignee', v)}
        assignees={b.assigneeOptions}
        typeFilter={b.typeFilter}
        onTypeFilterChange={(v) => b.setFilter('type', v)}
        types={b.typeOptions}
        epicFilter={b.epicFilter}
        onEpicFilterChange={(v) => b.setFilter('epic', v)}
        epics={b.epicOptions}
        priorityFilter={b.priorityFilter}
        onPriorityFilterChange={(v) => b.setFilter('priority', v)}
        priorities={b.priorityOptions}
        labelFilter={b.labelFilter}
        onLabelFilterChange={(v) => b.setFilter('label', v)}
        labels={b.labelOptions}
        projectId={b.projectId}
        projectLabels={b.labels}
        onProjectLabelsChange={b.setLabels}
        onLabelsMutated={b.refreshBoard}
        sprintFilter={b.sprintFilter}
        onSprintFilterChange={(v) => b.setFilter('sprint', v)}
        sprints={b.sprintOptions}
        groupBy={b.groupBy}
        onGroupByChange={(v) => b.setFilter('groupBy', v)}
        showArchived={b.showArchived}
        onToggleArchived={() => b.setFilter('showArchived', !b.showArchived)}
        showSubtasks={b.showSubtasks}
        onToggleSubtasks={() => b.setFilter('showSubtasks', !b.showSubtasks)}
      /></FilterDrawer>}

      {/* Active filters, spelled out and individually removable */}
      <ActiveFilterChips
        filters={b.filters}
        assignees={b.assigneeOptions}
        types={b.typeOptions}
        epics={b.epicOptions}
        priorities={b.priorityOptions}
        labels={b.labelOptions}
        sprints={b.sprintOptions}
        onRemove={(key) => b.setFilter(key, DEFAULT_BOARD_FILTERS[key] as never)}
        onClearAll={b.clearFilters}
      />

      {/* Nothing matched the filters. Say so, rather than showing a wall of empty
          columns that reads as "we lost your work". The server does the filtering
          now, so an empty result and an empty project look alike from here - the
          active filter count is what tells them apart. */}
      {b.filteredTickets.length === 0 && b.activeFilterCount > 0 && (
        <NoFilterMatchBanner
          hiddenCount={b.tickets.length}
          activeFilterCount={b.activeFilterCount}
          onClear={b.clearFilters}
        />
      )}

      {isMobile && b.groupColumns.length > 1 && (
        <div role="group" aria-label="Board columns" style={{ display: 'flex', gap: 6, padding: '10px 12px 0', overflowX: 'auto', flex: 'none', scrollbarWidth: 'none' }}>
          {b.groupColumns.map((column) => {
            const key = String(column.id);
            const active = key === String(activeColumn.id);
            const count = b.columnTotals[key] ?? (b.groupedTickets[column.id] || []).length;
            return (
              <button
                key={key}
                type="button"
                aria-pressed={active}
                onClick={() => setMobileColumnId(key)}
                style={{ flex: 'none', height: 36, padding: '0 14px', border: `1.5px solid ${active ? '#0052CC' : '#B3BAC5'}`, borderRadius: 18, background: active ? '#DEEBFF' : '#FFFFFF', color: active ? '#0052CC' : '#172B4D', fontSize: 13, fontWeight: active ? 600 : 500, fontFamily: tokens.fontFamily.sans, whiteSpace: 'nowrap', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 6 }}
              >
                <span aria-hidden style={{ width: 8, height: 8, borderRadius: '50%', background: column.color, flexShrink: 0 }} />
                {column.name} · {count}
              </button>
            );
          })}
        </div>
      )}

      {/* Board Container */}
      <div
        onTouchStart={isMobile ? (e) => { swipeStart.current = { x: e.touches[0].clientX, y: e.touches[0].clientY }; } : undefined}
        onTouchEnd={isMobile ? (e) => {
          const start = swipeStart.current;
          swipeStart.current = null;
          if (!start) return;
          const dx = e.changedTouches[0].clientX - start.x;
          const dy = e.changedTouches[0].clientY - start.y;
          // A deliberate sideways swipe, not a vertical scroll.
          if (Math.abs(dx) < 60 || Math.abs(dy) > 40) return;
          const next = b.groupColumns[activeIndex + (dx < 0 ? 1 : -1)];
          if (next) setMobileColumnId(String(next.id));
        } : undefined}
        style={{
          flex: 1,
          minHeight: 0,
          overflowX: isMobile ? 'hidden' : 'auto',
          overflowY: 'hidden',
          padding: isMobile ? '10px 12px' : '16px 24px',
        }}
      >
        <div
          style={{
            display: 'flex',
            gap: 16,
            height: '100%',
            alignItems: 'flex-start',
          }}
        >
          {visibleColumns.map((column) => {
            const colKey = String(column.id);
            const columnIssues = b.groupedTickets[column.id] || [];
            // Only persist collapse for status grouping to avoid leaking between view modes
            const collapsible = b.groupBy === 'none';
            const isCollapsed = !isMobile && collapsible && b.collapsedColumns.has(colKey);
            return (
              <BoardColumn
                key={column.id}
                id={column.id}
                name={column.name}
                color={column.color}
                issues={columnIssues}
                onAddIssue={() => {
                  if (b.groupBy === 'none') {
                    b.handleAddIssue(Number(column.id));
                  } else {
                    b.handleAddIssue(b.statuses[0]?.id || 0);
                  }
                }}
                inlineCreate={{
                  projectId: b.projectId,
                  statusId: b.groupBy === 'none' ? Number(column.id) : (b.statuses[0]?.id || 0),
                  members: b.members,
                  presets: inlinePresetsFor(b.groupBy, colKey),
                  onCreated: b.handleIssueCreated,
                }}
                onIssueClick={b.openTicket}
                onDragStart={b.handleDragStart}
                onDragEnd={b.handleDragEnd}
                onDragOver={b.handleDragOver}
                onDragLeave={b.handleDragLeave}
                onDrop={b.handleDrop}
                draggedIssue={b.draggedIssue}
                isDraggingOver={b.dragOverStatusId !== null && (
                  typeof column.id === 'number'
                    ? b.dragOverStatusId === column.id
                    : b.dragOverStatusId === Number(column.id)
                )}
                dropBlocked={b.isDropBlocked(column.id)}
                selectedIds={b.selectedTicketIds}
                onToggleSelect={(issueId, e) => b.handleToggleSelect(issueId, e, columnIssues)}
                issueActions={(issue) => ({
                  // Hidden only when the issue is already assigned to me.
                  onAssignToMe:
                    ticketPerms.edit && b.user && (!issue.assignee || issue.assignee.id !== b.currentMember?.user_id)
                      ? () => b.assignToMe(issue.id)
                      : undefined,
                  onCopyLink: () => b.copyIssueLink(issue.id),
                  onToggleArchive: ticketPerms.edit ? () => b.toggleArchiveIssue(issue.id, !!issue.archived) : undefined,
                  // Only offered to people the API would let delete (ticket permissions).
                  onDelete: ticketPerms.delete ? () => b.openCardDelete(issue.id) : undefined,
                })}
                collapsed={isCollapsed}
                fluid={isMobile}
                onToggleCollapse={collapsible ? () => b.toggleColumnCollapsed(colKey) : undefined}
                totalCount={b.columnTotals[colKey]}
                // A column with no cursor holds nothing further, so it gets no
                // button. Grouping by priority, the catch-all column cannot be
                // expressed as a filter, so it cannot be continued either.
                onLoadMore={b.columnCursors[colKey] ? () => b.loadMoreInColumn(colKey) : undefined}
                loadingMore={b.loadingColumn === colKey}
              />
            );
          })}
        </div>
      </div>

      {/* Subtasks on show with nobody assigned: their cards are highlighted above. */}
      {b.unassignedSubtaskCount > 0 && <UnassignedSubtasksWarning count={b.unassignedSubtaskCount} />}

      {/* Bulk action bar */}
      {b.selectedTicketIds.size > 0 && (
        <BulkActionBar
          selectedCount={b.selectedTicketIds.size}
          onClear={b.clearSelection}
          onApply={b.applyBulkUpdate}
          members={b.members}
          statuses={b.statuses}
          selectedTickets={b.tickets
            .filter((t) => b.selectedTicketIds.has(t.id))
            .map((t) => ({ statusId: t.statusId, preBlockStatusId: t.preBlockStatusId }))}
          labels={b.labels}
          sprints={b.boardSprints}
          epics={b.epics}
          onArchive={ticketPerms.edit ? b.archiveSelected : undefined}
          onDelete={ticketPerms.delete ? () => b.setShowBulkDeleteConfirm(true) : undefined}
          canEdit={ticketPerms.edit}
          canMove={ticketPerms.move}
        />
      )}

      {/* Ask for a merge request link or comment before a card enters an
          evidence-required status (In Review, Testing, Done, …). */}
      {b.doneEvidenceCtx && (
        <DoneEvidenceModal
          isOpen={true}
          ticketKey={b.doneEvidenceCtx.ticketKey}
          targetStatusName={b.statuses.find((s) => s.id === b.doneEvidenceCtx!.targetStatusId)?.name}
          onClose={() => b.setDoneEvidenceCtx(null)}
          onSubmit={b.submitDoneEvidence}
        />
      )}

      {/* Delete a single issue from its card menu */}
      <CardDeleteDialog
        cardDeleteId={b.cardDeleteId}
        cardDeleteTicket={b.cardDeleteTicket}
        cardDeleteImpact={b.cardDeleteImpact}
        cardDeleting={b.cardDeleting}
        onConfirm={b.confirmCardDelete}
        onCancel={() => b.setCardDeleteId(null)}
      />

      {/* Bulk delete confirmation */}
      <BulkDeleteDialog
        isOpen={b.showBulkDeleteConfirm}
        count={b.selectedTicketIds.size}
        busy={b.bulkDeleting}
        onConfirm={b.deleteSelected}
        onCancel={() => b.setShowBulkDeleteConfirm(false)}
      />

      {/* Create Issue Modal */}
      <CreateIssueModal
        isOpen={b.showCreateModal}
        onClose={() => {
          b.setShowCreateModal(false);
          b.setSelectedStatusId(null);
        }}
        projectId={b.projectId}
        defaultStatusId={b.selectedStatusId || undefined}
        onIssueCreated={b.handleIssueCreated}
      />

      {/* Ticket Detail Modal */}
      {b.selectedTicketId && (
        <TicketDetailModal
          isOpen={!!b.selectedTicketId}
          onClose={b.closeTicket}
          projectId={b.projectId}
          ticketId={b.selectedTicketId}
          onTicketUpdated={b.handleIssueCreated}
        />
      )}
    </div>
  );
}
