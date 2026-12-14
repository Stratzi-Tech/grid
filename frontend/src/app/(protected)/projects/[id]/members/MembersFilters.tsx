import React from 'react';
import { Search, Trash2 } from 'lucide-react';
import { tokens } from '../../../../../design-system/tokens';
import { FilterSelect, Input } from '@/components/ui';

interface MembersFiltersProps {
  searchQuery: string;
  setSearchQuery: (value: string) => void;
  roleFilter: string;
  setRoleFilter: (value: string) => void;
  selectedCount: number;
  onBulkDelete: () => void;
}

export function MembersFilters({
  searchQuery,
  setSearchQuery,
  roleFilter,
  setRoleFilter,
  selectedCount,
  onBulkDelete,
}: MembersFiltersProps) {
  return (
    <div style={{
      background: '#fff',
      borderRadius: tokens.borderRadius.xl,
      border: `1px solid ${tokens.colors.neutral[200]}`,
      boxShadow: tokens.shadows.sm,
      marginBottom: tokens.spacing[6],
      padding: tokens.spacing[5],
    }}>
      <div style={{
        display: 'flex',
        gap: tokens.spacing[4],
        alignItems: 'center',
        flexWrap: 'wrap',
      }}>
        {/* Search */}
        <div style={{ flex: '1 1 300px', maxWidth: '400px' }}>
          <Input
            type="text"
            placeholder="Search members..."
            aria-label="Search members"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            leftIcon={<Search size={16} />}
          />
        </div>

        {/* Role Filter */}
        <FilterSelect<string>
          value={roleFilter}
          onChange={setRoleFilter}
          allValue=""
          allLabel="All Roles"
          options={[
            { value: 'admin', label: 'Project Admins' },
            { value: 'member', label: 'Members' },
            { value: 'viewer', label: 'Viewers' },
          ]}
        />

        {/* Bulk Actions */}
        {selectedCount > 0 && (
          <div style={{
            display: 'flex',
            alignItems: 'center',
            gap: tokens.spacing[3],
            marginLeft: 'auto',
            padding: `${tokens.spacing[2]} ${tokens.spacing[4]}`,
            background: tokens.colors.primary[50],
            borderRadius: tokens.borderRadius.lg,
            border: `1px solid ${tokens.colors.primary[200]}`,
          }}>
            <span style={{
              fontSize: tokens.typography.sizes.sm,
              fontWeight: tokens.typography.weights.semibold,
              color: tokens.colors.primary[700],
            }}>
              {selectedCount} selected
            </span>
            <button
              onClick={onBulkDelete}
              style={{
                padding: `${tokens.spacing[1.5]} ${tokens.spacing[3]}`,
                fontSize: tokens.typography.sizes.sm,
                fontWeight: tokens.typography.weights.semibold,
                color: '#fff',
                background: tokens.colors.error[500],
                border: 'none',
                borderRadius: tokens.borderRadius.md,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: tokens.spacing[1.5],
                transition: `all ${tokens.animation.duration.fast}`,
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.background = tokens.colors.error[600];
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.background = tokens.colors.error[500];
              }}
            >
              <Trash2 size={14} />
              Remove
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
