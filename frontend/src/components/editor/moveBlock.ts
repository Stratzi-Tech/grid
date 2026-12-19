import { Extension } from '@tiptap/core';
import type { Editor } from '@tiptap/core';

/** Move the list item, or else the top-level block, the cursor is in past its neighbour. */
export function moveBlock(editor: Editor, direction: 'up' | 'down'): boolean {
  const { state, view } = editor;
  const { $from, $to } = state.selection;
  let depth = 1;
  for (let d = $from.depth; d > 0; d--) {
    if (['listItem', 'taskItem'].includes($from.node(d).type.name)) { depth = d; break; }
  }
  const parentDepth = depth - 1;
  const parent = $from.node(parentDepth);
  const first = $from.index(parentDepth);
  const last = $to.depth >= parentDepth && $to.node(parentDepth) === parent ? Math.max(first, $to.indexAfter(parentDepth) - 1) : first;
  const start = $from.posAtIndex(first, parentDepth);
  const end = $from.posAtIndex(last + 1, parentDepth);
  // Moving the neighbour to the other side leaves the cursor exactly where it was in its text.
  const neighbour = parent.maybeChild(direction === 'up' ? first - 1 : last + 1);
  if (neighbour) {
    const tr = state.tr;
    if (direction === 'up') tr.delete(start - neighbour.nodeSize, start).insert(end - neighbour.nodeSize, neighbour);
    else tr.delete(end, end + neighbour.nodeSize).insert(start, neighbour);
    view.dispatch(tr.scrollIntoView());
  }
  return true;
}

/** Alt+Shift+Up / Down: the keyboard's version of the drag handle. */
export const MoveBlock = Extension.create({
  name: 'moveBlock',
  addKeyboardShortcuts() {
    return {
      'Alt-Shift-ArrowUp': () => moveBlock(this.editor, 'up'),
      'Alt-Shift-ArrowDown': () => moveBlock(this.editor, 'down'),
    };
  },
});
