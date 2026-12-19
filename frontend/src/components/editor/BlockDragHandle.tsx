'use client';

import { DragHandle } from '@tiptap/extension-drag-handle-react';
import type { Editor } from '@tiptap/core';
import { GripVertical } from 'lucide-react';

const POSITION = { placement: 'left-start' as const, strategy: 'absolute' as const };

/** The grip beside the block under the pointer. Loaded on demand: desktop editing only. */
export default function BlockDragHandle({ editor }: { editor: Editor }) {
  return (
    <DragHandle editor={editor} className="rich-drag-handle" computePositionConfig={POSITION}>
      <span role="img" aria-label="Drag to move this block" title="Drag to move. Or press Alt+Shift+Up or Down.">
        <GripVertical size={14} aria-hidden />
      </span>
    </DragHandle>
  );
}
