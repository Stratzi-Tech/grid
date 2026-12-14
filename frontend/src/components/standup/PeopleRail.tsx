'use client';

import React, { useEffect, useRef } from 'react';
import { Avatar } from '@/design-system/components';
import type { StandupPerson } from '@/lib/api/standup';
import { C, HEALTH_STYLE, RADIUS, SHADOW, space } from './tokens';

interface Props {
  people: StandupPerson[];
  selectedEmail: string | null;
  onSelect: (email: string) => void;
  /** Phone layout: a horizontal strip of avatars instead of the vertical list. */
  compact?: boolean;
}

function railSubline(person: StandupPerson): string {
  const { completed, worked_on, today } = person.counts;
  const parts: string[] = [];
  if (completed) parts.push(`${completed} done`);
  if (worked_on) parts.push(`${worked_on} worked on`);
  parts.push(`${today} today`);
  return parts.join(' · ');
}

/** The list of people, in roster order. Arrow keys move between them. */
export function PeopleRail({ people, selectedEmail, onSelect, compact = false }: Props) {
  // Phones: keep the selected person in the middle of the strip.
  const stripRef = useRef<HTMLElement>(null);
  const firstCenter = useRef(true);
  useEffect(() => {
    const strip = stripRef.current;
    const button = strip?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!strip || !button) return;
    strip.scrollTo({
      left: button.offsetLeft - (strip.clientWidth - button.offsetWidth) / 2,
      behavior: firstCenter.current ? 'auto' : 'smooth',
    });
    firstCenter.current = false;
  }, [compact, selectedEmail, people.length]);
  const move = (from: number, delta: number) => {
    const next = Math.min(people.length - 1, Math.max(0, from + delta));
    onSelect(people[next].email);
    requestAnimationFrame(() => document.getElementById(`su-rail-${next}`)?.focus());
  };

  if (compact) {
    return (
      // Side padding of half the strip lets the first and last person reach the middle too.
      <nav ref={stripRef} aria-label="People in standup" style={{ position: 'relative', display: 'flex', gap: space(1), overflowX: 'auto', padding: `${space(0.5)}px calc(50% - 36px)`, scrollbarWidth: 'none' }}>
        {people.map((person) => {
          const selected = person.email === selectedEmail;
          const health = HEALTH_STYLE[person.health];
          return (
            <button
              key={person.email}
              type="button"
              aria-pressed={selected}
              aria-label={`${person.name}, ${health.label}`}
              onClick={() => onSelect(person.email)}
              style={{ flex: 'none', minWidth: 64, minHeight: 44, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4, padding: '6px 8px', border: `1px solid ${selected ? C.accent : C.border}`, borderRadius: RADIUS.lg, background: selected ? C.accentSoft : C.surface, font: 'inherit', cursor: 'pointer' }}
            >
              <span style={{ position: 'relative', display: 'inline-flex' }}>
                <Avatar name={person.name} src={person.photo} colorful size={32} />
                <span aria-hidden style={{ position: 'absolute', right: -2, bottom: -2, width: 10, height: 10, borderRadius: '50%', background: health.dot, border: '2px solid #fff' }} />
              </span>
              <span style={{ maxWidth: 72, fontSize: 12, fontWeight: selected ? 600 : 500, color: C.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {person.name.split(' ')[0]}
              </span>
            </button>
          );
        })}
      </nav>
    );
  }

  return (
    <nav
      aria-label="People in standup"
      className="su-rail"
      style={{
        alignSelf: 'start',
        background: C.surface,
        border: `1px solid ${C.border}`,
        borderRadius: RADIUS.lg,
        boxShadow: SHADOW.card,
        padding: space(1),
      }}
    >
      <div style={{ padding: `${space(0.5)}px ${space(1)}px ${space(1)}px`, fontSize: 11, fontWeight: 700, letterSpacing: 0.6, textTransform: 'uppercase', color: C.textMuted }}>
        People · {people.length}
      </div>
      <ul role="listbox" aria-label="People" style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
        {people.map((person, index) => {
          const selected = person.email === selectedEmail;
          const health = HEALTH_STYLE[person.health];
          return (
            <li key={person.email} role="presentation">
              <button
                id={`su-rail-${index}`}
                type="button"
                role="option"
                aria-selected={selected}
                tabIndex={selected ? 0 : -1}
                className={`su-rail-item${selected ? ' is-selected' : ''}`}
                onClick={() => onSelect(person.email)}
                onKeyDown={(event) => {
                  if (event.key === 'ArrowDown') { event.preventDefault(); move(index, 1); }
                  if (event.key === 'ArrowUp') { event.preventDefault(); move(index, -1); }
                }}
              >
                <Avatar name={person.name} src={person.photo} colorful size={28} />
                <span style={{ flex: 1, minWidth: 0, textAlign: 'left' }}>
                  <span style={{ display: 'block', fontSize: 14, fontWeight: selected ? 600 : 500, color: C.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {person.name}
                  </span>
                  <span style={{ display: 'block', fontSize: 12, color: C.textMuted, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {railSubline(person)}
                  </span>
                </span>
                <span
                  role="img"
                  aria-label={health.label}
                  title={health.label}
                  style={{ width: 8, height: 8, borderRadius: '50%', background: health.dot, flexShrink: 0 }}
                />
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
