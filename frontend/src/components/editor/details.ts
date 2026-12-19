import type { Editor } from '@tiptap/core';
import { Details, DetailsContent, DetailsSummary } from '@tiptap/extension-details';

/** Collapsible sections, saved as plain <details>/<summary>. HTML only: Markdown can't hold them. */
export const detailsExtensions = [
  Details.configure({
    renderToggleButton: ({ element, isOpen }) => {
      element.setAttribute('aria-label', isOpen ? 'Collapse section' : 'Expand section');
      element.setAttribute('aria-expanded', String(isOpen));
    },
  }),
  DetailsSummary.extend({
    priority: 110, // before Details' own Enter, which always adds a line
    addKeyboardShortcuts() {
      return {
        // Enter in the title goes to the section's empty first line when there is one.
        Enter: () => {
          const { state, view } = this.editor;
          const { $head } = state.selection;
          if ($head.parent.type.name !== this.name) return false;
          const contentPos = $head.after();
          const first = state.doc.nodeAt(contentPos)?.firstChild;
          const closed = (view.nodeDOM(contentPos) as HTMLElement | null)?.hidden;
          if (closed || first?.type.name !== 'paragraph' || first.content.size) return false;
          return this.editor.commands.setTextSelection(contentPos + 2);
        },
      };
    },
  }),
  DetailsContent,
];

/** Wrap the current block in a collapsible section, open, with the cursor in its title; or unwrap it. */
export function toggleDetails(editor: Editor) {
  if (editor.isActive('details')) {
    editor.chain().focus().unsetDetails().run();
    return;
  }
  if (!editor.chain().focus().setDetails().run()) return;
  // New sections start closed; open this one so its text can be written straight away.
  const { node } = editor.view.domAtPos(editor.state.selection.from);
  const element = node instanceof Element ? node : node.parentElement;
  const section = element?.closest('[data-type="details"]');
  if (section && !section.classList.contains('is-open')) section.querySelector<HTMLButtonElement>(':scope > button')?.click();
}

