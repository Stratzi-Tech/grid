import React from 'react';
import { ArrowRightLeft, CalendarClock, Trash2, type LucideIcon } from 'lucide-react';
import { tokens } from '../../../../../design-system/tokens';
import { Tooltip } from '@/components/ui';
import { DEFAULT_TICKET_ACCESS, type TicketAccess } from '../../../../../lib/api/settings';
import type { Member } from './types';

// "edit" is the due date: other ticket fields are open to everyone on the project.
const ACTIONS: { key: keyof TicketAccess; label: string; icon: LucideIcon }[] = [
  { key: 'edit', label: 'Change due dates', icon: CalendarClock },
  { key: 'move', label: 'Move tickets', icon: ArrowRightLeft },
  { key: 'delete', label: 'Delete tickets', icon: Trash2 },
];

/** What a row can do, and whether it can be changed here. Admin access is fixed by role. */
function rowAccess(member: Member, accessEnabled: boolean): { access: TicketAccess; fixed: string | null } {
  if (member.is_global_admin) return { access: { edit: true, move: true, delete: true }, fixed: 'Global admins always have full access' };
  if (member.role === 'admin') {
    return {
      access: { edit: accessEnabled, move: true, delete: true },
      fixed: accessEnabled ? 'Set by role' : 'Set by role. Due dates need the Member access setting',
    };
  }
  return { access: member.ticket_access ?? DEFAULT_TICKET_ACCESS, fixed: null };
}

interface Props {
  member: Member;
  accessEnabled: boolean;
  canManage: boolean;
  onChange: (userId: number, action: keyof TicketAccess, value: boolean) => void;
}

export function MemberAccessCell({ member, accessEnabled, canManage, onChange }: Props) {
  const { access, fixed } = rowAccess(member, accessEnabled);
  const editable = canManage && !fixed && member.user_id !== 0;
  // Why a member row can't be changed by this viewer.
  const lockedReason = !editable && !fixed
    ? (accessEnabled ? 'Only admins can change access' : 'Only global admins can change access')
    : null;

  return (
    <div
      role="group"
      // Read-only rows are one tab stop that reads the whole summary.
      tabIndex={editable ? undefined : 0}
      aria-label={editable
        ? `Ticket access for ${member.name}`
        : `Ticket access for ${member.name}: ${ACTIONS.map(a => `${a.label} ${access[a.key] ? 'allowed' : 'not allowed'}`).join(', ')}`}
      style={{ display: 'flex', gap: tokens.spacing[1.5] }}
    >
      {ACTIONS.map(({ key, label, icon: Icon }) => {
        const on = access[key];
        const state = on ? 'Allowed' : 'Not allowed';
        const tip = (
          <div>
            <div style={{ fontWeight: 600 }}>{label} · {state}</div>
            <div style={{ opacity: 0.8 }}>
              {fixed ?? lockedReason ?? `Click to ${on ? 'turn off' : 'allow'}`}
            </div>
          </div>
        );
        const style: React.CSSProperties = {
          width: 30,
          height: 30,
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          borderRadius: tokens.borderRadius.md,
          border: editable ? `1px solid ${on ? tokens.colors.primary[200] : tokens.colors.neutral[200]}` : '1px solid transparent',
          background: editable ? (on ? tokens.colors.primary[50] : '#fff') : 'transparent',
          color: on ? tokens.colors.primary[600] : tokens.colors.neutral[400],
          cursor: editable ? 'pointer' : 'not-allowed',
          padding: 0,
          transition: `all ${tokens.animation.duration.fast}`,
          position: 'relative',
        };
        const icon = (
          <>
            <Icon size={14} strokeWidth={2.25} />
            {!on && (
              // Diagonal slash: "off" reads at a glance, not only through colour.
              <span aria-hidden style={{ position: 'absolute', width: 18, height: 1.5, background: 'currentColor', transform: 'rotate(-45deg)', borderRadius: 1 }} />
            )}
          </>
        );
        return (
          <Tooltip key={key} content={tip}>
            {editable ? (
              <button
                type="button"
                aria-pressed={on}
                aria-label={label}
                onClick={() => onChange(member.user_id, key, !on)}
                style={style}
                onMouseEnter={(e) => { e.currentTarget.style.borderColor = on ? tokens.colors.primary[400] : tokens.colors.neutral[400]; }}
                onMouseLeave={(e) => { e.currentTarget.style.borderColor = on ? tokens.colors.primary[200] : tokens.colors.neutral[200]; }}
              >
                {icon}
              </button>
            ) : (
              <span aria-hidden style={style}>{icon}</span>
            )}
          </Tooltip>
        );
      })}
    </div>
  );
}
