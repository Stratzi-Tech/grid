import type { Editor } from '@tiptap/core';
import { Selection } from '@tiptap/pm/state';
import { splitAttachments } from '../../lib/attachments';

/** Stores a dropped or pasted file where the editor's content belongs, and says where to fetch it. */
export type InlineFileUpload = (file: File) => Promise<{ href: string; name: string }>;

export interface FileUploadStatus {
  id: string;
  name: string;
  size: number;
}

/** True for the pictures `imagePaste` puts in the text; every other file becomes a link. */
export function isInlineImage(file: File): boolean {
  return file.type.startsWith('image/') && file.type !== 'image/svg+xml';
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Put a link to the file at `at`, or after the code block there (code can't hold links). */
function insertFileLink(editor: Editor, at: number, href: string, name: string) {
  const { doc } = editor.state;
  const $at = Selection.near(doc.resolve(Math.min(at, doc.content.size)), -1).$from;
  const link = [
    { type: 'text', text: name, marks: [{ type: 'link', attrs: { href } }] },
    { type: 'text', text: ' ' }, // so what is typed next isn't part of the link
  ];
  if ($at.parent.type.spec.code) editor.commands.insertContentAt($at.after(), { type: 'paragraph', content: link });
  else {
    // Dropped mid-word: keep the link apart from the word before it.
    if (/\S$/.test($at.parent.textBetween(0, $at.parentOffset))) link.unshift({ type: 'text', text: ' ' });
    editor.commands.insertContentAt($at.pos, link);
  }
}

/**
 * Upload files and link each one where it was dropped. The text can be edited meanwhile: the
 * spot is carried along with the edits.
 */
export async function insertFiles(
  editor: Editor,
  files: File[],
  at: number,
  upload: InlineFileUpload,
  { onStart, onEnd, onError }: {
    onStart: (status: FileUploadStatus) => void;
    onEnd: (id: string) => void;
    onError: (message: string) => void;
  },
) {
  const { accepted, problem } = splitAttachments(files);
  if (problem) onError(problem);
  let position = at;
  const follow = ({ transaction }: { transaction: { mapping: { map: (pos: number) => number } } }) => {
    position = transaction.mapping.map(position);
  };
  editor.on('transaction', follow);
  const uploads = accepted.map((file) => ({ file, status: { id: crypto.randomUUID(), name: file.name, size: file.size } }));
  uploads.forEach(({ status }) => onStart(status));
  // One at a time, so the links keep the order the files were dropped in.
  for (const { file, status } of uploads) {
    try {
      const stored = await upload(file);
      if (!editor.isDestroyed) insertFileLink(editor, position, stored.href, stored.name);
    } catch (error) {
      onError(error instanceof Error ? error.message : `Could not upload ${file.name}. Please try again.`);
    } finally {
      onEnd(status.id);
    }
  }
  editor.off('transaction', follow);
}
