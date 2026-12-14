'use client';

import React from 'react';
import { Plus, Package, ChevronDown, ChevronRight } from 'lucide-react';
import { tokens } from '../../design-system/tokens';
import { IssueCard, IssueCardData, IssueCardActions } from './IssueCard';
import { InlineCreateIssue, InlineCreateIssueHandle, InlineCreatePresets } from './InlineCreateIssue';
import type { ProjectMember } from '../../lib/api/settings';

interface BoardColumnProps {
  id: number | string;
  name: string;
  color?: string;
  issues: IssueCardData[];
  /** Opens the create-issue modal, pre-set to this column. Unused when `inlineCreate` is set. */
  onAddIssue: () => void;
  /** When set, the column creates Tasks inline at its bottom instead of opening the modal. */
  inlineCreate?: {
    projectId: number;
    statusId: number;
    members: ProjectMember[];
    presets?: InlineCreatePresets;
    onCreated: () => void | Promise<void>;
  };
  onIssueClick: (issueId: number) => void;
  onDragStart: (e: React.DragEvent, issue: IssueCardData) => void;
  onDragEnd: () => void;
  onDragOver: (e: React.DragEvent, columnId: number | string) => void;
  onDragLeave: (e: React.DragEvent) => void;
  onDrop: (e: React.DragEvent, columnId: number | string) => void;
  draggedIssue: IssueCardData | null;
  isDraggingOver: boolean;
  /** True while a card is being dragged that can't legally drop here (transition cap). */
  dropBlocked?: boolean;
  // Multi-select
  selectedIds?: Set<number>;
  onToggleSelect?: (issueId: number, e: React.MouseEvent) => void;
  // Column collapse
  collapsed?: boolean;
  /** Phone layout: fill the available width instead of the fixed desktop column width. */
  fluid?: boolean;
  onToggleCollapse?: () => void;
  /** Per-issue "..." menu actions, resolved by the board for each issue. */
  issueActions?: (issue: IssueCardData) => Omit<IssueCardActions, 'onOpen'>;
  /**
   * How many cards this column holds in all, when that is more than are loaded.
   * The board passes the server's count so the header is the size of the column
   * and not the size of the page; the sprint board, which loads its issues whole,
   * passes nothing and keeps counting what it was given.
   */
  totalCount?: number;
  /** Fetches the next cards into this column; absent when there are no more. */
  onLoadMore?: () => void;
  loadingMore?: boolean;
}

