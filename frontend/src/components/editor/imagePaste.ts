import type { Editor } from '@tiptap/core';

export interface InlineImageResult { src: string; alt?: string; attachmentId?: string }
export type InlineImageUpload = (file: File) => Promise<InlineImageResult>;
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const PLACEHOLDER = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="360" height="100"><rect width="100%" height="100%" fill="#f1f4f8"/><text x="20" y="54" fill="#7a869a" font-family="sans-serif" font-size="13">Adding image…</text></svg>');

async function sourceFile(source: string): Promise<File> {
  const url = new URL(source, window.location.href);
  if (!['data:', 'blob:', 'http:', 'https:'].includes(url.protocol)) throw new Error('This pasted image source is not supported. Paste the screenshot itself instead.');
  const response = await fetch(url, { credentials: url.hostname === window.location.hostname ? 'include' : 'omit', signal: AbortSignal.timeout(20000) });
  if (!response.ok) throw new Error('Could not read the pasted image. Copy the screenshot itself and try again.');
  const blob = await response.blob();
  if (!blob.type.startsWith('image/')) throw new Error('The pasted content is not an image.');
  const extension = blob.type.split('/')[1]?.replace('svg+xml','svg').replace('jpeg','jpg') || 'png';
  return new File([blob], `screenshot-${Date.now()}.${extension}`, { type: blob.type });
}

/** Set on a drop whose images went into the text, so the ticket's own drop handler attaches only the rest. */
export const IMAGES_INLINED = 'gridImagesInlined';

/** Images dropped on the text go in where they were dropped, like a pasted screenshot. Other files are left to the ticket. */
export function dropInlineImages(editor: Editor, event: DragEvent, upload: InlineImageUpload, onError: (message: string) => void): boolean {
  const files = Array.from(event.dataTransfer?.files || []).filter(file => file.type.startsWith('image/') && file.type !== 'image/svg+xml');
  if (!files.length) return false;
  event.preventDefault();
  const at = editor.view.posAtCoords({ left: event.clientX, top: event.clientY });
  if (at) editor.commands.setTextSelection(at.pos);
  (event as DragEvent & Record<string, unknown>)[IMAGES_INLINED] = true;
  insertInlineImages(editor, files, '', upload, onError);
  return true;
}

/** Insert at the cursor first, then replace each placeholder with its stored attachment URL. */
export function pasteInlineImages(editor: Editor, event: ClipboardEvent, upload: InlineImageUpload, onError: (message: string) => void): boolean {
  const clipboard = event.clipboardData;
  if (!clipboard) return false;
  const files = Array.from(clipboard.files).filter(file => file.type.startsWith('image/'));
  const html = clipboard.getData('text/html');
  if (!files.length && !/<img\b/i.test(html)) return false;
  event.preventDefault(); event.stopPropagation();
  insertInlineImages(editor, files, html, upload, onError);
  return true;
}

function insertInlineImages(editor: Editor, files: File[], html: string, upload: InlineImageUpload, onError: (message: string) => void) {
  const document = new DOMParser().parseFromString(html || '<p></p>', 'text/html');
  const nodes = Array.from(document.querySelectorAll('img'));
  if (!nodes.length) files.forEach(() => document.body.append(document.createElement('img')));
  const images = Array.from(document.querySelectorAll('img'));
  const tasks = new Map<string, { token: string; file: Promise<File>; preview?: string }>();
  images.forEach((image, index) => {
    const source = image.getAttribute('src') || `clipboard-file-${index}`;
    let task = tasks.get(source);
    if (!task) {
      const file = files[index];
      const preview = file ? URL.createObjectURL(file) : undefined;
      task = { token: crypto.randomUUID(), file: file ? Promise.resolve(file) : sourceFile(source), preview };
      tasks.set(source, task);
    }
    image.setAttribute('src', task.preview || PLACEHOLDER);
    image.setAttribute('data-upload-token', task.token);
    if (!image.alt) image.alt = files[index]?.name || 'Pasted screenshot';
    image.removeAttribute('srcset');
  });
  editor.chain().focus().insertContent(document.body.innerHTML).run();
  tasks.forEach(async task => {
    try {
      const file = await task.file;
      if (file.size > MAX_IMAGE_BYTES) throw new Error('That image is larger than 10 MB.');
      const stored = await upload(file);
      if (editor.isDestroyed) return;
      const transaction = editor.state.tr;
      editor.state.doc.descendants((node, position) => {
        if (node.type.name === 'embeddedImage' && node.attrs.uploadToken === task.token) {
          transaction.setNodeMarkup(position, undefined, { ...node.attrs, src: stored.src, alt: node.attrs.alt || stored.alt, attachmentId: stored.attachmentId || null, uploadToken: null });
        }
      });
      editor.view.dispatch(transaction);
    } catch (error) {
      if (!editor.isDestroyed) {
        const positions: {position:number;size:number}[] = [];
        editor.state.doc.descendants((node, position) => { if (node.attrs.uploadToken === task.token) positions.push({position,size:node.nodeSize}); });
        const transaction = editor.state.tr;
        positions.reverse().forEach(value => transaction.delete(value.position,value.position+value.size));
        editor.view.dispatch(transaction);
        onError(error instanceof Error ? error.message : 'Could not add this image. Please try again.');
      }
    } finally { if (task.preview) URL.revokeObjectURL(task.preview); }
  });
}

export function hasPendingImages(html: string): boolean {
  return /data-upload-token=/i.test(html);
}

/** Avoid ever persisting browser-only preview URLs as saved ticket content. */
export function persistentDescription(html: string, uploaded: Map<string, string>, omitPending = false): string {
  if (!/<img\b/i.test(html)) return html;
  const document = new DOMParser().parseFromString(html, 'text/html');
  document.querySelectorAll('img').forEach(image => {
    const localId = image.getAttribute('data-attachment-id');
    const replacement = localId && uploaded.get(localId);
    if (replacement) image.setAttribute('src',replacement);
    else if (omitPending && /^(blob:|data:)/i.test(image.getAttribute('src') || '')) image.remove();
    image.removeAttribute('data-upload-token');
  });
  return document.body.innerHTML;
}

/** Hide files already displayed in the description without removing their data. */
export function standaloneAttachments<T extends { id: string | number }>(
  html: string, files: T[], source: (file: T) => string | undefined,
): T[] {
  if (typeof DOMParser === 'undefined' || !html.includes('<img')) return files;
  const document = new DOMParser().parseFromString(html, 'text/html');
  const images = Array.from(document.querySelectorAll('img'));
  const ids = new Set(images.map(image => image.getAttribute('data-attachment-id')).filter(Boolean));
  const canonicalSource = (value: string) => {
    try { const url = new URL(value, window.location.href); return `${url.origin}${url.pathname}`; }
    catch { return value; }
  };
  const sources = new Set(images.map(image => canonicalSource(image.getAttribute('src') || '')));
  return files.filter(file => {
    const src = source(file);
    return !ids.has(String(file.id)) && !(src && sources.has(canonicalSource(src)));
  });
}
