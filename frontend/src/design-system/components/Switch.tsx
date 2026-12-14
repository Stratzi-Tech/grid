import React from 'react';
import { tokens } from '../tokens';

export interface SwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  /** Names the switch for screen readers when there is no visible label beside it. */
  ariaLabel?: string;
  /** Hover text, e.g. why the switch is disabled. */
  title?: string;
}

export const Switch: React.FC<SwitchProps> = ({ checked, onChange, disabled = false, ariaLabel, title }) => {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      title={title}
      disabled={disabled}
      onClick={() => !disabled && onChange(!checked)}
      style={{
        position: 'relative',
        boxSizing: 'border-box',
        width: 32,
        height: 18,
        // #0052CC: the app's primary colour, same as the primary button and the
        // sidebar's active item. It read as near-black before, which looked like a
        // disabled control rather than an on one.
        backgroundColor: checked ? '#0052CC' : '#cbced4',
        borderRadius: tokens.borderRadius.pill,
        border: 'none',
        cursor: disabled ? 'not-allowed' : 'pointer',
        padding: 0,
        transition: 'background-color 200ms',
        opacity: disabled ? 0.5 : 1
      }}
    >
      <span
        style={{
          position: 'absolute',
          // 14px knob with an even 2px gap on every side of the 32x18 track.
          width: 14,
          height: 14,
          backgroundColor: tokens.colors.semantic.background.default,
          borderRadius: tokens.borderRadius.pill,
          top: 2,
          left: checked ? 16 : 2,
          transition: 'left 200ms'
        }}
      />
    </button>
  );
};
