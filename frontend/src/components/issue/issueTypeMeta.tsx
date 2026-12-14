import {
  Zap,
  BookOpen,
  CheckSquare,
  Bug,
  ListTree,
  Ban,
  Pause,
  Link2,
  Copy,
  type LucideIcon,
} from 'lucide-react';

/**
 * Single source of truth for issue-type and issue-link iconography.
 *
 * Previously each consumer (CreateIssueModal, IssueHierarchyBreadcrumb,
 * IssueLinkList) carried its own emoji map, which drifted apart and rendered
 * raw emoji instead of icons. These maps keep them in sync and on the Lucide
 * icon system used across the rest of the app.
 */

export type IssueTypeKey = 'epic' | 'story' | 'task' | 'bug' | 'subtask';

export const ISSUE_TYPE_ICON: Record<string, LucideIcon> = {
  epic: Zap,
  story: BookOpen,
  task: CheckSquare,
  bug: Bug,
  subtask: ListTree,
};

/** Fill colour of an issue type's badge, shared by board cards and the ticket modal. */
export const ISSUE_TYPE_COLOR: Record<string, string> = {
  task: '#0052CC',
  bug: '#E34935',
  story: '#00875A',
  epic: '#6554C0',
};
export const ISSUE_TYPE_FALLBACK_COLOR = '#8993A4';

export function issueTypeColor(type?: string | null): string {
  return (type && ISSUE_TYPE_COLOR[type]) || ISSUE_TYPE_FALLBACK_COLOR;
}

/** The coloured letter tile (T / B / S / E) used for an issue type on cards and in the ticket modal. */
export function IssueTypeTile({ type, size = 16 }: { type?: string | null; size?: number }) {
  const letter = type && ISSUE_TYPE_COLOR[type] ? type[0].toUpperCase() : '?';
  return (
    <span
      aria-hidden
      style={{
        width: size,
        height: size,
        flex: 'none',
        borderRadius: 3,
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: issueTypeColor(type),
        color: '#FFFFFF',
        fontSize: 'var(--text-caption)',
        fontWeight: 600,
        lineHeight: 1,
      }}
    >
      {letter}
    </span>
  );
}

export const ISSUE_TYPE_LABEL: Record<string, string> = {
  epic: 'Epic',
  story: 'Story',
  task: 'Task',
  bug: 'Bug',
  subtask: 'Subtask',
};

export type LinkTypeKey =
  | 'blocks'
  | 'blocked_by'
  | 'relates_to'
  | 'duplicates'
  | 'duplicated_by';

export const LINK_TYPE_ICON: Record<string, LucideIcon> = {
  blocks: Ban,
  blocked_by: Pause,
  relates_to: Link2,
  duplicates: Copy,
  duplicated_by: Copy,
};
