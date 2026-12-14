'use client';

import React from 'react';
import {
  Search,
  ChevronDown,
  User,
  FileText,
  Zap,
  Calendar,
  MoreHorizontal,
  Settings,
  Share2,
  Download,
  Edit2,
  Check,
  Tag,
  Flag,
  X,
  Archive,
  ListTree,
} from 'lucide-react';
import { tokens } from '../../design-system/tokens';
import { Label } from '../../lib/api/settings';
import { LabelFilterDropdown } from './LabelFilterDropdown';
import { FilterSelect, ButtonCore } from '@/components/ui';

interface FilterOption {
  id: number | string;
  name: string;
  avatar?: string;
}

interface BoardToolbarProps {
  // The editable board-name block is optional: pages that show the name elsewhere
  // (e.g. the sprint board, whose name lives in its SprintHeader) pass showName={false}
  // and reuse the rest of the toolbar - search, filters, dropdown behaviour - unchanged.
  showName?: boolean;
  boardName?: string;
  isEditingName?: boolean;
  onNameChange?: (name: string) => void;
  onToggleEditName?: () => void;
  searchQuery: string;
  onSearchChange: (query: string) => void;
  /** Any of these people and/or 'unassigned'. Empty means no assignee filter. */
  assigneeFilter: (number | 'unassigned')[];
  onAssigneeFilterChange: (assignees: (number | 'unassigned')[]) => void;
  assignees: FilterOption[];
  typeFilter: string | 'all';
  onTypeFilterChange: (type: string | 'all') => void;
  types: FilterOption[];
  epicFilter: number | 'all';
  onEpicFilterChange: (epicId: number | 'all') => void;
  epics: FilterOption[];
  priorityFilter: string | 'all';
  onPriorityFilterChange: (priority: string | 'all') => void;
  priorities: FilterOption[];
  labelFilter?: string | 'all';
  onLabelFilterChange?: (label: string | 'all') => void;
  labels?: FilterOption[];
  // When these are supplied, the label filter becomes the pill menu with inline
  // create / rename / recolour / delete (same as the ticket modal). Without them it
  // falls back to the plain read-only list.
  projectId?: number;
  projectLabels?: Label[];
  onProjectLabelsChange?: React.Dispatch<React.SetStateAction<Label[]>>;
  onLabelsMutated?: () => void;
  sprintFilter?: number | 'all';
  onSprintFilterChange?: (sprintId: number | 'all') => void;
  sprints?: FilterOption[];
  groupBy: 'none' | 'assignee' | 'epic' | 'priority';
  onGroupByChange: (groupBy: 'none' | 'assignee' | 'epic' | 'priority') => void;
  showArchived?: boolean;
  onToggleArchived?: () => void;
  showSubtasks?: boolean;
  onToggleSubtasks?: () => void;
}

// Filter pill: shared FilterSelect (ui library), so board, sprint and backlog match.
// Module-level on purpose: a component defined inside BoardToolbar gets a new
// identity every render, which would remount the Select and close its menu.
const Dropdown: React.FC<{
  label: string;
  icon: React.ReactNode;
  value: string | number;
  options: FilterOption[];
  onChange: (value: any) => void;
  allLabel?: string;
}> = ({ label, icon, value, options, onChange, allLabel = 'All' }) => (
  <FilterSelect<string | number>
    icon={icon}
    value={value}
    onChange={onChange}
    options={options.map((o) => ({ value: o.id, label: o.name }))}
    allValue="all"
    allLabel={allLabel}
    ariaLabel={label}
  />
);

