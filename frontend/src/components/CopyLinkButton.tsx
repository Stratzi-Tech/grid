'use client';

import React from 'react';
import { Link as LinkIcon } from 'lucide-react';
import { useToast } from './ui';

interface CopyLinkButtonProps {
  /** Path from the site root, e.g. `/projects/3/releases?releaseId=7`. The origin is added on copy. */
  path: string;
  /** What is being linked, for the tooltip and the toast: "release", "epic". */
  noun: string;
}

/** A header button that copies a deep link: one click beats selecting the URL from the address bar. */
export function CopyLinkButton({ path, noun }: CopyLinkButtonProps) {
  const toast = useToast();

  const copy = async () => {
    const url = `${window.location.origin}${path}`;
    try {
      await navigator.clipboard.writeText(url);
      toast.success(`${noun.charAt(0).toUpperCase()}${noun.slice(1)} link copied to clipboard`);
    } catch {
      window.prompt('Copy this link:', url);
    }
  };

  return (
    <button
      type="button"
      onClick={copy}
      title={`Copy link to this ${noun}`}
      aria-label={`Copy link to this ${noun}`}
      style={{
        width: 32,
        height: 32,
        background: '#FFFFFF',
        border: '1px solid #DFE1E6',
        borderRadius: 6,
        color: '#42526E',
        cursor: 'pointer',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
        transition: 'background-color 0.15s ease',
      }}
      onMouseEnter={(e) => {
        e.currentTarget.style.backgroundColor = '#F4F5F7';
      }}
      onMouseLeave={(e) => {
        e.currentTarget.style.backgroundColor = '#FFFFFF';
      }}
    >
      <LinkIcon size={16} />
    </button>
  );
}
