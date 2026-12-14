'use client';

import React, { useMemo, useRef, useState } from 'react';
import { format, parseISO } from 'date-fns';
import { AlertOctagon, CalendarCheck, CheckCircle2, ChevronLeft, ChevronRight, History, Inbox, UserX } from 'lucide-react';
import { Avatar } from '@/design-system/components';
import {
  BLOCKER_NOTE_MAX,
  TASK_TEXT_MAX,
  type BlockerNote,
  type PersonTicketOption,
  type PickerSection,
  type StandupBoard,
  type StandupPerson,
  type StandupTask,
  type StandupTicketRow as Row,
  type TaskSection,
  type TaskStatus,
} from '@/lib/api/standup';
import { AddTicketPicker } from './AddTicketPicker';
import { BlockerNotes } from './BlockerNotes';
import { QuickAddInput } from './QuickAddInput';
import { ColumnEmpty, type DropZone, ProjectGroupHeading, StandupColumn } from './StandupColumn';
import { StandupTaskRow } from './StandupTaskRow';
import { type DragHandlers, type LinkState, RowVariant, StandupTicketRow } from './StandupTicketRow';
import { C, HEALTH_STYLE, LINK_COLORS, RADIUS, SHADOW, space } from './tokens';

const TODAY_VISIBLE = 12;

export interface PersonPanelHandlers {
  onOpen: (row: Row) => void;
  onTogglePin: (person: StandupPerson, row: Row) => void;
  onRemoveToday: (person: StandupPerson, row: Row) => void;
  onAddToday: (person: StandupPerson, ticket: PersonTicketOption) => void;
  onAddYesterday: (person: StandupPerson, ticket: PersonTicketOption) => void;
  onRemoveYesterday: (person: StandupPerson, row: Row) => void;
  onAddBlockerTicket: (person: StandupPerson, ticket: PersonTicketOption) => void;
  onRemoveBlockerTicket: (person: StandupPerson, row: Row) => void;
  /** A ticket dragged from Yesterday or Today onto Blockers. Adds it as a blocker; it stays where it was. */
  onDropToBlockers: (person: StandupPerson, row: Row) => void;
  /** An adhoc task dragged onto Blockers: it becomes a blocker note and leaves its column. */
  onTaskToBlocker: (person: StandupPerson, task: StandupTask) => void;
  /** A blocker note dragged onto Yesterday/Today: it becomes an adhoc task there and leaves Blockers. */
  onBlockerToColumn: (person: StandupPerson, note: BlockerNote, to: 'yesterday' | 'today') => void;
  /** Open the create-ticket flow and link the new ticket into the given column. */
  onCreateTicket: (person: StandupPerson, target: PickerSection) => void;
  onCarryTicket: (person: StandupPerson, row: Row) => void;
  onAddTask: (person: StandupPerson, section: TaskSection, text: string) => Promise<boolean>;
  onTaskStatus: (person: StandupPerson, task: StandupTask, status: TaskStatus) => void;
  onCarryTask: (person: StandupPerson, task: StandupTask) => void;
  onEditTask: (person: StandupPerson, task: StandupTask, text: string) => void;
  onRemoveTask: (person: StandupPerson, task: StandupTask) => void;
  onAddBlocker: (person: StandupPerson, text: string) => Promise<boolean>;
  onRemoveBlocker: (person: StandupPerson, note: BlockerNote) => void;
  onMove: (person: StandupPerson, card: MovingCard, to: 'yesterday' | 'today') => void;
}

/** A card being dragged between columns. */
export type MovingCard =
  | { kind: 'ticket'; row: Row; from: 'yesterday' | 'today' }
  | { kind: 'task'; task: StandupTask; from: 'yesterday' | 'today' }
  | { kind: 'note'; note: BlockerNote; from: 'blockers' };

interface Props extends PersonPanelHandlers {
  board: StandupBoard;
  person: StandupPerson;
  position: number;
  total: number;
  present: boolean;
  onPrev: () => void;
  onNext: () => void;
  /** Display name for an email, falling back to its local part. */
  nameFor: (email: string) => string;
  /** Phone layout: compact header, one column at a time behind tabs, swipe to change person. */
  compact?: boolean;
}

