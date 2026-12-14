import React from 'react';
import { tokens } from '../../design-system/tokens';

// ===== Details rail primitives =====
//
// The rail used to be ~700 lines of hand-rolled popovers, one per field, each with
// its own open-state, ref and outside-click handler. These four wrap the shared
// Select and keep every row on the same rhythm.

export function DetailRow({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
  align?: 'center' | 'flex-start';
}) {
  return (
    <div
      style={{
        display: 'grid',
        gridTemplateColumns: 'minmax(0, 1fr)',
        alignItems: 'start',
        gap: 4,
        minHeight: 34,
        padding: '8px 0',
      }}
    >
      <span
        style={{
          fontSize: 'var(--text-small)',
          color: tokens.colors.neutral[600],
          paddingTop: 0,
        }}
      >
        {label}
      </span>
      <div style={{ minWidth: 0, maxWidth: '100%', overflowWrap: 'anywhere', fontSize: 'var(--text-body)', color: tokens.colors.neutral[900] }}>{children}</div>
    </div>
  );
}
