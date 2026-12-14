import { API_BASE_URL, apiDelete, apiGet, apiPatch, apiPost, apiPut } from './client';

/* ---------- types (mirror backend/app/schemas/lifecycle.py) ---------- */

export type StageState = 'not_started' | 'in_progress' | 'done' | 'blocked' | 'skipped';

export interface Person {
  email: string;
  name: string;
}

export interface LifecycleStage {
  key: string;
  /** The short name the team says out loud; `name` is the plain one. */
  codename: string | null;
  name: string;
  team: string | null;
  description: string | null;
  position: number;
  /** A checkpoint the team watches for: flagged on the route. */
  is_milestone: boolean;
  state: StageState;
  /** Not started / in progress / done set by hand: held until a module next moves. */
  is_pinned?: boolean;
  /** Everyone carrying this stage, in the order they were picked. */
  assignees: Person[];
  target_date: string | null;
  note: string | null;
  started_at: string | null;
  completed_at: string | null;
  /** Whole days spent in this stage, including a run still going. */
  days: number;
  is_overdue: boolean;
  /** Streams running side by side in this stage; each keeps its own record. */
  tracks: string[];
  /** So a card can show there is something to read without loading it. */
  remark_count: number;
  attachment_count: number;
  /** Where the stage's modules stand. The stage's own state is read off these. */
  modules_total: number;
  modules_in_progress: number;
  modules_done: number;
  modules_blocked: number;
}

export interface StageRemark {
  id: number;
  stage_key: string;
  /** Which stream of the stage this belongs to, or null when it has none. */
  track: string | null;
  body: string;
  author_email: string;
  author_name: string | null;
  created_at: string;
}

export interface StageAttachment {
  id: number;
  stage_key: string;
  track: string | null;
  /** "file" is stored by us and downloaded back; "link" points somewhere else. */
  kind: 'file' | 'link';
  label: string;
  url: string | null;
  content_type: string | null;
  size_bytes: number | null;
  added_by: string;
  added_by_name: string | null;
  created_at: string;
}

/** Everything hanging off one stage, loaded when its panel is opened. */
export interface StageDetail {
  stage_key: string;
  remarks: StageRemark[];
  attachments: StageAttachment[];
}

export type TeamStatus = 'not_started' | 'in_progress' | 'done' | 'blocked';

/** The teams a stage can belong to. Anything else is refused by the server. */
export const TEAMS = ['Product', 'Design', 'Development', 'QA'] as const;
export type Team = (typeof TEAMS)[number];

/** A ticket linked to a module in a stage. Shown for reference; it does not change the module's status. */
export interface StageModuleTicket {
  id: number;
  key: string;
  title: string;
  status: string;
  category: 'todo' | 'in_progress' | 'in_review' | 'blocked' | 'done';
  done: boolean;
}

export interface StageModule {
  /** "g<id>" for a global module, "l<id>" for one made in this stage: how it is addressed. */
  ref: string;
  id: number;
  stage_key: string;
  name: string;
  /** Set for a global module; null when it lives only in this stage. */
  global_module_id: number | null;
  is_local: boolean;
  /** The stage's team, and where it has got to on this module. */
  team: string | null;
  status: TeamStatus;
  /** Every module has its own due date in every stage. */
  deadline: string | null;
  is_overdue: boolean;
  /** ISO time the module was added; null on old rows. */
  created_at: string | null;
  /** The tickets linked to this module in this stage, in the order they were added. */
  tickets: StageModuleTicket[];
}

export interface StageModules {
  stage_key: string;
  team: string | null;
  /** False when the caller is not assigned to this stage's team. */
  can_edit: boolean;
  modules: StageModule[];
  /** Global modules this stage took out, which can be put back. */
  removed: { global_module_id: number; name: string }[];
}

export interface LifecycleModule {
  id: number;
  name: string;
  assignees: Person[];
  done: boolean;
  done_at: string | null;
  position: number;
  /** Each team that has pulled this module into its stage, and where it has got to. */
  teams: { team: string; status: TeamStatus }[];
  /** How many stages carry this module (every stage does unless it took it out). */
  stage_count: number;
}

export interface LifecycleEvent {
  action: string;
  stage_key: string | null;
  stage_name: string | null;
  field: string | null;
  old_value: string | null;
  new_value: string | null;
  note: string | null;
  actor: string;
  actor_name: string | null;
  at: string;
}

export interface LifecycleSummary {
  total_days: number;
  stages_done: number;
  stages_total: number;
  modules_done: number;
  modules_total: number;
  started_on: string | null;
  delivered_on: string | null;
}

export interface Lifecycle {
  project_id: number;
  project_name: string;
  project_key: string;
  stages: LifecycleStage[];
  current_stage: string | null;
  modules: LifecycleModule[];
  summary: LifecycleSummary;
  can_edit: boolean;
}

