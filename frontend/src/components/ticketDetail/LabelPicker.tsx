'use client';

import { readableTextColor } from '../../lib/labelColors';
import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown } from 'lucide-react';
import { tokens } from '../../design-system/tokens';
import { Label } from '../../lib/api/settings';
import { LabelMenu } from '../labels/LabelMenu';

export function LabelPicker({
  projectId,
  labels,
  onLabelsChange,
  selectedIds,
  onChange,
  disabled,
}: {
  projectId: number;
  labels: Label[];
  onLabelsChange: React.Dispatch<React.SetStateAction<Label[]>>;
  selectedIds: number[];
  /** `knownLabels` is the up-to-date list, for callers whose own copy lags a just-created label. */
  onChange: (next: number[], knownLabels?: Label[]) => void;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [menuRect, setMenuRect] = useState<{ top: number; left: number; width: number } | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  // The details rail scrolls, so an absolutely-positioned menu gets clipped by it.
  // Measure the trigger and render the menu into the body, like Select does.
  useEffect(() => {
    if (!open) return;
    const measure = () => {
      const rect = wrapRef.current?.getBoundingClientRect();
      if (rect) setMenuRect({ top: rect.bottom + 4, left: rect.left, width: rect.width });
    };
    measure();
    const handler = (event: MouseEvent) => {
      const target = event.target as Node;
      if (wrapRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    document.addEventListener('mousedown', handler);
    window.addEventListener('scroll', measure, true);
    window.addEventListener('resize', measure);
    return () => {
      document.removeEventListener('mousedown', handler);
      window.removeEventListener('scroll', measure, true);
      window.removeEventListener('resize', measure);
    };
  }, [open]);

  const selected = labels.filter((label) => selectedIds.includes(label.id));

  const toggle = (id: number) =>
    onChange(selectedIds.includes(id) ? selectedIds.filter((x) => x !== id) : [...selectedIds, id]);

  return (
    <div ref={wrapRef} style={{ position: 'relative' }}>
      <button
        type="button"
        className="td-ghost"
        disabled={disabled}
        onClick={() => setOpen((current) => !current)}
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        style={{
          width: '100%',
          minHeight: 30,
          padding: '4px 8px',
          textAlign: 'left',
          borderRadius: 4,
          fontSize: 'var(--text-body)',
          fontFamily: 'inherit',
          cursor: disabled ? 'default' : 'pointer',
          display: 'flex',
          flexWrap: 'wrap',
          gap: 4,
          alignItems: 'center',
        }}
      >
        <span style={{ flex: 1, display: 'flex', flexWrap: 'wrap', gap: 4, alignItems: 'center', minWidth: 0 }}>
          {selected.length === 0 ? (
            <span style={{ color: tokens.colors.neutral[500] }}>No labels</span>
          ) : (
            selected.map((label) => (
              <span
                key={label.id}
                style={{
                  fontSize: 'var(--text-caption)',
                  padding: '2px 8px',
                  borderRadius: 10,
                  background: label.color || tokens.colors.neutral[200],
                  color: readableTextColor(label.color),
                }}
              >
                {label.name}
              </span>
            ))
          )}
        </span>
        <ChevronDown size={14} style={{ flexShrink: 0, color: '#6B778C', marginLeft: 4, opacity: (hovered || open) ? 1 : 0, transition: 'opacity 0.12s' }} />
      </button>

      {open && menuRect && createPortal(
        <div
          ref={menuRef}
          style={{
            position: 'fixed',
            top: menuRect.top,
            left: menuRect.left,
            minWidth: menuRect.width,
            maxHeight: 300,
            overflowY: 'auto',
            background: '#FFFFFF',
            border: `1px solid ${tokens.colors.neutral[200]}`,
            borderRadius: 6,
            boxShadow: '0 8px 16px rgba(9, 30, 66, 0.15)',
            zIndex: 100010,
          }}
        >
          <LabelMenu
            projectId={projectId}
            labels={labels}
            selectedIds={selectedIds}
            onToggle={toggle}
            onDone={() => setOpen(false)}
            onCreated={(label) => {
              onLabelsChange((prev) => [...prev, label]);
              onChange([...selectedIds, label.id], [...labels, label]);
            }}
            onUpdated={(label) => onLabelsChange((prev) => prev.map((l) => (l.id === label.id ? label : l)))}
            onDeleted={(id) => {
              onLabelsChange((prev) => prev.filter((l) => l.id !== id));
              if (selectedIds.includes(id)) onChange(selectedIds.filter((x) => x !== id));
            }}
          />
        </div>,
        document.body
      )}
    </div>
  );
}
