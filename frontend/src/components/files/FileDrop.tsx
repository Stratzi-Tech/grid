'use client';

import React, { useState } from 'react';
import { Upload } from 'lucide-react';
import { tokens } from '../../design-system/tokens';
import { ATTACHMENT_RULES } from '../../lib/attachments';
import { IMAGES_INLINED } from '../editor/imagePaste';

const hasFiles = (event: React.DragEvent) => Array.from(event.dataTransfer.types).includes('Files');

/**
 * Make a whole window a drop target for files from the desktop. Spread `handlers` on the
 * window's element and render `<FileDropOverlay>` inside it while `dragging`. Text or
 * elements dragged inside the page are left alone.
 */
export function useFileDrop(onFiles: (files: File[]) => void, { enabled = true }: { enabled?: boolean } = {}) {
  // Entering a child fires enter before the parent's leave, so count instead of toggling.
  const [depth, setDepth] = useState(0);
  const handlers = {
    onDragEnter: (event: React.DragEvent) => { if (hasFiles(event)) { event.preventDefault(); setDepth(d => d + 1); } },
    onDragOver: (event: React.DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = enabled ? 'copy' : 'none';
    },
    onDragLeave: (event: React.DragEvent) => { if (hasFiles(event)) setDepth(d => Math.max(0, d - 1)); },
    // Runs first, even when the editor takes the drop and stops it there.
    onDropCapture: () => setDepth(0),
    onDrop: (event: React.DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();  // never let the browser open the file in place of the app
      event.stopPropagation();
      setDepth(0);
      let files = Array.from(event.dataTransfer.files);
      // Dropped on the description: its images already went into the text; attach the rest.
      if ((event.nativeEvent as DragEvent & Record<string, unknown>)[IMAGES_INLINED]) {
        files = files.filter(file => !(file.type.startsWith('image/') && file.type !== 'image/svg+xml'));
      }
      if (enabled && files.length) onFiles(files);
    },
  };
  return { dragging: depth > 0, handlers };
}

/** Covers the window it sits in (which must be positioned) while files are dragged over it. */
export function FileDropOverlay({ title, disabledTitle, enabled = true }: { title: string; disabledTitle?: string; enabled?: boolean }) {
  return <div aria-hidden="true" style={{
    position: 'absolute', inset: 8, zIndex: 50, pointerEvents: 'none', borderRadius: 10,
    border: `2px dashed ${enabled ? tokens.colors.primary[400] : tokens.colors.neutral[400]}`,
    background: enabled ? 'rgba(233, 242, 255, 0.94)' : 'rgba(250, 251, 252, 0.94)',
    display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 8, textAlign: 'center', padding: 24,
    color: enabled ? tokens.colors.primary[600] : tokens.colors.neutral[600], fontWeight: 600, fontSize: 'var(--text-body-lg)',
  }}>
    <Upload size={32} />
    {enabled ? title : (disabledTitle || title)}
    {enabled && <span style={{ fontWeight: 400, fontSize: 'var(--text-small)', color: tokens.colors.neutral[600] }}>{ATTACHMENT_RULES}</span>}
  </div>;
}
