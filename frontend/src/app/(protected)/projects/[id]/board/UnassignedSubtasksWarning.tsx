import React from 'react';
import { AlertTriangle } from 'lucide-react';
import { tokens } from '../../../../../design-system/tokens';

interface UnassignedSubtasksWarningProps {
  /** Subtask cards currently on the board with no assignee. */
  count: number;
}

/**
 * Shown under the columns while "Show subtasks" is on and some of the subtask cards
 * loaded have nobody on them. Those cards are highlighted; this says why.
 */
export function UnassignedSubtasksWarning({ count }: UnassignedSubtasksWarningProps) {
  return (
    <div
      role="status"
      style={{
        margin: '0 24px 12px',
        padding: '10px 16px',
        background: '#FFFAE6',
        border: '1px solid #FFE380',
        borderRadius: 4,
        display: 'flex',
        alignItems: 'center',
        gap: 8,
        fontSize: 'var(--text-body)',
        color: '#172B4D',
        fontFamily: tokens.fontFamily.sans,
      }}
    >
      <AlertTriangle size={16} color="#FF8B00" aria-hidden="true" style={{ flexShrink: 0 }} />
      <span>
        <strong>
          {count} highlighted subtask{count === 1 ? ' has' : 's have'} no assignee.
        </strong>{' '}
        <span style={{ color: '#5E6C84' }}>Open {count === 1 ? 'it' : 'each one'} to assign someone.</span>
      </span>
    </div>
  );
}
