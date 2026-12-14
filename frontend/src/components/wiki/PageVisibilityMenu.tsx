'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Eye, LockKeyhole, Users, type LucideIcon } from 'lucide-react';
import { tokens } from '../../design-system/tokens';
import { ButtonCore } from '../ui';
import type { WikiVisibility } from './wikiUrls';

interface VisibilityOption {
  value: WikiVisibility;
  label: string;
  description: string;
  icon: LucideIcon;
}

export const VISIBILITY_OPTIONS: VisibilityOption[] = [
  { value: 'everyone_edit', label: 'Everyone can edit', description: 'Anyone in this project can view and edit.', icon: Users },
  { value: 'everyone_view', label: 'Everyone can view', description: 'Only you can edit.', icon: Eye },
  { value: 'private', label: 'Only me', description: 'Only you can view and edit.', icon: LockKeyhole },
];

export function visibilityOption(value: WikiVisibility | undefined): VisibilityOption {
  return VISIBILITY_OPTIONS.find((o) => o.value === value) ?? VISIBILITY_OPTIONS[0];
}

interface PageVisibilityMenuProps {
  value: WikiVisibility;
  onChange: (value: WikiVisibility) => Promise<void>;
}

/** The page author's choice of who can see and edit the page. */
export function PageVisibilityMenu({ value, onChange }: PageVisibilityMenuProps) {
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const current = visibilityOption(value);

  // Close on outside click; Escape closes and returns focus to the trigger.
  useEffect(() => {
    if (!open) return;
    const onMouseDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', onMouseDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onMouseDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  // Focus the selected option when the menu opens, for keyboard users.
  useEffect(() => {
    if (!open) return;
    const index = VISIBILITY_OPTIONS.findIndex((o) => o.value === value);
    itemRefs.current[Math.max(index, 0)]?.focus();
  }, [open, value]);

  const choose = async (next: WikiVisibility) => {
    setOpen(false);
    triggerRef.current?.focus();
    if (next === value) return;
    setSaving(true);
    try {
      await onChange(next);
    } catch {
      // The global API error toast already told the user; the old choice stays shown.
    } finally {
      setSaving(false);
    }
  };

  const onMenuKeyDown = (event: React.KeyboardEvent) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    const items = itemRefs.current.filter(Boolean) as HTMLButtonElement[];
    const at = items.indexOf(document.activeElement as HTMLButtonElement);
    const step = event.key === 'ArrowDown' ? 1 : -1;
    items[(at + step + items.length) % items.length]?.focus();
  };

  const TriggerIcon = current.icon;

  return (
    <div ref={rootRef} style={{ position: 'relative' }}>
      <ButtonCore
        ref={triggerRef}
        variant="secondary"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Page access: ${current.label}`}
        title={`${current.label}: ${current.description}`}
        disabled={saving}
        onClick={() => setOpen((o) => !o)}
        style={{ padding: '0 10px', gap: 6 }}
      >
        <TriggerIcon size={15} />
        <span style={{ fontSize: 13 }}>Access</span>
        <ChevronDown size={14} style={{ transition: 'transform 150ms ease', transform: open ? 'rotate(180deg)' : 'none' }} />
      </ButtonCore>

      {open && (
        <div
          role="menu"
          aria-label="Page access"
          onKeyDown={onMenuKeyDown}
          style={{
            position: 'absolute',
            right: 0,
            top: 'calc(100% + 6px)',
            width: 320,
            zIndex: 100,
            background: '#FFFFFF',
            border: `1px solid ${tokens.colors.neutral[200]}`,
            borderRadius: 10,
            boxShadow: '0 8px 24px rgba(9,30,66,0.18)',
            padding: 4,
            fontFamily: tokens.fontFamily.sans,
          }}
        >
          {VISIBILITY_OPTIONS.map((option, index) => {
            const selected = option.value === value;
            const Icon = option.icon;
            return (
              <React.Fragment key={option.value}>
                {index > 0 && <div role="separator" style={{ height: 1, margin: '2px 10px', background: tokens.colors.neutral[200] }} />}
                <button
                  ref={(el) => {
                    itemRefs.current[index] = el;
                  }}
                  type="button"
                  role="menuitemradio"
                  aria-checked={selected}
                  onClick={() => void choose(option.value)}
                  onMouseEnter={(event) => (event.currentTarget.style.background = selected ? tokens.colors.primary[50] : tokens.colors.neutral[100])}
                  onMouseLeave={(event) => (event.currentTarget.style.background = selected ? tokens.colors.primary[50] : 'transparent')}
                  onFocus={(event) => (event.currentTarget.style.background = selected ? tokens.colors.primary[50] : tokens.colors.neutral[100])}
                  onBlur={(event) => (event.currentTarget.style.background = selected ? tokens.colors.primary[50] : 'transparent')}
                  style={{
                    width: '100%',
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: 12,
                    padding: '10px 12px',
                    border: 'none',
                    borderRadius: 6,
                    background: selected ? tokens.colors.primary[50] : 'transparent',
                    cursor: 'pointer',
                    fontFamily: 'inherit',
                    textAlign: 'left',
                    outline: 'none',
                  }}
                >
                  <Icon
                    size={18}
                    color={selected ? tokens.colors.primary[500] : tokens.colors.neutral[700]}
                    style={{ flexShrink: 0, marginTop: 1 }}
                  />
                  <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
                    <span style={{ fontSize: 14, fontWeight: 600, color: tokens.colors.neutral[900] }}>{option.label}</span>
                    <span style={{ fontSize: 12, color: tokens.colors.neutral[600] }}>{option.description}</span>
                  </span>
                  <Check
                    size={16}
                    color={tokens.colors.primary[500]}
                    aria-hidden
                    style={{ flexShrink: 0, alignSelf: 'center', visibility: selected ? 'visible' : 'hidden' }}
                  />
                </button>
              </React.Fragment>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** What a member who is not the author sees on a page they can read but not change. */
export function ViewOnlyBadge() {
  return (
    <span
      title="Only the author can edit this page"
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 6,
        height: 32,
        padding: '0 10px',
        borderRadius: 6,
        background: tokens.colors.neutral[100],
        color: tokens.colors.neutral[700],
        fontSize: 13,
        fontWeight: 500,
        fontFamily: tokens.fontFamily.sans,
        whiteSpace: 'nowrap',
      }}
    >
      <Eye size={15} /> View only
    </span>
  );
}
