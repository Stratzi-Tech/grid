import React from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, Check } from 'lucide-react';
import { tokens } from '../../design-system/tokens';
import { ISSUE_TYPE_LABEL, IssueTypeTile } from '../issue/issueTypeMeta';

/** Types an issue can be switched between after creation. Epics and subtasks are
 *  structurally different (children, parent) and keep their own flows. */
export const SWITCHABLE_TYPES = ['story', 'task', 'bug'] as const;
export type SwitchableType = (typeof SWITCHABLE_TYPES)[number];

interface IssueTypePickerProps {
  type: string;
  /** False when the type can't be changed here (no edit rights, epic, subtask). */
  editable: boolean;
  saving: boolean;
  onChange: (type: SwitchableType) => void;
}

/** A light chip: the same coloured letter tile as the board card, then the type's name. */
const CHIP: React.CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: 6,
  height: 28,
  padding: '0 8px 0 5px',
  borderRadius: 6,
  border: `1px solid ${tokens.colors.neutral[200]}`,
  backgroundColor: '#FFFFFF',
  color: tokens.colors.neutral[800],
  fontSize: 'var(--text-small)',
  fontWeight: 500,
  fontFamily: tokens.fontFamily.sans,
  whiteSpace: 'nowrap',
  lineHeight: 1,
};

/** The header's type badge; for editable issues it opens a small Story/Task/Bug menu. */
export function IssueTypePicker({ type, editable, saving, onChange }: IssueTypePickerProps) {
  const [open, setOpen] = React.useState(false);
  const [pos, setPos] = React.useState<{ top: number; left: number } | null>(null);
  const [highlight, setHighlight] = React.useState(0);
  const buttonRef = React.useRef<HTMLButtonElement>(null);
  const menuRef = React.useRef<HTMLDivElement>(null);
  const menuId = React.useId();

  const label = ISSUE_TYPE_LABEL[type] ?? type;

  const openMenu = () => {
    const rect = buttonRef.current?.getBoundingClientRect();
    if (!rect) return;
    setPos({ top: rect.bottom + 4, left: rect.left });
    const current = SWITCHABLE_TYPES.indexOf(type as SwitchableType);
    setHighlight(current >= 0 ? current : 0);
    setOpen(true);
    requestAnimationFrame(() => menuRef.current?.focus());
  };

  const closeMenu = (restoreFocus: boolean) => {
    setOpen(false);
    if (restoreFocus) buttonRef.current?.focus();
  };

  const choose = (next: SwitchableType) => {
    closeMenu(true);
    if (next !== type) onChange(next);
  };

  React.useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (menuRef.current?.contains(target) || buttonRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onScrollOrResize = () => setOpen(false);
    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('resize', onScrollOrResize);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('resize', onScrollOrResize);
    };
  }, [open]);

  const content = (
    <>
      <IssueTypeTile type={type} size={18} />
      {label}
    </>
  );

  if (!editable) {
    return <span style={{ ...CHIP, borderColor: 'transparent', paddingLeft: 0 }}>{content}</span>;
  }

  const onMenuKeyDown = (e: React.KeyboardEvent) => {
    const count = SWITCHABLE_TYPES.length;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlight((h) => (h + (e.key === 'ArrowDown' ? 1 : -1) + count) % count);
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      choose(SWITCHABLE_TYPES[highlight]);
    } else if (e.key === 'Escape') {
      // Close only this menu, not the ticket modal underneath.
      e.preventDefault();
      e.stopPropagation();
      closeMenu(true);
    } else if (e.key === 'Tab') {
      closeMenu(false);
    }
  };

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={`Issue type: ${label}. Change type`}
        title="Change issue type"
        disabled={saving}
        onClick={() => (open ? closeMenu(false) : openMenu())}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' && !open) {
            e.preventDefault();
            openMenu();
          }
        }}
        className="issue-type-chip"
        data-open={open || undefined}
        style={{ ...CHIP, cursor: saving ? 'progress' : 'pointer' }}
      >
        <style>{`
          .issue-type-chip { transition: background-color 120ms ease, border-color 120ms ease; }
          .issue-type-chip:hover, .issue-type-chip[data-open] { background-color: ${tokens.colors.neutral[50]} !important; border-color: ${tokens.colors.neutral[300]} !important; }
          .issue-type-chip:focus-visible { outline: 2px solid ${tokens.colors.primary[500]}; outline-offset: 2px; }
        `}</style>
        {content}
        <ChevronDown
          size={14}
          color={tokens.colors.neutral[500]}
          aria-hidden
          style={{ marginLeft: -2, transition: 'transform 150ms ease', transform: open ? 'rotate(180deg)' : 'none' }}
        />
      </button>
      {open && pos && createPortal(
        <div
          ref={menuRef}
          id={menuId}
          role="listbox"
          aria-label="Issue type"
          aria-activedescendant={`${menuId}-${SWITCHABLE_TYPES[highlight]}`}
          tabIndex={-1}
          onKeyDown={onMenuKeyDown}
          style={{
            position: 'fixed',
            top: pos.top,
            left: pos.left,
            minWidth: 160,
            padding: 4,
            backgroundColor: 'white',
            border: `1px solid ${tokens.colors.neutral[300]}`,
            borderRadius: 8,
            boxShadow: tokens.shadows.lg,
            zIndex: 100000,
            outline: 'none',
            fontFamily: tokens.fontFamily.sans,
          }}
        >
          {SWITCHABLE_TYPES.map((option, i) => {
            const selected = option === type;
            return (
              <div
                key={option}
                id={`${menuId}-${option}`}
                role="option"
                aria-selected={selected}
                onMouseEnter={() => setHighlight(i)}
                onClick={() => choose(option)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  minHeight: 40,
                  padding: '0 10px',
                  borderRadius: 6,
                  cursor: 'pointer',
                  fontSize: 'var(--text-body)',
                  fontWeight: selected ? 600 : 400,
                  color: tokens.colors.neutral[900],
                  backgroundColor: i === highlight ? tokens.colors.neutral[50] : 'transparent',
                }}
              >
                <IssueTypeTile type={option} size={18} />
                <span style={{ flex: 1 }}>{ISSUE_TYPE_LABEL[option]}</span>
                {selected && <Check size={14} color={tokens.colors.primary[500]} aria-hidden />}
              </div>
            );
          })}
        </div>,
        document.body,
      )}
    </>
  );
}
