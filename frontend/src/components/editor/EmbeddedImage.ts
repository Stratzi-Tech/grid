import { Node, mergeAttributes } from '@tiptap/core';
import { Plugin } from '@tiptap/pm/state';

const MIN_WIDTH = 48;
const ALIGNS = [['left', 'Wrap text on the right'], ['none', 'In line with text'], ['right', 'Wrap text on the left']] as const;

/**
 * Keep embedded photos when HTML ticket descriptions are loaded or edited.
 * Drag the corner to resize; the left/right buttons float the image so text wraps around it
 * (width and data-align are plain attributes, so they survive saving and sanitizing).
 */
export const EmbeddedImage = Node.create({
  name: 'embeddedImage',
  group: 'inline',
  inline: true,
  atom: true,
  draggable: true,
  addAttributes() {
    return {
      attachmentId: { default: null, parseHTML: element => element.getAttribute('data-attachment-id'), renderHTML: attrs => attrs.attachmentId ? { 'data-attachment-id': attrs.attachmentId } : {} },
      uploadToken: { default: null, parseHTML: element => element.getAttribute('data-upload-token'), renderHTML: attrs => attrs.uploadToken ? { 'data-upload-token': attrs.uploadToken } : {} },
      align: { default: 'none', parseHTML: element => element.getAttribute('data-align') || 'none', renderHTML: attrs => attrs.align && attrs.align !== 'none' ? { 'data-align': attrs.align } : {} },
      src: { default: null }, alt: { default: null }, title: { default: null }, width: { default: null }, height: { default: null } };
  },
  addProseMirrorPlugins() {
    // Select All (or any range across them) highlights images too; the browser only paints text.
    // Toggled straight on the node views: decoration classes don't reach custom node views reliably.
    return [new Plugin({
      view: () => ({
        update: view => {
          const { from, to, empty } = view.state.selection;
          view.state.doc.descendants((n, pos) => {
            if (n.type.name !== 'embeddedImage') return;
            const el = view.nodeDOM(pos);
            if (el instanceof HTMLElement) el.classList.toggle('in-selection', !empty && pos >= from && pos + n.nodeSize <= to);
          });
        },
      }),
    })];
  },
  parseHTML() { return [{ tag: 'img[src]' }]; },
  renderHTML({ HTMLAttributes }) { return ['img', mergeAttributes(HTMLAttributes)]; },
  addNodeView() {
    return ({ node: initial, editor, getPos }) => {
      let node = initial;
      const dom = document.createElement('span');
      dom.className = 'rich-image-frame';
      const img = document.createElement('img');
      img.draggable = false;
      // A long description can hold dozens of screenshots: fetch each only as it nears the
      // screen, and decode off the main thread so the text shows first.
      img.loading = 'lazy';
      img.decoding = 'async';
      const handle = document.createElement('span');
      handle.className = 'rich-image-handle';
      handle.title = 'Drag to resize';
      const bar = document.createElement('span');
      bar.className = 'rich-image-bar';
      const buttons = ALIGNS.map(([value, label]) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.title = label;
        b.setAttribute('aria-label', label);
        b.dataset.align = value;
        b.addEventListener('mousedown', e => e.preventDefault());
        b.addEventListener('click', () => setAttrs({ align: value }));
        bar.append(b);
        return b;
      });
      dom.append(img, handle, bar);

      const setAttrs = (attrs: Record<string, unknown>) => {
        const pos = getPos();
        if (typeof pos !== 'number') return;
        editor.view.dispatch(editor.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, ...attrs }));
      };
      const paint = () => {
        const { src, alt, title, width, uploadToken, align } = node.attrs;
        img.src = src || '';
        img.alt = alt || '';
        title ? img.setAttribute('title', title) : img.removeAttribute('title');
        width ? img.setAttribute('width', String(width)) : img.removeAttribute('width');
        uploadToken ? img.setAttribute('data-upload-token', uploadToken) : img.removeAttribute('data-upload-token');
        dom.dataset.align = align || 'none';
        buttons.forEach(b => b.classList.toggle('is-active', b.dataset.align === (align || 'none')));
      };
      paint();

      handle.addEventListener('mousedown', event => {
        event.preventDefault();
        event.stopPropagation();
        const startX = event.clientX;
        const startWidth = img.getBoundingClientRect().width;
        const max = (dom.parentElement?.clientWidth ?? 2000);
        const move = (e: MouseEvent) => {
          const next = Math.round(Math.min(max, Math.max(MIN_WIDTH, startWidth + e.clientX - startX)));
          img.setAttribute('width', String(next));
        };
        const up = () => {
          document.removeEventListener('mousemove', move);
          document.removeEventListener('mouseup', up);
          setAttrs({ width: Number(img.getAttribute('width')) || null });
        };
        document.addEventListener('mousemove', move);
        document.addEventListener('mouseup', up);
      });

      return {
        dom,
        update(updated) {
          if (updated.type !== node.type) return false;
          node = updated;
          paint();
          return true;
        },
        selectNode() { dom.classList.add('is-selected'); },
        deselectNode() { dom.classList.remove('is-selected'); },
        stopEvent: event => event.target === handle || bar.contains(event.target as globalThis.Node),
        ignoreMutation: () => true,
      };
    };
  },
});
