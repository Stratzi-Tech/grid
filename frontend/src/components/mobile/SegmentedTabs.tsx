'use client';

import React from 'react';

export interface SegmentedTab<T extends string> {
  id: T;
  label: string;
  count?: number;
  /** Red count badge (e.g. open blockers). */
  alert?: boolean;
}

interface Props<T extends string> {
  label: string;
  /** Prefix for the tab ids; the panel the caller renders must have id `${idPrefix}-panel`. */
  idPrefix: string;
  tabs: SegmentedTab<T>[];
  value: T;
  onChange: (id: T) => void;
}

/** iOS-style segmented control for phones. Arrow keys move between tabs. */
export function SegmentedTabs<T extends string>({ label, idPrefix, tabs, value, onChange }: Props<T>) {
  const select = (id: T, focus = false) => {
    onChange(id);
    if (focus) document.getElementById(`${idPrefix}-${id}`)?.focus();
  };
  return (
    <div role="tablist" aria-label={label} style={{ display: 'flex', padding: 3, gap: 2, background: '#EBECF0', borderRadius: 10 }}>
      {tabs.map((item) => {
        const active = value === item.id;
        return (
          <button
            key={item.id}
            type="button"
            role="tab"
            id={`${idPrefix}-${item.id}`}
            aria-controls={`${idPrefix}-panel`}
            aria-selected={active}
            tabIndex={active ? 0 : -1}
            onKeyDown={(event) => {
              if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
              const index = tabs.findIndex((t) => t.id === value);
              select(tabs[(index + (event.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length].id, true);
            }}
            onClick={() => select(item.id)}
            style={{ flex: 1, minWidth: 0, minHeight: 40, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6, padding: '0 6px', border: 'none', borderRadius: 8, background: active ? '#FFFFFF' : 'transparent', boxShadow: active ? '0 1px 2px rgba(9,30,66,0.2)' : 'none', color: active ? '#172B4D' : '#5E6C84', fontFamily: 'inherit', fontSize: 13, fontWeight: 600, cursor: 'pointer' }}
          >
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.label}</span>
            {item.count !== undefined && (
              <span style={{ minWidth: 18, height: 18, padding: '0 5px', borderRadius: 9, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: 11, fontWeight: 700, background: item.alert ? '#FFECEB' : active ? '#F4F5F7' : 'rgba(255,255,255,0.6)', color: item.alert ? '#AE2E24' : '#5E6C84' }}>{item.count}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}
