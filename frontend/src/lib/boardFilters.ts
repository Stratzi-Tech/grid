/**
 * Board filter state, encoded in the URL.
 *
 * The URL is the single source of truth: filters are derived from the query string, never
 * held in parallel React state. That makes a filtered board shareable as a link, makes the
 * back button work, and removes any chance of restored state being clobbered by a render
 * that still holds the defaults.
 *
 * localStorage only remembers the last-used query string per project, so returning to the
 * board with a bare URL restores where you left off.
 */

export type FilterValue<T> = T | 'all';

export interface BoardFilters {
  search: string;
  /** Any of these people (and/or 'unassigned'). Empty means the filter is off. */
  assignee: (number | 'unassigned')[];
  type: FilterValue<string>;
  epic: FilterValue<number>;
  priority: FilterValue<string>;
  label: FilterValue<string>;
  sprint: FilterValue<number>;
  groupBy: 'none' | 'assignee' | 'epic' | 'priority';
  showArchived: boolean;
  /** Show subtasks as cards of their own, in the column their own status puts them in. */
  showSubtasks: boolean;
}

export const DEFAULT_BOARD_FILTERS: BoardFilters = {
  search: '',
  assignee: [],
  type: 'all',
  epic: 'all',
  priority: 'all',
  label: 'all',
  sprint: 'all',
  groupBy: 'none',
  showArchived: false,
  showSubtasks: false,
};

/** Query-string keys this module owns. Anything else in the URL is left untouched. */
export const BOARD_FILTER_PARAM_KEYS = [
  'q',
  'assignee',
  'type',
  'epic',
  'priority',
  'label',
  'sprint',
  'group',
  'archived',
  'subtasks',
] as const;

const GROUP_BY_VALUES: BoardFilters['groupBy'][] = ['none', 'assignee', 'epic', 'priority'];

function readNumber(raw: string | null): FilterValue<number> {
  if (!raw) return 'all';
  const n = parseInt(raw, 10);
  return isNaN(n) ? 'all' : n;
}

/**
 * `assignee=5` (the original single-value form, so old links and remembered filters keep
 * working) or `assignee=5,7,unassigned`.
 */
function readAssignees(raw: string | null): (number | 'unassigned')[] {
  if (!raw) return [];
  const out: (number | 'unassigned')[] = [];
  for (const part of raw.split(',')) {
    const value = part.trim();
    if (value === 'unassigned') {
      if (!out.includes('unassigned')) out.push('unassigned');
      continue;
    }
    const n = parseInt(value, 10);
    if (!isNaN(n) && !out.includes(n)) out.push(n);
  }
  return out;
}

function readString(raw: string | null): FilterValue<string> {
  return raw && raw !== 'all' ? raw : 'all';
}

export function parseBoardFilters(params: URLSearchParams): BoardFilters {
  const group = params.get('group') as BoardFilters['groupBy'] | null;

  return {
    search: params.get('q') ?? '',
    assignee: readAssignees(params.get('assignee')),
    type: readString(params.get('type')),
    epic: readNumber(params.get('epic')),
    priority: readString(params.get('priority')),
    label: readString(params.get('label')),
    sprint: readNumber(params.get('sprint')),
    groupBy: group && GROUP_BY_VALUES.includes(group) ? group : 'none',
    showArchived: params.get('archived') === '1',
    showSubtasks: params.get('subtasks') === '1',
  };
}

/**
 * Write filters onto a copy of `base`, so unrelated params (e.g. ?ticketId=) survive.
 * Values at their default are removed, keeping shared links clean.
 */
export function applyBoardFilters(filters: BoardFilters, base?: URLSearchParams): URLSearchParams {
  const params = new URLSearchParams(base?.toString() ?? '');

  const set = (key: string, value: string | null) => {
    if (value === null) params.delete(key);
    else params.set(key, value);
  };

  set('q', filters.search.trim() ? filters.search : null);
  set('assignee', filters.assignee.length === 0 ? null : filters.assignee.join(','));
  set('type', filters.type === 'all' ? null : filters.type);
  set('epic', filters.epic === 'all' ? null : String(filters.epic));
  set('priority', filters.priority === 'all' ? null : filters.priority);
  set('label', filters.label === 'all' ? null : filters.label);
  set('sprint', filters.sprint === 'all' ? null : String(filters.sprint));
  set('group', filters.groupBy === 'none' ? null : filters.groupBy);
  set('archived', filters.showArchived ? '1' : null);
  set('subtasks', filters.showSubtasks ? '1' : null);

  return params;
}

/**
 * Filters that actually hide issues. groupBy, showArchived and showSubtasks are excluded:
 * grouping is a layout choice, and the two "show" toggles reveal issues rather than hiding them - counting
 * them would make the "Clear filters" badge lie about why the board looks empty.
 */
export type ActiveFilterValue = string | number | (string | number)[];

export function activeFilters(filters: BoardFilters): { key: keyof BoardFilters; value: ActiveFilterValue }[] {
  const active: { key: keyof BoardFilters; value: ActiveFilterValue }[] = [];
  if (filters.search.trim()) active.push({ key: 'search', value: filters.search.trim() });
  if (filters.assignee.length > 0) active.push({ key: 'assignee', value: filters.assignee });
  if (filters.type !== 'all') active.push({ key: 'type', value: filters.type });
  if (filters.epic !== 'all') active.push({ key: 'epic', value: filters.epic });
  if (filters.priority !== 'all') active.push({ key: 'priority', value: filters.priority });
  if (filters.label !== 'all') active.push({ key: 'label', value: filters.label });
  if (filters.sprint !== 'all') active.push({ key: 'sprint', value: filters.sprint });
  return active;
}

export function countActiveFilters(filters: BoardFilters): number {
  return activeFilters(filters).length;
}

/** True if the URL carries any board-filter param at all (so it should win over storage). */
export function hasFilterParams(params: URLSearchParams): boolean {
  return BOARD_FILTER_PARAM_KEYS.some((k) => params.has(k));
}

const BOARD_FILTERS_KEY_PREFIX = 'board_filters_';

export function boardFiltersStorageKey(projectId: number): string {
  return `${BOARD_FILTERS_KEY_PREFIX}${projectId}`;
}

/**
 * Forget every project's remembered board filters. Called when the user moves to another
 * project: the filters are only meant to survive moving around *within* a project (board to
 * backlog and back). Kept across a project switch they came back much later - open project X
 * filtered to someone, spend half an hour in Y, return to X - as a board that looked
 * unexpectedly narrow.
 */
export function clearRememberedBoardFilters(): void {
  try {
    const stale: string[] = [];
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const key = window.localStorage.key(i);
      if (key && key.startsWith(BOARD_FILTERS_KEY_PREFIX)) stale.push(key);
    }
    stale.forEach((key) => window.localStorage.removeItem(key));
  } catch {
    // storage blocked: nothing was remembered either
  }
}
