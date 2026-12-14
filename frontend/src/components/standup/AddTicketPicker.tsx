'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Plus } from 'lucide-react';
import { Select, SelectOption } from '@/components/ui';
import { TypeTile } from '@/components/import/issueMeta';
import { PersonTicketOption, PickerSection, standupAPI } from '@/lib/api/standup';
import { C } from './tokens';

type Target = PickerSection;

const COPY: Record<Target, { label: string; ready: (name: string) => string; empty: (name: string) => string }> = {
  today: {
    label: 'Add Ticket',
    ready: (name) => `Add one of ${name}'s tickets to today`,
    empty: (name) => `No other tickets assigned to ${name}`,
  },
  blockers: {
    label: 'Add Ticket',
    ready: (name) => `Add one of ${name}'s tickets that's holding them up`,
    empty: (name) => `No other tickets assigned to ${name}`,
  },
  yesterday: {
    label: 'Add Ticket',
    ready: (name) => `Add a ticket ${name} worked on`,
    empty: (name) => `No other tickets assigned to ${name}`,
  },
};

/** Sentinel option value for "create a brand-new ticket" — tickets always have positive ids. */
const CREATE_VALUE = -1;

interface Props {
  target: Target;
  email: string;
  name: string;
  /** Tickets already in the column, left out of the list. */
  excludeIds: Set<number>;
  disabled?: boolean;
  onPick: (option: PersonTicketOption) => void;
  /** Open the create-ticket flow for this column. When given, a "Create ticket" row tops the list. */
  onCreate?: () => void;
}

/** Searchable list of every ticket assigned to the person, across all projects. */
export function AddTicketPicker({ target, email, name, excludeIds, disabled, onPick, onCreate }: Props) {
  const [tickets, setTickets] = useState<PersonTicketOption[] | null>(null);
  const [failed, setFailed] = useState(false);
  const copy = COPY[target];
  const canCreate = !!onCreate && !disabled;

  useEffect(() => {
    const controller = new AbortController();
    setTickets(null);
    setFailed(false);
    standupAPI
      .searchPersonTickets(email, '', target, controller.signal)
      .then(setTickets)
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [email, target]);

  const ticketOptions: SelectOption<number>[] = useMemo(
    () =>
      (tickets ?? [])
        .filter((ticket) => !excludeIds.has(ticket.id))
        .map((ticket) => ({
          value: ticket.id,
          label: `${ticket.key} · ${ticket.title}`,
          hint: ticket.status_name ?? undefined,
          render: <TypeTile type={ticket.type} size={14} />,
        })),
    [tickets, excludeIds],
  );

  // The create row sits at the top, always reachable even before the person's
  // tickets have loaded or when they have none to add.
  const options: SelectOption<number>[] = useMemo(
    () =>
      canCreate
        ? [
            // A hint line keeps this row the same height as the two-line ticket rows below it.
            { value: CREATE_VALUE, label: 'Create ticket', hint: 'Start a new ticket', render: <Plus size={14} aria-hidden /> },
            ...ticketOptions,
          ]
        : ticketOptions,
    [canCreate, ticketOptions],
  );

  // With create available there is always something to pick, so only a read-only
  // (past) board truly disables the control.
  const unavailable = disabled || options.length === 0;
  const reason = disabled
    ? 'Past standups are read-only'
    : failed
      ? "Couldn't load tickets"
      : tickets === null
        ? 'Loading tickets…'
        : ticketOptions.length === 0
          ? copy.empty(name)
          : copy.ready(name);

  return (
    <div title={reason}>
      <Select<number>
        value={null}
        onChange={(value) => {
          if (value === CREATE_VALUE) {
            onCreate?.();
            return;
          }
          const picked = tickets?.find((ticket) => ticket.id === value);
          if (picked) onPick(picked);
        }}
        options={options}
        placeholder={copy.label}
        ariaLabel={`Add a ticket to ${name}'s ${target === 'blockers' ? 'blockers' : target}`}
        variant="ghost"
        size="sm"
        searchable
        resetAfterSelect
        disabled={unavailable}
        minMenuWidth={360}
        renderTrigger={() => (
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: unavailable ? C.textDisabled : C.textSubtle, fontWeight: 500, fontSize: 13 }}>
            <Plus size={14} aria-hidden /> {copy.label}
          </span>
        )}
      />
    </div>
  );
}