export interface StageDraft {
  key?: string;
  codename?: string | null;
  name: string;
  is_milestone?: boolean;
  team?: string | null;
  description?: string | null;
}

/** Fields left out are unchanged; `clear` empties a field. */
export interface StagePatch {
  /**
   * Any state can be set by hand. 'blocked' and 'skipped' hold until released; the
   * others hold until the stage's modules next move, then the modules decide.
   */
  state?: StageState;
  /** Hand a blocked or skipped stage back to its modules. */
  release?: boolean;
  /** The whole list, not a delta: send what the stage should end up with. */
  assignees?: string[];
  target_date?: string | null;
  note?: string | null;
  /** Recorded by hand when a project was running before it was tracked here. */
  started_at?: string | null;
  completed_at?: string | null;
  clear?: ('assignees' | 'target_date' | 'note' | 'started_at' | 'completed_at')[];
}

export interface ModulePatch {
  name?: string;
  /** The whole list, not a delta: send what the module should end up with. */
  assignees?: string[];
  done?: boolean;
  clear?: 'assignees'[];
}

const REQUEST_TIMEOUT_MS = 15000;

/** Aborts on the caller's signal or after the timeout, whichever comes first. */
function withTimeout(signal?: AbortSignal): AbortSignal {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new DOMException('Request timed out', 'TimeoutError')), REQUEST_TIMEOUT_MS);
  signal?.addEventListener('abort', () => controller.abort(signal.reason), { once: true });
  controller.signal.addEventListener('abort', () => clearTimeout(timer), { once: true });
  return controller.signal;
}

/** Recovers the status from the client helpers' plain Errors, so screens can pick the right copy. */
export function errorStatus(error: unknown): number | 'offline' | 'timeout' | null {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return 'offline';
  if (error instanceof DOMException && (error.name === 'TimeoutError' || error.name === 'AbortError')) return 'timeout';
  const kind = (error as { kind?: string } | null)?.kind;
  if (kind === 'timeout' || kind === 'aborted') return 'timeout';
  if (kind === 'network') return 'offline';
  const status = (error as { status?: unknown } | null)?.status;
  if (typeof status === 'number') return status;
  // Errors thrown by direct fetch calls still carry the status only in their message.
  const match = error instanceof Error ? /status (\d{3})/.exec(error.message) : null;
  return match ? Number(match[1]) : null;
}

/* ---------- calls ---------- */

/**
 * These deletes answer with the stage's remaining remarks and attachments, which
 * the shared `apiDelete` throws away, so they go through fetch directly. Errors
 * keep the same "... status NNN" shape, so `errorStatus` still reads them.
 */
async function deleteForDetail(path: string): Promise<StageDetail> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    method: 'DELETE',
    credentials: 'include',
    cache: 'no-store',
    signal: withTimeout(),
  });
  if (!response.ok) throw new Error(`Delete failed with status ${response.status}`);
  return response.json();
}

const base = (projectId: number) => `/projects/${projectId}/lifecycle`;
const stageBase = (projectId: number, stageKey: string) => `${base(projectId)}/stages/${encodeURIComponent(stageKey)}`;

