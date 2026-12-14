import { Node, mergeAttributes } from '@tiptap/core';

/** Keep embedded photos when HTML ticket descriptions are loaded or edited. */
export const EmbeddedImage = Node.create({
  name: 'embeddedImage',
  group: 'block',
  atom: true,
  draggable: true,
  addAttributes() {
    return {
      attachmentId: { default: null, parseHTML: element => element.getAttribute('data-attachment-id'), renderHTML: attrs => attrs.attachmentId ? { 'data-attachment-id': attrs.attachmentId } : {} },
      uploadToken: { default: null, parseHTML: element => element.getAttribute('data-upload-token'), renderHTML: attrs => attrs.uploadToken ? { 'data-upload-token': attrs.uploadToken } : {} },
      src: { default: null }, alt: { default: null }, title: { default: null }, width: { default: null }, height: { default: null } };
  },
  parseHTML() { return [{ tag: 'img[src]' }]; },
  renderHTML({ HTMLAttributes }) { return ['img', mergeAttributes(HTMLAttributes)]; },
});
