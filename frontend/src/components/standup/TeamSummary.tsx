'use client';

import React from 'react';
import type { StandupBoard } from '@/lib/api/standup';
import { C, RADIUS } from './tokens';

export type RailFilter = 'all' | 'updated' | 'completed' | 'planned' | 'blocked' | 'no_update';

interface Props {
  summary: StandupBoard['summary'];
  filter: RailFilter;
  onFilter: (filter: RailFilter) => void;
}

/** Team totals. Every stat doubles as a filter for the people list. */
export function TeamSummary({ summary, filter, onFilter }: Props) {
  const stats: { label: string; value: number; filterKey: RailFilter; hint: string }[] = [
    { label: 'Updated', value: summary.updated, filterKey: 'updated', hint: 'Show only people who have updated' },
    { label: 'Completed', value: summary.completed, filterKey: 'completed', hint: 'Show only people who completed something' },
    { label: 'Planned today', value: summary.planned_today, filterKey: 'planned', hint: 'Show only people with work planned today' },
    { label: 'Blockers', value: summary.blockers, filterKey: 'blocked', hint: 'Show only people with blockers' },
    { label: 'No update', value: summary.no_update, filterKey: 'no_update', hint: 'Show only people with no update' },
  ];

  return (
    <div role="group" aria-label="Team summary" style={{ display: 'flex', alignItems: 'stretch', gap: 4, flexWrap: 'wrap' }}>
      {stats.map((stat) => {
        const active = filter === stat.filterKey;
        return (
          <button
            key={stat.label}
            type="button"
            className="su-stat-btn"
            aria-pressed={active}
            title={active ? 'Show everyone' : stat.hint}
            disabled={!stat.value && !active}
            onClick={() => onFilter(active ? 'all' : stat.filterKey)}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              minHeight: 40,
              padding: '0 12px',
              borderRadius: RADIUS.md,
              background: active ? C.accentSoft : 'transparent',
              border: `1px solid ${active ? C.accentSoftBorder : 'transparent'}`,
            }}
          >
            <span style={{ fontSize: 16, fontWeight: 600, color: C.text, fontVariantNumeric: 'tabular-nums' }}>{stat.value}</span>
            <span style={{ fontSize: 12, color: C.textMuted, whiteSpace: 'nowrap' }}>{stat.label}</span>
          </button>
        );
      })}
    </div>
  );
}