export const lifecycleAPI = {
  get: (projectId: number, signal?: AbortSignal) =>
    apiGet<Lifecycle>(base(projectId), { silent: true, signal: withTimeout(signal) }),

  updateStage: (projectId: number, stageKey: string, patch: StagePatch) =>
    apiPatch<StagePatch, Lifecycle>(`${base(projectId)}/stages/${encodeURIComponent(stageKey)}`, patch, { silent: true, signal: withTimeout() }),

  replaceFlow: (projectId: number, stages: StageDraft[]) =>
    apiPut<{ stages: StageDraft[] }, Lifecycle>(`${base(projectId)}/flow`, { stages }, { silent: true, signal: withTimeout() }),

  addModule: (projectId: number, module: { name: string; assignees?: string[] }) =>
    apiPost<typeof module, Lifecycle>(`${base(projectId)}/modules`, module, { silent: true, signal: withTimeout() }),

  updateModule: (projectId: number, moduleId: number, patch: ModulePatch) =>
    apiPatch<ModulePatch, Lifecycle>(`${base(projectId)}/modules/${moduleId}`, patch, { silent: true, signal: withTimeout() }),

  removeModule: (projectId: number, moduleId: number) =>
    apiDelete(`${base(projectId)}/modules/${moduleId}`, { silent: true, signal: withTimeout() }),

  reorderModules: (projectId: number, moduleIds: number[]) =>
    apiPut<{ module_ids: number[] }, Lifecycle>(`${base(projectId)}/modules/order`, { module_ids: moduleIds }, { silent: true, signal: withTimeout() }),

  /* ---- modules inside a stage ---- */

  stageModules: (projectId: number, stageKey: string, signal?: AbortSignal) =>
    apiGet<StageModules>(`${stageBase(projectId, stageKey)}/modules`, { silent: true, signal: withTimeout(signal) }),

  addStageModule: (projectId: number, stageKey: string, body: { global_module_id?: number; name?: string }) =>
    apiPost<typeof body, StageModules>(`${stageBase(projectId, stageKey)}/modules`, body, { silent: true, signal: withTimeout() }),

  updateStageModule: (
    projectId: number, stageKey: string, ref: string,
    patch: { name?: string; status?: TeamStatus; deadline?: string | null; clear?: 'deadline'[] },
  ) => apiPatch<typeof patch, StageModules>(`${stageBase(projectId, stageKey)}/modules/${ref}`, patch, { silent: true, signal: withTimeout() }),

  removeStageModule: async (projectId: number, stageKey: string, ref: string): Promise<StageModules> => {
    const response = await fetch(`${API_BASE_URL}${stageBase(projectId, stageKey)}/modules/${ref}`, {
      method: 'DELETE', credentials: 'include', cache: 'no-store', signal: withTimeout(),
    });
    if (!response.ok) throw new Error(`Delete failed with status ${response.status}`);
    return response.json();
  },

  /** Tickets on this project, for choosing which to link to a module. */
  searchTicketsToLink: (projectId: number, q: string, signal?: AbortSignal) =>
    apiGet<StageModuleTicket[]>(`${base(projectId)}/tickets?q=${encodeURIComponent(q)}`, { silent: true, signal: withTimeout(signal) }),

  linkTicket: (projectId: number, stageKey: string, ref: string, ticketId: number) =>
    apiPost<{ ticket_id: number }, StageModules>(
      `${stageBase(projectId, stageKey)}/modules/${ref}/tickets`, { ticket_id: ticketId }, { silent: true, signal: withTimeout() },
    ),

  unlinkTicket: async (projectId: number, stageKey: string, ref: string, ticketId: number): Promise<StageModules> => {
    const response = await fetch(`${API_BASE_URL}${stageBase(projectId, stageKey)}/modules/${ref}/tickets/${ticketId}`, {
      method: 'DELETE', credentials: 'include', cache: 'no-store', signal: withTimeout(),
    });
    if (!response.ok) throw new Error(`Delete failed with status ${response.status}`);
    return response.json();
  },

  /* ---- what a stage carries ---- */

  stageDetail: (projectId: number, stageKey: string, signal?: AbortSignal) =>
    apiGet<StageDetail>(`${stageBase(projectId, stageKey)}/details`, { silent: true, signal: withTimeout(signal) }),

  addRemark: (projectId: number, stageKey: string, body: string, track?: string | null) =>
    apiPost<{ body: string; track?: string | null }, StageDetail>(
      `${stageBase(projectId, stageKey)}/remarks`, { body, track }, { silent: true, signal: withTimeout() },
    ),

  removeRemark: (projectId: number, stageKey: string, remarkId: number) =>
    deleteForDetail(`${stageBase(projectId, stageKey)}/remarks/${remarkId}`),

  addLink: (projectId: number, stageKey: string, url: string, label?: string, track?: string | null) =>
    apiPost<{ url: string; label?: string; track?: string | null }, StageDetail>(
      `${stageBase(projectId, stageKey)}/links`, { url, label, track }, { silent: true, signal: withTimeout() },
    ),

  removeAttachment: (projectId: number, stageKey: string, attachmentId: number) =>
    deleteForDetail(`${stageBase(projectId, stageKey)}/attachments/${attachmentId}`),

  /** Where the browser fetches an uploaded file from; the session cookie authorises it. */
  downloadUrl: (projectId: number, stageKey: string, attachmentId: number) =>
    `${API_BASE_URL}${stageBase(projectId, stageKey)}/attachments/${attachmentId}/download`,

  /**
   * Multipart, so it goes straight to fetch rather than through the JSON helpers.
   * Errors are rethrown in the same "... status NNN" shape the helpers use, so
   * `errorStatus` keeps working for the copy the screen shows.
   */
  uploadFile: async (projectId: number, stageKey: string, file: File, track?: string | null): Promise<StageDetail> => {
    const body = new FormData();
    body.append('file', file);
    if (track) body.append('track', track);
    const response = await fetch(`${API_BASE_URL}${stageBase(projectId, stageKey)}/files`, {
      method: 'POST',
      body,
      credentials: 'include',
      cache: 'no-store',
      signal: withTimeout(),
    });
    if (!response.ok) throw new Error(`Upload failed with status ${response.status}`);
    return response.json();
  },

  /** Projects whose lifecycle has started and is not finished, for marking a list. */
  activeProjects: (signal?: AbortSignal) =>
    apiGet<{ project_ids: number[] }>('/projects/lifecycle/active', { silent: true, signal: withTimeout(signal) }),

  activity: (projectId: number, signal?: AbortSignal) =>
    apiGet<LifecycleEvent[]>(`${base(projectId)}/activity?limit=100`, { silent: true, signal: withTimeout(signal) }),
};
