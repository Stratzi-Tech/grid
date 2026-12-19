import { useCallback, useEffect, useRef, useState } from 'react';
import { apiErrorMessage } from '../lib/api/client';
import { ticketFileUrl, ticketsAPI } from '../lib/api/tickets';
import type { InlineFileUpload } from './editor/fileUpload';
import type { InlineImageUpload } from './editor/imagePaste';

/**
 * Pictures and documents put into one comment being written. They are stored on the ticket as
 * soon as they are added, so the comment only holds links; `settle` deletes the ones the
 * comment ended up without, and closing the ticket mid-comment deletes them all. (Once a
 * comment is saved, the server looks after its files.)
 * Closing the browser tab mid-comment leaves them to the server, which sweeps them up later.
 */
export function useCommentUploads(projectId: number, ticketId: number) {
  // Replaced when the draft ends, so an upload that finishes late knows nobody is waiting for it.
  const draft = useRef(new Set<number>());
  const [pending, setPending] = useState(0);

  const remove = useCallback((id: number) => {
    ticketsAPI.deleteFile(projectId, ticketId, id).catch((err) => console.error('Could not delete an unused comment file:', err));
  }, [projectId, ticketId]);

  const store = async (file: File) => {
    const mine = draft.current;
    setPending((n) => n + 1);
    try {
      const data = new FormData();
      data.append('files', file, file.name || `screenshot-${Date.now()}.png`);
      // Silent: the editor shows the error beside the text.
      const saved = (await ticketsAPI.uploadFiles(projectId, ticketId, data, { forComment: true, silent: true })).files[0];
      if (draft.current === mine) mine.add(saved.id);
      else remove(saved.id);
      return saved;
    } catch (err) {
      throw new Error(apiErrorMessage(err, `Could not upload ${file.name}. Please try again.`));
    } finally {
      setPending((n) => n - 1);
    }
  };

  const onImagePaste: InlineImageUpload = async (file) => {
    const saved = await store(file);
    return { src: ticketFileUrl(projectId, ticketId, saved.id, true), alt: saved.filename, attachmentId: String(saved.id) };
  };
  const onFileUpload: InlineFileUpload = async (file) => {
    const saved = await store(file);
    return { href: ticketFileUrl(projectId, ticketId, saved.id), name: saved.filename };
  };

  /** The comment was saved as `html`, or given up on (''): delete what it doesn't use. */
  const settle = useCallback((html: string) => {
    const ids = draft.current;
    draft.current = new Set();
    ids.forEach((id) => { if (!html.includes(`/tickets/${ticketId}/files/${id}/download`)) remove(id); });
  }, [remove, ticketId]);

  useEffect(() => () => settle(''), [settle]);

  return { uploading: pending > 0, settle, editorProps: { onImagePaste, onFileUpload } };
}
