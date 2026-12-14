'use client';

import React from 'react';
import { Check, ChevronDown, Tag } from 'lucide-react';
import { tokens } from '../../design-system/tokens';
import { Label } from '../../lib/api/settings';
import { labelChipColors } from '../../lib/labelColors';
import { LabelMenu } from '../labels/LabelMenu';

interface LabelFilterDropdownProps {
  projectId: number;
  labels: Label[];
  onLabelsChange: React.Dispatch<React.SetStateAction<Label[]>>;
  /** The board filters by label name; 'all' means no label filter. */
  value: string | 'all';
  onChange: (label: string | 'all') => void;
  isOpen: boolean;
  onToggle: () => void;
  allLabel?: string;
  /** Called after a label is renamed or deleted, since that rewrites tickets server-side. */
  onMutated?: () => void;
}

/**
 * Board label filter. Same pill list as the ticket modal's label picker (LabelMenu), so
 * labels can be created, renamed, recoloured and deleted right from the filter.
 */
export function LabelFilterDropdown({
  projectId,
  labels,
  onLabelsChange,
  value,
  onChange,
  isOpen,
  onToggle,
  allLabel = 'All labels',
  onMutated,
}: LabelFilterDropdownProps) {
  const isFiltered = value !== 'all';
  const selected = labels.find((l) => l.name === value);
  const chip = selected ? labelChipColors({ color: selected.color }) : null;

  return (
    <div style={{ position: 'relative' }} data-dropdown>
      <button
        onClick={onToggle}
        style={{
          background: isFiltered ? '#EAF2FF' : '#FFFFFF',
          border: `1px solid ${isFiltered ? '#4C9AFF' : 'rgba(9,30,66,0.14)'}`,
          borderRadius: 8,
          height: 34,
          padding: '0 8px',
          display: 'flex',
          alignItems: 'center',
          gap: 6,
          cursor: 'pointer',
          fontSize: '13px',
          fontWeight: 500,
          color: isFiltered ? '#0052CC' : '#42526E',
          fontFamily: tokens.fontFamily.sans,
          transition: 'all 0.15s ease',
        }}
      >
        <Tag size={14} />
        {chip && selected ? (
          <span
            style={{
              backgroundColor: chip.bg,
              color: chip.fg,
              fontSize: 12,
              fontWeight: 600,
              padding: '1px 8px',
              borderRadius: 10,
              maxWidth: 140,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {selected.name}
          </span>
        ) : (
          <span>{allLabel}</span>
        )}
        <ChevronDown size={14} />
      </button>

      {isOpen && (
        <div
          style={{
            position: 'absolute',
            top: 'calc(100% + 4px)',
            left: 0,
            minWidth: 240,
            maxHeight: 360,
            overflowY: 'auto',
            backgroundColor: '#FFFFFF',
            border: '1px solid rgba(9,30,66,0.14)',
            borderRadius: 8,
            boxShadow: '0 8px 24px rgba(9,30,66,0.18)',
            zIndex: 1000,
          }}
        >
          <div
            onClick={() => {
              onChange('all');
              onToggle();
            }}
            style={{
              padding: '8px 12px',
              fontSize: 13,
              fontWeight: value === 'all' ? 600 : 400,
              color: value === 'all' ? '#0052CC' : '#42526E',
              cursor: 'pointer',
              fontFamily: tokens.fontFamily.sans,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              borderBottom: '1px solid rgba(0,0,0,0.06)',
            }}
          >
            <span>{allLabel}</span>
            {value === 'all' && <Check size={14} />}
          </div>

          <LabelMenu
            projectId={projectId}
            labels={labels}
            selectedIds={selected ? [selected.id] : []}
            onToggle={(id) => {
              const label = labels.find((l) => l.id === id);
              if (!label) return;
              onChange(label.name === value ? 'all' : label.name);
            }}
            onDone={onToggle}
            // A new label is added to the list but not applied as a filter.
            onCreated={(label) => onLabelsChange((prev) => [...prev, label])}
            onUpdated={(label) => {
              // Keep the filter pointing at a renamed label.
              if (selected && selected.id === label.id && label.name !== value) onChange(label.name);
              onLabelsChange((prev) => prev.map((l) => (l.id === label.id ? label : l)));
              onMutated?.();
            }}
            onDeleted={(id) => {
              if (selected && selected.id === id) onChange('all');
              onLabelsChange((prev) => prev.filter((l) => l.id !== id));
              onMutated?.();
            }}
          />
        </div>
      )}
    </div>
  );
}