export const BoardToolbar: React.FC<BoardToolbarProps> = ({
  showName = true,
  boardName = '',
  isEditingName = false,
  onNameChange,
  onToggleEditName,
  searchQuery,
  onSearchChange,
  assigneeFilter,
  onAssigneeFilterChange,
  assignees,
  typeFilter,
  onTypeFilterChange,
  types,
  epicFilter,
  onEpicFilterChange,
  epics,
  priorityFilter,
  onPriorityFilterChange,
  priorities,
  labelFilter = 'all',
  onLabelFilterChange,
  labels = [],
  projectId,
  projectLabels,
  onProjectLabelsChange,
  onLabelsMutated,
  sprintFilter = 'all',
  onSprintFilterChange,
  sprints = [],
  groupBy,
  onGroupByChange,
  showArchived = false,
  onToggleArchived,
  showSubtasks = false,
  onToggleSubtasks,
}) => {
  const [showLabelDropdown, setShowLabelDropdown] = React.useState(false);
  const [showGroupByDropdown, setShowGroupByDropdown] = React.useState(false);

  const closeAllExcept = (keep: string) => {
    if (keep !== 'label') setShowLabelDropdown(false);
    if (keep !== 'groupBy') setShowGroupByDropdown(false);
  };
  const [tempBoardName, setTempBoardName] = React.useState(boardName);

  const nameInputRef = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    if (isEditingName && nameInputRef.current) {
      nameInputRef.current.focus();
      nameInputRef.current.select();
    }
  }, [isEditingName]);

  // Click outside handler to close all dropdowns
  React.useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as HTMLElement;
      // Check if click is outside any dropdown
      if (!target.closest('[data-dropdown]')) {
        setShowLabelDropdown(false);
        setShowGroupByDropdown(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, []);

  const handleNameSubmit = () => {
    if (tempBoardName.trim()) {
      onNameChange?.(tempBoardName.trim());
    } else {
      setTempBoardName(boardName);
    }
    onToggleEditName?.();
  };

  const handleNameKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      handleNameSubmit();
    } else if (e.key === 'Escape') {
      setTempBoardName(boardName);
      onToggleEditName?.();
    }
  };



  return (
    <div
      style={{
        position: 'sticky',
        top: 0,
        zIndex: 100,
        backgroundColor: '#FFFFFF',
        borderBottom: '1px solid #DFE1E6',
        padding: '12px 24px',
      }}
    >
      {/* Top row: Board name + Search */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginBottom: 12,
        }}
      >
        {/* Board name (editable) - hidden when the page shows the name elsewhere */}
        {!showName ? (
          <div />
        ) : (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', rowGap: 8 }}>
          {isEditingName ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <input
                ref={nameInputRef}
                type="text"
                value={tempBoardName}
                onChange={(e) => setTempBoardName(e.target.value)}
                onKeyDown={handleNameKeyDown}
                onBlur={handleNameSubmit}
                style={{
                  fontSize: 'var(--text-title)',
                  fontWeight: 600,
                  color: '#172B4D',
                  fontFamily: tokens.fontFamily.sans,
                  border: '2px solid #0052CC',
                  borderRadius: '3px',
                  padding: '4px 8px',
                  outline: 'none',
                  minWidth: 200,
                }}
              />
            </div>
          ) : (
            <div
              onClick={onToggleEditName}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                cursor: 'pointer',
                padding: '4px 8px',
                borderRadius: '3px',
                transition: 'background-color 0.15s ease',
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.backgroundColor = '#F4F5F7';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.backgroundColor = 'transparent';
              }}
            >
              <h1
                style={{
                  margin: 0,
                  fontSize: 'var(--text-title)',
                  fontWeight: 600,
                  color: '#172B4D',
                  fontFamily: tokens.fontFamily.sans,
                }}
              >
                {boardName}
              </h1>
              <Edit2 size={16} color="#8993A4" />
            </div>
          )}
        </div>
        )}

        {/* Search */}
        <div style={{ position: 'relative' }}>
          <Search
            size={14}
            color="#8993A4"
            style={{
              position: 'absolute',
              left: 10,
              top: '50%',
              transform: 'translateY(-50%)',
              pointerEvents: 'none',
            }}
          />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search issues..."
            style={{
              width: 240,
              height: 32,
              paddingLeft: 32,
              paddingRight: 12,
              border: '1px solid rgba(9,30,66,0.14)',
              borderRadius: '3px',
              backgroundColor: '#F4F5F7',
              color: '#172B4D',
              fontSize: 'var(--text-body)',
              fontFamily: tokens.fontFamily.sans,
              outline: 'none',
              transition: 'all 0.15s ease',
            }}
            onFocus={(e) => {
              e.currentTarget.style.backgroundColor = '#FFFFFF';
              e.currentTarget.style.borderColor = '#0052CC';
            }}
            onBlur={(e) => {
              e.currentTarget.style.backgroundColor = '#F4F5F7';
              e.currentTarget.style.borderColor = '#DFE1E6';
            }}
          />
        </div>
      </div>

      {/* Bottom row: Filters + View controls */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
        }}
      >
        {/* Left: Quick filters */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <FilterSelect<number | 'unassigned'>
            multiple
            icon={<User size={14} />}
            values={assigneeFilter}
            options={assignees.map((a) => ({
              value: a.id as number | 'unassigned',
              label: a.name || (a as any).email || 'Unknown',
            }))}
            onChange={onAssigneeFilterChange}
            allLabel="All assignees"
            ariaLabel="Assignee"
          />

          <Dropdown
            label="Type"
            icon={<FileText size={14} />}
            value={typeFilter}
            options={types}
            onChange={onTypeFilterChange}
            allLabel="All types"
          />

          <Dropdown
            label="Epic"
            icon={<Zap size={14} />}
            value={epicFilter}
            options={epics}
            onChange={onEpicFilterChange}
            allLabel="All epics"
          />

          <Dropdown
            label="Priority"
            icon={<Flag size={14} />}
            value={priorityFilter}
            options={priorities}
            onChange={onPriorityFilterChange}
            allLabel="All priorities"
          />

          {onLabelFilterChange && projectId != null && projectLabels && onProjectLabelsChange && (
            <LabelFilterDropdown
              projectId={projectId}
              labels={projectLabels}
              onLabelsChange={onProjectLabelsChange}
              value={labelFilter}
              onChange={onLabelFilterChange}
              isOpen={showLabelDropdown}
              onToggle={() => {
                const next = !showLabelDropdown;
                closeAllExcept('label');
                setShowLabelDropdown(next);
              }}
              onMutated={onLabelsMutated}
              allLabel="All labels"
            />
          )}

          {onLabelFilterChange && !(projectId != null && projectLabels && onProjectLabelsChange) && (
            <Dropdown
              label="Label"
              icon={<Tag size={14} />}
              value={labelFilter}
              options={labels}
              onChange={onLabelFilterChange}
              allLabel="All labels"
            />
          )}

          {onSprintFilterChange && (
            <Dropdown
              label="Sprint"
              icon={<Calendar size={14} />}
              value={sprintFilter}
              options={sprints}
              onChange={onSprintFilterChange}
              allLabel="All sprints"
            />
          )}
        </div>

        {/* Right: View controls + More */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          {/* Group-by control commented out: grouping is view-only and drag-to-move
              is disabled while grouped, so the control was misleading. Left in place
              behind `false` for easy restore. */}
          {false && (
          <div style={{ position: 'relative' }} data-dropdown>
            <button
              onClick={() => {
                setShowGroupByDropdown(!showGroupByDropdown);
              }}
              style={{
                background: '#FFFFFF',
                border: '1px solid rgba(9,30,66,0.14)',
                borderRadius: 8,
                height: 34,
                padding: '0 8px',
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                cursor: 'pointer',
                fontSize: 'var(--text-body)',
                fontWeight: 500,
                color: '#42526E',
                fontFamily: tokens.fontFamily.sans,
                transition: 'all 0.15s ease',
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.backgroundColor = '#F4F5F7';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.backgroundColor = '#FFFFFF';
              }}
            >
              <span style={{ color: '#8993A4', fontSize: 'var(--text-small)' }}>Group by:</span>
              <span>{groupBy === 'none' ? 'No grouping' : groupBy === 'assignee' ? 'Assignee' : groupBy === 'epic' ? 'Epic' : 'Priority'}</span>
              <ChevronDown size={14} />
            </button>

            {showGroupByDropdown && (
              <div
                style={{
                  position: 'absolute',
                  top: 'calc(100% + 4px)',
                  right: 0,
                  minWidth: 180,
                  backgroundColor: '#FFFFFF',
                  border: '1px solid rgba(9,30,66,0.14)',
                  borderRadius: 8,
                  boxShadow: '0 8px 24px rgba(9,30,66,0.18)',
                  zIndex: 1000,
                  padding: '4px 0',
                }}
              >
                {[
                  { id: 'none', name: 'No grouping' },
                  { id: 'assignee', name: 'Assignee' },
                  { id: 'epic', name: 'Epic' },
                  { id: 'priority', name: 'Priority' },
                ].map((option) => (
                  <div
                    key={option.id}
                    onClick={() => {
                      onGroupByChange(option.id as any);
                      setShowGroupByDropdown(false);
                    }}
                    style={{
                      padding: '8px 12px',
                      fontSize: 'var(--text-body)',
                      fontWeight: groupBy === option.id ? 600 : 400,
                      color: groupBy === option.id ? '#0052CC' : '#42526E',
                      cursor: 'pointer',
                      fontFamily: tokens.fontFamily.sans,
                      backgroundColor: groupBy === option.id ? 'rgba(0, 82, 204, 0.04)' : 'transparent',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                    }}
                    onMouseEnter={(e) => {
                      if (groupBy !== option.id) {
                        e.currentTarget.style.backgroundColor = '#F4F5F7';
                      }
                    }}
                    onMouseLeave={(e) => {
                      if (groupBy !== option.id) {
                        e.currentTarget.style.backgroundColor = 'transparent';
                      }
                    }}
                  >
                    <span>{option.name}</span>
                    {groupBy === option.id && <Check size={14} />}
                  </div>
                ))}
              </div>
            )}
          </div>
          )}

          {onToggleArchived && (
            <ButtonCore
              variant="secondary"
              size="md"
              aria-pressed={showArchived}
              onClick={onToggleArchived}
              title={showArchived ? 'Hide archived issues' : 'Show archived issues so you can restore them'}
              leftIcon={<Archive size={14} />}
            >
              {showArchived ? 'Showing archived' : 'Show archived'}
            </ButtonCore>
          )}

          {onToggleSubtasks && (
            <ButtonCore
              variant="secondary"
              size="md"
              aria-pressed={showSubtasks}
              onClick={onToggleSubtasks}
              title={showSubtasks ? 'Hide subtasks from the board' : 'Show subtasks as cards in their own status column'}
              leftIcon={<ListTree size={14} />}
            >
              {showSubtasks ? 'Showing subtasks' : 'Show subtasks'}
            </ButtonCore>
          )}

        </div>
      </div>
    </div>
  );
};
