import React from 'react';
import { Plus, Search } from 'lucide-react';
import { ButtonCore, FilterSelect } from '@/components/ui';
import { PRIORITY_OPTIONS } from '@/lib/priority';
import { ProjectMember, WorkflowStatus } from '../../../../../lib/api/settings';
import { EpicListItem } from '../../../../../lib/api/epics';
import { COLORS } from './constants';

interface BacklogToolbarProps {
  searchQuery: string;
  setSearchQuery: (value: string) => void;
  onCreateIssue: () => void;
  members: ProjectMember[];
  statuses: WorkflowStatus[];
  epicsList: EpicListItem[];
  assigneeFilter: (number | 'unassigned')[];
  setAssigneeFilter: (value: (number | 'unassigned')[]) => void;
  typeFilter: string | 'all';
  setTypeFilter: (value: string | 'all') => void;
  priorityFilter: string | 'all';
  setPriorityFilter: (value: string | 'all') => void;
  statusFilter: number[];
  setStatusFilter: (value: number[]) => void;
  epicFilter: number | 'all';
  setEpicFilter: (value: number | 'all') => void;
}

export function BacklogToolbar({
  searchQuery,
  setSearchQuery,
  onCreateIssue,
  members,
  statuses,
  epicsList,
  assigneeFilter,
  setAssigneeFilter,
  typeFilter,
  setTypeFilter,
  priorityFilter,
  setPriorityFilter,
  statusFilter,
  setStatusFilter,
  epicFilter,
  setEpicFilter,
}: BacklogToolbarProps) {
  return (
    <div style={{ flexShrink: 0, padding: '16px 24px', background: COLORS.cardBg, borderBottom: `2px solid ${COLORS.border}` }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 'var(--text-display)', fontWeight: 500, color: COLORS.textPrimary }}>Backlog</h1>
          <p style={{ margin: '4px 0 0 0', fontSize: 'var(--text-body-lg)', color: COLORS.textSecondary }}>
            Plan your sprints by dragging issues from backlog
          </p>
        </div>
        <ButtonCore variant="primary" size="md" leftIcon={<Plus size={16} />} onClick={onCreateIssue}>
          Create Issue
        </ButtonCore>
      </div>

      {/* Search Bar */}
      <div style={{ position: 'relative', maxWidth: 400 }}>
        <Search size={16} style={{ position: 'absolute', left: 8, top: 8, color: COLORS.textTertiary }} />
        <input
          type="text"
          placeholder="Search issues..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          style={{
            width: '100%',
            padding: '6px 12px 6px 32px',
            border: `2px solid ${COLORS.border}`,
            borderRadius: 3,
            fontSize: 'var(--text-body-lg)',
            color: COLORS.textPrimary,
            outline: 'none',
            transition: 'border-color 150ms',
          }}
          onFocus={(e) => e.currentTarget.style.borderColor = COLORS.primary}
          onBlur={(e) => e.currentTarget.style.borderColor = COLORS.border}
        />
      </div>

      {/* Filter & Sort Toolbar */}
      <div style={{ display: 'flex', gap: 8, marginTop: 12, alignItems: 'center', flexWrap: 'wrap' }}>
        <FilterSelect<number | 'unassigned'>
          multiple
          values={assigneeFilter}
          onChange={setAssigneeFilter}
          options={[
            { value: 'unassigned', label: 'Unassigned' },
            ...members.map((m) => ({ value: m.user_id as number | 'unassigned', label: m.name || m.email })),
          ]}
          allLabel="All assignees"
        />
        <FilterSelect<string>
          value={typeFilter}
          onChange={setTypeFilter}
          options={[
            { value: 'task', label: 'Task' },
            { value: 'bug', label: 'Bug' },
            { value: 'story', label: 'Story' },
            { value: 'epic', label: 'Epic' },
            { value: 'subtask', label: 'Subtask' },
          ]}
          allValue="all"
          allLabel="All types"
        />
        <FilterSelect<string>
          value={priorityFilter}
          onChange={setPriorityFilter}
          options={PRIORITY_OPTIONS.map((o) => ({ value: o.value, label: o.label }))}
          allValue="all"
          allLabel="All priorities"
        />
        <FilterSelect<number>
          multiple
          values={statusFilter}
          onChange={setStatusFilter}
          options={statuses.map((s) => ({ value: s.id, label: s.name }))}
          allLabel="All statuses"
        />
        <FilterSelect<number | 'all'>
          value={epicFilter}
          onChange={setEpicFilter}
          options={epicsList.map((e) => ({ value: e.id, label: e.title }))}
          allValue="all"
          allLabel="All epics"
        />
      </div>
    </div>
  );
}
