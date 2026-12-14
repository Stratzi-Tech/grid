import React from 'react';
import { createPortal } from 'react-dom';
import { UserPlus, AlertCircle, X } from 'lucide-react';
import { tokens } from '../../../../../design-system/tokens';
import { AvailableUser } from '../../../../../lib/api/settings';
import { ButtonCore, Select } from '@/components/ui';
import { Avatar } from '@/design-system/components';

interface StagedMember {
  user: AvailableUser;
  role: 'admin' | 'member' | 'viewer';
}

const ROLE_OPTIONS = [
  { value: 'viewer' as const, label: 'Viewer' },
  { value: 'member' as const, label: 'Member' },
  { value: 'admin' as const, label: 'Project admin' },
];

interface InviteMemberModalProps {
  onClose: () => void;
  inviteError: string;
  loadingUsers: boolean;
  availableUsers: AvailableUser[];
  stagedMembers: StagedMember[];
  onStageMember: (user: AvailableUser) => void;
  onUnstageMember: (userId: number) => void;
  onStagedRole: (userId: number, role: 'admin' | 'member' | 'viewer') => void;
  onAddMembers: () => void;
}

export function InviteMemberModal({
  onClose,
  inviteError,
  loadingUsers,
  availableUsers,
  stagedMembers,
  onStageMember,
  onUnstageMember,
  onStagedRole,
  onAddMembers,
}: InviteMemberModalProps) {
  const pickerOptions = React.useMemo(
    () =>
      availableUsers.map((u) => ({
        value: u.user_id,
        label: u.name,
        hint: `${u.email}${u.designation ? ` · ${u.designation}` : ''}`,
        leading: <Avatar name={u.name} size={24} colorful />,
      })),
    [availableUsers],
  );

  return createPortal(
    <>
      <div
        onClick={onClose}
        style={{
          position: 'fixed',
          inset: 0,
          backgroundColor: 'rgba(0, 0, 0, 0.5)',
          backdropFilter: 'blur(4px)',
          zIndex: 1100,
          animation: 'fadeIn 0.2s ease-out',
        }}
      />
      <div
        style={{
          position: 'fixed',
          top: '50%',
          left: '50%',
          transform: 'translate(-50%, -50%)',
          background: '#fff',
          border: `1px solid ${tokens.colors.neutral[200]}`,
          borderRadius: tokens.borderRadius.xl,
          padding: tokens.spacing[6],
          width: '480px',
          maxWidth: '90vw',
          zIndex: 1101,
          boxShadow: tokens.shadows.xl,
          animation: 'slideUp 0.3s ease-out',
        }}
      >
        <h2 style={{
          margin: `0 0 ${tokens.spacing[2]} 0`,
          fontSize: tokens.typography.sizes['2xl'],
          fontWeight: tokens.typography.weights.bold,
          color: tokens.colors.neutral[900],
        }}>
          Invite Team Member
        </h2>
        <p style={{
          margin: `0 0 ${tokens.spacing[6]} 0`,
          fontSize: tokens.typography.sizes.sm,
          color: tokens.colors.neutral[600],
        }}>
          Add a new member to your project team
        </p>

        {inviteError && (
          <div style={{
            marginBottom: tokens.spacing[4],
            padding: tokens.spacing[3],
            background: tokens.colors.error[50],
            border: `1px solid ${tokens.colors.error[200]}`,
            borderRadius: tokens.borderRadius.lg,
            fontSize: tokens.typography.sizes.sm,
            color: tokens.colors.error[700],
            display: 'flex',
            alignItems: 'center',
            gap: tokens.spacing[2],
          }}>
            <AlertCircle size={16} />
            {inviteError}
          </div>
        )}

        <div style={{ marginBottom: tokens.spacing[4] }}>
          <label style={{
            display: 'block',
            marginBottom: tokens.spacing[2],
            fontSize: tokens.typography.sizes.sm,
            fontWeight: tokens.typography.weights.semibold,
            color: tokens.colors.neutral[900],
          }}>
            Add Members
          </label>
          <Select<number>
            value={null}
            resetAfterSelect
            searchable
            searchPlaceholder="Search by name or email..."
            placeholder={loadingUsers ? 'Loading users...' : 'Select a user to add...'}
            disabled={loadingUsers}
            ariaLabel="Add members"
            options={pickerOptions}
            onChange={(id) => {
              const user = availableUsers.find((u) => u.user_id === id);
              if (user) onStageMember(user);
            }}
          />

          {stagedMembers.length > 0 && (
            <div style={{ marginTop: tokens.spacing[3], display: 'flex', flexDirection: 'column', gap: tokens.spacing[2] }}>
              {stagedMembers.map(({ user, role }) => (
                <div key={user.user_id} style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: tokens.spacing[3],
                  padding: tokens.spacing[2],
                  border: `1px solid ${tokens.colors.neutral[200]}`,
                  borderRadius: tokens.borderRadius.lg,
                }}>
                  <Avatar name={user.name} size={28} colorful />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: tokens.typography.sizes.sm, fontWeight: tokens.typography.weights.semibold, color: tokens.colors.neutral[900], overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{user.name}</div>
                    <div style={{ fontSize: tokens.typography.sizes.xs, color: tokens.colors.neutral[600], overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{user.email}</div>
                  </div>
                  <div style={{ flexShrink: 0, width: 140 }}>
                    <Select<'admin' | 'member' | 'viewer'>
                      value={role}
                      onChange={(next) => next && onStagedRole(user.user_id, next)}
                      options={ROLE_OPTIONS}
                      size="sm"
                      ariaLabel={`Role for ${user.name}`}
                    />
                  </div>
                  <button
                    onClick={() => onUnstageMember(user.user_id)}
                    aria-label={`Remove ${user.name}`}
                    style={{ background: 'none', border: 'none', cursor: 'pointer', padding: tokens.spacing[1], display: 'flex', flexShrink: 0 }}
                  >
                    <X size={16} color={tokens.colors.neutral[600]} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <div style={{
          display: 'flex',
          gap: tokens.spacing[3],
          justifyContent: 'flex-end',
        }}>
          <ButtonCore variant="secondary" onClick={onClose}>
            Cancel
          </ButtonCore>
          <ButtonCore
            variant="primary"
            onClick={onAddMembers}
            disabled={stagedMembers.length === 0}
            leftIcon={<UserPlus size={16} />}
          >
            {stagedMembers.length > 1 ? `Add ${stagedMembers.length} members` : 'Add member'}
          </ButtonCore>
        </div>
      </div>
    </>,
    document.body
  );
}