function InsightChip({ severity, children }: { severity: 'info' | 'warning' | 'danger'; children: React.ReactNode }) {
  const tone = {
    info: { bg: C.surfaceSunken, fg: C.textSubtle },
    warning: { bg: C.warningSoft, fg: C.warning },
    danger: { bg: C.dangerSoft, fg: C.danger },
  }[severity];
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', height: 24, padding: '0 8px', borderRadius: RADIUS.pill, background: tone.bg, color: tone.fg, fontSize: 12, fontWeight: 600 }}>
      {children}
    </span>
  );
}

/** Rows split by project, keeping each project where its most important row already sits. */
function groupByProject(rows: Row[]): { projectId: number; rows: Row[] }[] {
  const groups = new Map<number, Row[]>();
  rows.forEach((row) => {
    const group = groups.get(row.project_id);
    if (group) group.push(row);
    else groups.set(row.project_id, [row]);
  });
  return Array.from(groups, ([projectId, grouped]) => ({ projectId, rows: grouped }));
}

function TaskGroupHeading({ count }: { count: number }) {
  return <ProjectGroupHeading name="Adhoc Tasks" count={count} />;
}

export function PersonPanel(props: Props) {
  const { board, person, position, total, present, onPrev, onNext, onOpen, nameFor, compact = false } = props;
  const [showAllToday, setShowAllToday] = useState(false);
  const [tab, setTab] = useState<'yesterday' | 'today' | 'blockers'>('yesterday');
  const swipeStart = useRef<{ x: number; y: number } | null>(null);
  // Past standups are fixed, and a board belongs to its person (admins excepted).
  const readOnly = !board.is_today || !person.can_edit;
  const since = board.yesterday_window.since_label.toLowerCase();
  const first = person.name.split(' ')[0];
  const carryDay = format(parseISO(board.carry_forward_date), 'EEE');

  const plannedIds = useMemo(() => new Set(person.today.items.map((row) => row.id)), [person.today.items]);
  // A removed ticket isn't excluded, so it can be added back from the picker.
  const todayPickerExclude = plannedIds;
  const yesterdayRows = person.yesterday.items;
  const yesterdayPickerExclude = useMemo(() => new Set(yesterdayRows.map((row) => row.id)), [yesterdayRows]);
  const blockerPickerExclude = useMemo(() => new Set(person.blockers.map((row) => row.id)), [person.blockers]);

  // Work that is in both Yesterday and Today: tickets by id, adhoc tasks by the copy they came from.
  const [hoveredLink, setHoveredLink] = useState<string | null>(null);
  const continuedTicketIds = useMemo(() => {
    const planned = new Set(person.today.items.map((row) => row.id));
    return new Set(person.yesterday.items.filter((row) => planned.has(row.id)).map((row) => row.id));
  }, [person.yesterday.items, person.today.items]);
  const continuedTaskIds = useMemo(() => {
    const links = new Map<string, string>();
    const yesterdayIds = new Set(person.yesterday.tasks.map((task) => task.id));
    person.today.tasks.forEach((task) => {
      if (task.carried_from && yesterdayIds.has(task.carried_from)) {
        links.set(task.id, task.carried_from);
        links.set(task.carried_from, task.id);
      }
    });
    return links;
  }, [person.yesterday.tasks, person.today.tasks]);

  // One colour per pair, in the order the pairs appear in Yesterday.
  const linkColors = useMemo(() => {
    const keys: string[] = [];
    person.yesterday.items.forEach((row) => continuedTicketIds.has(row.id) && keys.push(`ticket-${row.id}`));
    person.yesterday.tasks.forEach((task) => continuedTaskIds.has(task.id) && keys.push(`task-${task.id}`));
    return new Map(keys.map((key, index) => [key, LINK_COLORS[index % LINK_COLORS.length]]));
  }, [person.yesterday.items, person.yesterday.tasks, continuedTicketIds, continuedTaskIds]);

  const linkFor = (key: string | null, side: 'yesterday' | 'today'): LinkState | undefined => {
    const color = key === null ? undefined : linkColors.get(key);
    if (key === null || !color) return undefined;
    return { side, color, highlighted: hoveredLink === key, onHover: (on) => setHoveredLink(on ? key : null) };
  };

  // ---- drag and drop: Yesterday <-> Today, and tickets onto Blockers ----
  const [dragging, setDragging] = useState<MovingCard | null>(null);
  const [dropTarget, setDropTarget] = useState<'yesterday' | 'today' | 'blockers' | null>(null);

  const cardKey = (card: MovingCard) =>
    card.kind === 'ticket' ? `ticket-${card.row.id}` : card.kind === 'task' ? `task-${card.task.id}` : `note-${card.note.id}`;

  /** Columns a card can be dropped on. */
  type DropColumn = 'yesterday' | 'today' | 'blockers';

  /** Already in the target column, so the drop would do nothing. */
  const alreadyThere = (card: MovingCard, to: DropColumn) => {
    if (card.kind === 'ticket') {
      return to === 'blockers'
        ? person.blockers.some((row) => row.id === card.row.id)
        : (to === 'today' ? person.today.items : person.yesterday.items).some((row) => row.id === card.row.id);
    }
    if (card.kind === 'task') {
      // Dropping a task on Blockers turns it into a new note — never a duplicate.
      return to === 'blockers' ? false : continuedTaskIds.has(card.task.id);
    }
    // A note dropped on Yesterday/Today becomes a new task — never a duplicate.
    return false;
  };

  const dragFor = (card: MovingCard): DragHandlers | undefined =>
    readOnly
      ? undefined
      : {
          active: dragging !== null && cardKey(dragging) === cardKey(card),
          onStart: () => setDragging(card),
          onEnd: () => {
            setDragging(null);
            setDropTarget(null);
          },
        };

  const dropZone = (column: DropColumn): DropZone | undefined => {
    if (!dragging || dragging.from === column) return undefined;
    const duplicate = alreadyThere(dragging, column);
    const invalid = duplicate;
    const name = column === 'today' ? 'Today' : column === 'blockers' ? 'Blockers' : board.yesterday_window.since_label;
    return {
      state: dropTarget === column ? (invalid ? 'invalid' : 'valid') : 'idle',
      message: duplicate ? `Already in ${name}` : undefined,
      onDragOver: (event) => {
        if (!invalid) {
          event.preventDefault(); // allows the drop
          // Must match the source's effectAllowed ('move'); a 'copy' effect here
          // makes the browser reject the drop so onDrop never fires.
          event.dataTransfer.dropEffect = 'move';
        } else {
          event.dataTransfer.dropEffect = 'none';
        }
        if (dropTarget !== column) setDropTarget(column);
      },
      onDragLeave: (event) => {
        // Only when leaving the column itself, not moving between its children.
        if (!(event.currentTarget as HTMLElement).contains(event.relatedTarget as Node | null)) setDropTarget(null);
      },
      onDrop: (event) => {
        event.preventDefault();
        const card = dragging;
        setDragging(null);
        setDropTarget(null);
        if (!card || invalid) return;
        if (column === 'blockers') {
          if (card.kind === 'ticket') props.onDropToBlockers(person, card.row);
          else if (card.kind === 'task') props.onTaskToBlocker(person, card.task);
        } else if (card.kind === 'note') {
          props.onBlockerToColumn(person, card.note, column);
        } else {
          props.onMove(person, card, column);
        }
      },
    };
  };

  const ticketLink = (row: Row, variant: RowVariant): LinkState | undefined =>
    (variant === 'yesterday' || variant === 'today') && continuedTicketIds.has(row.id)
      ? linkFor(`ticket-${row.id}`, variant)
      : undefined;

  const taskLink = (task: StandupTask): LinkState | undefined => {
    const pair = continuedTaskIds.get(task.id);
    if (!pair) return undefined;
    // Both halves share one key: the yesterday task's id.
    return linkFor(`task-${task.section === 'yesterday' ? task.id : pair}`, task.section);
  };

  const actions = {
    readOnly,
    carryForwardLabel: carryDay,
    onTogglePin: (row: Row) => props.onTogglePin(person, row),
    onRemoveToday: (row: Row) => props.onRemoveToday(person, row),
    onRemoveYesterday: (row: Row) => props.onRemoveYesterday(person, row),
    onRemoveBlocker: (row: Row) => props.onRemoveBlockerTicket(person, row),
    onCarryForward: (row: Row) => props.onCarryTicket(person, row),
  };

  const renderGrouped = (rows: Row[], variant: RowVariant) =>
    groupByProject(rows).map(({ projectId, rows: grouped }) => {
      const project = board.projects[String(projectId)];
      return (
        <div key={`${variant}-${projectId}`} role="group" aria-label={project?.name ?? 'Project'}>
          <ProjectGroupHeading name={project?.name ?? 'Unknown project'} projectKey={project?.key} color={project?.color} count={grouped.length} />
          <div className="su-rows">
          {grouped.map((row) => (
            <StandupTicketRow
              key={`${variant}-${row.id}`}
              row={row}
              variant={variant}
              onOpen={onOpen}
              actions={actions}
              plannedIds={plannedIds}
              link={ticketLink(row, variant)}
              todayDate={board.today}
              drag={variant === 'yesterday' || variant === 'today' ? dragFor({ kind: 'ticket', row, from: variant }) : undefined}
            />
          ))}
          </div>
        </div>
      );
    });

  const renderTasks = (tasks: StandupTask[], carryLabel: string) =>
    tasks.length > 0 && (
      <div role="group" aria-label="Adhoc tasks">
        <TaskGroupHeading count={tasks.length} />
        <div className="su-rows">
        {tasks.map((task) => (
          <StandupTaskRow
            key={task.id}
            task={task}
            readOnly={readOnly}
            carryLabel={carryLabel}
            link={taskLink(task)}
            drag={dragFor({ kind: 'task', task, from: task.section })}
            onStatusChange={(t, status) => props.onTaskStatus(person, t, status)}
            onCarryForward={(t) => props.onCarryTask(person, t)}
            onEdit={(t, text) => props.onEditTask(person, t, text)}
            onRemove={(t) => props.onRemoveTask(person, t)}
          />
        ))}
        </div>
      </div>
    );

  const todayRows = showAllToday ? person.today.items : person.today.items.slice(0, TODAY_VISIBLE);
  const yesterdayCount = yesterdayRows.length + person.yesterday.tasks.length;
  const todayCount = person.today.items.length + person.today.tasks.length;
  const blockerCount = person.blockers.length + person.blocker_notes.length;
  const worked = person.counts.worked_on;
  const health = HEALTH_STYLE[person.health];

  const tabs = [
    { id: 'yesterday' as const, label: board.yesterday_window.since_label, count: yesterdayCount },
    { id: 'today' as const, label: board.is_today ? 'Today' : 'Planned', count: todayCount },
    { id: 'blockers' as const, label: 'Blockers', count: blockerCount },
  ];
  const shows = (column: 'yesterday' | 'today' | 'blockers') => !compact || tab === column;

  return (
    <div
      key={person.email}
      className="su-panel"
      style={{ display: 'flex', flexDirection: 'column', gap: compact ? space(1.5) : space(2), minWidth: 0 }}
      // Phones: a sideways swipe moves to the next or previous person.
      onTouchStart={compact ? (event) => { swipeStart.current = { x: event.touches[0].clientX, y: event.touches[0].clientY }; } : undefined}
      onTouchCancel={compact ? () => { swipeStart.current = null; } : undefined}
      onTouchEnd={compact ? (event) => {
        const start = swipeStart.current;
        swipeStart.current = null;
        if (!start) return;
        const dx = event.changedTouches[0].clientX - start.x;
        const dy = event.changedTouches[0].clientY - start.y;
        if (Math.abs(dx) < 70 || Math.abs(dy) > 40) return;
        if (dx < 0 && position < total) onNext();
        if (dx > 0 && position > 1) onPrev();
      } : undefined}
    >
      {compact && (
        <>
          <div style={{ display: 'flex', alignItems: 'center', gap: space(1.5), padding: `0 ${space(0.5)}px` }}>
            <Avatar name={person.name} src={person.photo} colorful size={44} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700, color: C.text, lineHeight: 1.25, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{person.name}</h2>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 2, fontSize: 13, color: C.textMuted }}>
                <span aria-hidden style={{ width: 8, height: 8, borderRadius: '50%', background: health.dot, flexShrink: 0 }} />
                <span>{health.label}</span>
                <span aria-hidden>·</span>
                <span style={{ fontVariantNumeric: 'tabular-nums' }}>{person.counts.completed} done</span>
              </div>
            </div>
          </div>
          {(!person.has_account || (board.is_today && !person.can_edit)) && (
            <div style={{ display: 'flex', gap: space(1), flexWrap: 'wrap' }}>
              {!person.has_account && <InsightChip severity="info">Not on GRID yet</InsightChip>}
              {board.is_today && !person.can_edit && <InsightChip severity="info">View only</InsightChip>}
            </div>
          )}
          <div role="tablist" aria-label="Standup sections" style={{ display: 'flex', padding: 3, gap: 2, background: '#EBECF0', borderRadius: 10 }}>
            {tabs.map((item) => {
              const active = tab === item.id;
              const alert = item.id === 'blockers' && item.count > 0;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  id={`su-tab-${item.id}`}
                  aria-controls="su-tabpanel"
                  aria-selected={active}
                  tabIndex={active ? 0 : -1}
                  onKeyDown={(event) => {
                    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
                    const index = tabs.findIndex((t) => t.id === tab);
                    const next = tabs[(index + (event.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
                    setTab(next.id);
                    document.getElementById(`su-tab-${next.id}`)?.focus();
                  }}
                  onClick={() => setTab(item.id)}
                  style={{ flex: 1, minWidth: 0, minHeight: 40, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6, padding: '0 6px', border: 'none', borderRadius: 8, background: active ? C.surface : 'transparent', boxShadow: active ? '0 1px 2px rgba(9,30,66,0.2)' : 'none', color: active ? C.text : C.textSubtle, fontFamily: 'inherit', fontSize: 13, fontWeight: 600, cursor: 'pointer' }}
                >
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.label}</span>
                  <span style={{ minWidth: 18, height: 18, padding: '0 5px', borderRadius: 9, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: 11, fontWeight: 700, background: alert ? C.dangerSoft : active ? C.surfaceSunken : 'rgba(255,255,255,0.6)', color: alert ? C.danger : C.textSubtle }}>{item.count}</span>
                </button>
              );
            })}
          </div>
        </>
      )}

      {/* Header */}
      {!compact && <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: space(2),
          padding: `${space(2)}px ${space(3)}px`,
          background: C.surface,
          border: `1px solid ${C.border}`,
          borderRadius: RADIUS.lg,
          boxShadow: SHADOW.card,
        }}
      >
        <Avatar name={person.name} src={person.photo} colorful size={present ? 56 : 44} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: space(1), flexWrap: 'wrap' }}>
            <h2 style={{ margin: 0, fontSize: present ? 24 : 18, fontWeight: 600, color: C.text, lineHeight: 1.3 }}>{person.name}</h2>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, color: C.textSubtle }}>
              <span aria-hidden style={{ width: 8, height: 8, borderRadius: '50%', background: health.dot }} />
              {health.label}
            </span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: space(1), flexWrap: 'wrap', marginTop: space(0.5) }}>
            <span style={{ fontSize: 13, color: C.textMuted }}>
              {person.counts.completed} done · {worked} worked on {since} · {person.counts.today} today
            </span>
            {!person.has_account && <InsightChip severity="info">Hasn&apos;t joined GRID yet</InsightChip>}
            {board.is_today && !person.can_edit && (
              <InsightChip severity="info">Only {first} can edit this</InsightChip>
            )}
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: space(0.5), flexShrink: 0 }}>
          <span style={{ fontSize: 13, color: C.textMuted, marginRight: space(1), fontVariantNumeric: 'tabular-nums' }} aria-live="polite">
            {position} of {total}
          </span>
          <button type="button" className="su-icon-btn su-icon-btn--bordered" aria-label="Previous person" title="Previous person (K)" onClick={onPrev} disabled={position <= 1}>
            <ChevronLeft size={18} />
          </button>
          <button type="button" className="su-icon-btn su-icon-btn--bordered" aria-label="Next person" title="Next person (J)" onClick={onNext} disabled={position >= total}>
            <ChevronRight size={18} />
          </button>
        </div>
      </div>}

      {/* Columns */}
      <div className="su-columns" {...(compact ? { id: 'su-tabpanel', role: 'tabpanel', 'aria-labelledby': `su-tab-${tab}` } : {})}>
        {shows('yesterday') && <StandupColumn
          bare={compact}
          id={`yesterday-${person.email}`}
          drop={dropZone('yesterday')}
          title={board.yesterday_window.since_label}
          icon={<History size={16} />}
          count={yesterdayCount}
          footer={
            !readOnly && (
              <div className="su-add-bar">
                <AddTicketPicker
                  target="yesterday"
                  email={person.email}
                  name={first}
                  excludeIds={yesterdayPickerExclude}
                  onPick={(ticket) => props.onAddYesterday(person, ticket)}
                  onCreate={() => props.onCreateTicket(person, 'yesterday')}
                />
                <QuickAddInput
                  triggerLabel="Add Adhoc Task"
                  label={`Adhoc task ${first} worked on ${since}`}
                  placeholder="Describe the adhoc task"
                  maxLength={TASK_TEXT_MAX}
                  emptyError="Describe the task first."
                  failureError="Couldn't save the task. Try again."
                  onAdd={(text) => props.onAddTask(person, 'yesterday', text)}
                />
              </div>
            )
          }
        >
          {yesterdayCount === 0 ? (
            <ColumnEmpty
              icon={<UserX size={20} />}
              title="Nothing added yet"
              hint={readOnly ? undefined : `Add the tickets or adhoc tasks ${first} worked on.`}
            />
          ) : (
            <>
              {renderGrouped(yesterdayRows, 'yesterday')}
              {renderTasks(person.yesterday.tasks, 'today')}
            </>
          )}
        </StandupColumn>}

        {shows('today') && <StandupColumn
          bare={compact}
          id={`today-${person.email}`}
          drop={dropZone('today')}
          title={board.is_today ? 'Today' : 'Planned'}
          icon={<CalendarCheck size={16} />}
          count={todayCount}
          footer={
            <div style={{ display: 'flex', flexDirection: 'column', gap: space(1) }}>
              {person.today.items.length > TODAY_VISIBLE && (
                <button type="button" className="su-link-btn" onClick={() => setShowAllToday((value) => !value)}>
                  {showAllToday ? 'Show fewer' : `Show ${person.today.items.length - TODAY_VISIBLE} more`}
                </button>
              )}
              {!readOnly && (
                <div className="su-add-bar">
                  <AddTicketPicker
                    target="today"
                    email={person.email}
                    name={first}
                    excludeIds={todayPickerExclude}
                    onPick={(ticket) => props.onAddToday(person, ticket)}
                    onCreate={() => props.onCreateTicket(person, 'today')}
                  />
                  <QuickAddInput
                    triggerLabel="Add Adhoc Task"
                    label={`Adhoc task for ${first}'s today`}
                    placeholder="Describe the adhoc task"
                    maxLength={TASK_TEXT_MAX}
                    emptyError="Describe the task first."
                    failureError="Couldn't save the task. Try again."
                    onAdd={(text) => props.onAddTask(person, 'today', text)}
                  />
                </div>
              )}
            </div>
          }
        >
          {todayCount === 0 ? (
            <ColumnEmpty
              icon={<Inbox size={20} />}
              title="Nothing planned"
              hint={readOnly ? undefined : 'Add a ticket or a task below.'}
            />
          ) : (
            <>
              {renderGrouped(todayRows, 'today')}
              {renderTasks(person.today.tasks, carryDay)}
            </>
          )}
        </StandupColumn>}

        {shows('blockers') && <StandupColumn
          bare={compact}
          id={`blockers-${person.email}`}
          drop={dropZone('blockers')}
          title="Blockers"
          icon={<AlertOctagon size={16} />}
          count={blockerCount}
          attention={blockerCount > 0}
          footer={
            !readOnly && (
              <div className="su-add-bar">
                <AddTicketPicker
                  target="blockers"
                  email={person.email}
                  name={first}
                  excludeIds={blockerPickerExclude}
                  onPick={(ticket) => props.onAddBlockerTicket(person, ticket)}
                  onCreate={() => props.onCreateTicket(person, 'blockers')}
                />
                <QuickAddInput
                  triggerLabel="Add Blocker"
                  label={`Blocker for ${first}`}
                  placeholder={`What's blocking ${first}?`}
                  maxLength={BLOCKER_NOTE_MAX}
                  emptyError="Describe the blocker first."
                  failureError="Couldn't save the blocker. Try again."
                  onAdd={(text) => props.onAddBlocker(person, text)}
                />
              </div>
            )
          }
        >
          {blockerCount === 0 ? (
            <ColumnEmpty icon={<CheckCircle2 size={20} color="#22A06B" />} title="No blockers" />
          ) : (
            <>
              {renderGrouped(person.blockers, 'blocker')}
              {person.blocker_notes.length > 0 && (
                <div role="group" aria-label="Blocker notes">
                  {person.blockers.length > 0 && <ProjectGroupHeading name="Notes" count={person.blocker_notes.length} />}
                  <BlockerNotes
                    notes={person.blocker_notes}
                    nameFor={nameFor}
                    readOnly={readOnly}
                    onRemove={(note) => props.onRemoveBlocker(person, note)}
                    dragFor={(note) => dragFor({ kind: 'note', note, from: 'blockers' })}
                  />
                </div>
              )}
            </>
          )}
        </StandupColumn>}
      </div>
    </div>
  );
}