export const BoardColumn: React.FC<BoardColumnProps> = ({
  id,
  name,
  color = '#42526E',
  issues,
  onAddIssue,
  inlineCreate,
  onIssueClick,
  onDragStart,
  onDragEnd,
  onDragOver,
  onDragLeave,
  onDrop,
  draggedIssue,
  isDraggingOver,
  dropBlocked = false,
  selectedIds,
  onToggleSelect,
  collapsed = false,
  fluid = false,
  onToggleCollapse,
  issueActions,
  totalCount,
  onLoadMore,
  loadingMore = false,
}) => {
  const [isHovered, setIsHovered] = React.useState(false);
  const inlineRef = React.useRef<InlineCreateIssueHandle>(null);
  // The footer's top shadow only shows while the cards actually overflow (i.e. scroll under it).
  const scrollRef = React.useRef<HTMLDivElement>(null);
  const [overflowing, setOverflowing] = React.useState(false);
  React.useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const check = () => setOverflowing(el.scrollHeight > el.clientHeight + 1);
    check();
    const observer = new ResizeObserver(check);
    observer.observe(el);
    return () => observer.disconnect();
  }, [issues.length, collapsed]);
  const addIssue = inlineCreate ? () => inlineRef.current?.open() : onAddIssue;
  const inlineForm = inlineCreate && (
    <InlineCreateIssue
      ref={inlineRef}
      projectId={inlineCreate.projectId}
      statusId={inlineCreate.statusId}
      members={inlineCreate.members}
      presets={inlineCreate.presets}
      onCreated={inlineCreate.onCreated}
    />
  );
  const shownCount = totalCount ?? issues.length;
  const hiddenCount = Math.max(0, shownCount - issues.length);

  if (collapsed) {
    return (
      <div
        onDragOver={(e) => {
          e.preventDefault();
          onDragOver(e, id);
        }}
        onDragLeave={(e) => {
          const relatedTarget = e.relatedTarget as Node | null;
          if (relatedTarget && e.currentTarget.contains(relatedTarget)) {
            return;
          }
          onDragLeave(e);
        }}
        onDrop={(e) => onDrop(e, id)}
        style={{
          minWidth: 48,
          width: 48,
          backgroundColor: '#F7F8F9',
          borderRadius: 10,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          maxHeight: '100%',
          border: isDraggingOver ? '2px dashed #4C9AFF' : '2px solid transparent',
          transition: 'border-color 0.15s ease',
          padding: '8px 4px',
          gap: 8,
        }}
        title={`${name} (${issues.length})`}
      >
        <button
          onClick={onToggleCollapse}
          style={{
            background: 'transparent',
            border: 'none',
            padding: 2,
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            borderRadius: 3,
          }}
          title="Expand column"
        >
          <ChevronRight size={16} color="#42526E" />
        </button>
        <div
          style={{
            width: 8,
            height: 8,
            borderRadius: '50%',
            backgroundColor: color,
          }}
        />
        <div
          style={{
            writingMode: 'vertical-rl',
            transform: 'rotate(180deg)',
            fontSize: 'var(--text-body)',
            fontWeight: 600,
            color: '#5E6C84',

            letterSpacing: '0.04em',
            fontFamily: tokens.fontFamily.sans,
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            maxHeight: 180,
          }}
        >
          {name}
        </div>
        <span
          style={{
            fontSize: 'var(--text-caption)',
            fontWeight: 600,
            color: '#5E6C84',
            background: '#EBECF0',
            borderRadius: 10,
            padding: '2px 6px',
            fontFamily: tokens.fontFamily.sans,
          }}
        >
          {shownCount}
        </span>
      </div>
    );
  }

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        onDragOver(e, id);
      }}
      onDragLeave={(e) => {
        const relatedTarget = e.relatedTarget as Node | null;
        if (relatedTarget && e.currentTarget.contains(relatedTarget)) {
          return;
        }
        onDragLeave(e);
      }}
      onDrop={(e) => onDrop(e, id)}
      style={{
        minWidth: fluid ? 0 : 296,
        width: fluid ? '100%' : 296,
        // A blocked target reads as "not here": dimmed, muted, never the drop highlight.
        backgroundColor: dropBlocked ? '#F7F8F9' : (isDraggingOver ? '#E9F2FF' : '#F7F8F9'),
        borderRadius: 10,
        display: 'flex',
        flexDirection: 'column',
        maxHeight: '100%',
        border: dropBlocked
          ? '2px solid transparent'
          : (isDraggingOver ? '2px dashed #4C9AFF' : '2px solid transparent'),
        opacity: dropBlocked ? 0.45 : 1,
        cursor: dropBlocked ? 'not-allowed' : undefined,
        transition: 'background-color 0.15s ease, border-color 0.15s ease, opacity 0.15s ease',
      }}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
    >
      {/* Column Header (phones: the column switcher above already names it and shows the count) */}
      <div
        style={{
          padding: '12px 12px 8px',
          display: fluid ? 'none' : 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexShrink: 0,
        }}
      >
        {/* Left: Name + Count */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          {onToggleCollapse && (
            <button
              onClick={onToggleCollapse}
              style={{
                background: 'transparent',
                border: 'none',
                padding: 0,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
              title="Collapse column"
            >
              <ChevronDown size={14} color="#42526E" />
            </button>
          )}
          <div
            style={{
              width: 8,
              height: 8,
              borderRadius: '50%',
              backgroundColor: color,
            }}
          />
          <h3
            style={{
              margin: 0,
              fontSize: 'var(--text-body)',
              fontWeight: 600,
              color: '#172B4D',
              letterSpacing: '-0.006em',
              fontFamily: tokens.fontFamily.sans,
            }}
          >
            {name}
          </h3>
          <span
            style={{
              fontSize: 'var(--text-caption)',
              fontWeight: 600,
              color: '#8993A4',
              background: 'transparent',
              borderRadius: 10,
              padding: '1px 7px',
              lineHeight: '16px',
              fontFamily: tokens.fontFamily.sans,
            }}
          >
            {shownCount}
          </span>
        </div>

        {/* Right: Actions */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          {/* Add issue button */}
          <button
            onClick={addIssue}
            aria-label="Add issue"
            style={{
              background: 'transparent',
              border: 'none',
              padding: 4,
              cursor: 'pointer',
              borderRadius: '3px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              opacity: isHovered ? 1 : 0,
              transition: 'all 0.15s ease',
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.backgroundColor = '#EBECF0';
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.backgroundColor = 'transparent';
            }}
            title="Add issue"
          >
            <Plus size={16} color="#42526E" />
          </button>
        </div>
      </div>

      {/* Issues List - Scrollable */}
      <div
        ref={scrollRef}
        style={{
          flex: 1,
          overflowY: 'auto',
          overflowX: 'hidden',
          padding: fluid ? '10px 10px' : '0 10px 10px',
          minHeight: 100,
        }}
      >
        {issues.length > 0 ? (
          <>
            {issues.map((issue) => (
              <IssueCard
                key={issue.id}
                issue={issue}
                onDragStart={onDragStart}
                onDragEnd={onDragEnd}
                onClick={() => onIssueClick(issue.id)}
                isDragged={draggedIssue?.id === issue.id}
                isSelected={selectedIds?.has(issue.id) || false}
                onSelectToggle={
                  onToggleSelect
                    ? (e) => onToggleSelect(issue.id, e)
                    : undefined
                }
                actions={issueActions?.(issue)}
              />
            ))}
            {onLoadMore && (
              <button
                onClick={onLoadMore}
                disabled={loadingMore}
                style={{
                  width: '100%',
                  background: '#FFFFFF',
                  border: '1px solid #DFE1E6',
                  borderRadius: 3,
                  padding: '6px 8px',
                  marginTop: 4,
                  fontSize: 'var(--text-small)',
                  fontWeight: 600,
                  color: '#44546F',
                  cursor: loadingMore ? 'default' : 'pointer',
                  fontFamily: tokens.fontFamily.sans,
                }}
              >
                {loadingMore
                  ? 'Loading...'
                  : hiddenCount > 0
                    ? `Load ${Math.min(hiddenCount, 50)} more of ${hiddenCount}`
                    : 'Load more'}
              </button>
            )}
          </>
        ) : (
          /* Empty state */
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '40px 20px',
              textAlign: 'center',
            }}
          >
            <div
              style={{
                width: 48,
                height: 48,
                borderRadius: '50%',
                backgroundColor: '#EBECF0',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                marginBottom: 12,
              }}
            >
              <Package size={24} color="#C1C7D0" />
            </div>
            <p
              style={{
                margin: 0,
                fontSize: 'var(--text-body)',
                fontWeight: 400,
                color: '#8993A4',
                fontFamily: tokens.fontFamily.sans,
                marginBottom: 8,
              }}
            >
              No issues yet
            </p>
            {!inlineCreate && <button
              onClick={onAddIssue}
              style={{
                background: 'transparent',
                border: '1px solid #DFE1E6',
                borderRadius: '3px',
                padding: '6px 12px',
                fontSize: 'var(--text-small)',
                fontWeight: 500,
                color: '#42526E',
                cursor: 'pointer',
                fontFamily: tokens.fontFamily.sans,
                display: 'flex',
                alignItems: 'center',
                gap: 4,
                transition: 'all 0.15s ease',
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.backgroundColor = '#EBECF0';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.backgroundColor = 'transparent';
              }}
            >
              <Plus size={14} />
              Create issue
            </button>}
          </div>
        )}

        {/* Drop zone indicator */}
        {isDraggingOver && (
          <div
            style={{
              border: '2px dashed #0052CC',
              borderRadius: '3px',
              padding: 16,
              textAlign: 'center',
              backgroundColor: 'rgba(0, 82, 204, 0.04)',
              color: '#0052CC',
              fontSize: 'var(--text-small)',
              fontWeight: 500,
              fontFamily: tokens.fontFamily.sans,
              marginTop: issues.length > 0 ? 8 : 0,
            }}
          >
            Drop here
          </div>
        )}
      </div>

      {/* Inline create: pinned to the column's bottom like the Create issue footer, so cards scroll above it. */}
      {inlineForm && (
        <div
          style={{
            position: 'relative',
            zIndex: 1,
            flexShrink: 0,
            padding: '2px 10px 8px',
            background: '#F7F8F9',
            borderBottomLeftRadius: 8,
            borderBottomRightRadius: 8,
            boxShadow: overflowing ? '0 -6px 8px -6px rgba(9, 30, 66, 0.18)' : 'none',
            maxHeight: '70%',
            overflowY: 'auto',
          }}
        >
          {inlineForm}
        </div>
      )}

      {/* Create issue footer: always visible, flush with the column's bottom edge.
          Sits outside the scroll area, so cards scroll above it. */}
      {!inlineCreate && issues.length > 0 && (
        <button
          onClick={onAddIssue}
          style={{
            position: 'relative',
            zIndex: 1,
            flexShrink: 0,
            width: '100%',
            background: dropBlocked ? '#F7F8F9' : (isDraggingOver ? '#E9F2FF' : '#F7F8F9'),
            border: 'none',
            borderBottomLeftRadius: 8,
            borderBottomRightRadius: 8,
            padding: '10px 14px',
            textAlign: 'left',
            fontSize: 'var(--text-body)',
            fontWeight: 500,
            color: '#44546F',
            cursor: 'pointer',
            fontFamily: tokens.fontFamily.sans,
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            transition: 'background-color 0.15s ease, color 0.15s ease',
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.backgroundColor = '#E9F2FF';
            e.currentTarget.style.color = '#0052CC';
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.backgroundColor = dropBlocked ? '#F7F8F9' : (isDraggingOver ? '#E9F2FF' : '#F7F8F9');
            e.currentTarget.style.color = '#44546F';
          }}
        >
          <Plus size={14} />
          Create issue
        </button>
      )}
    </div>
  );
};
