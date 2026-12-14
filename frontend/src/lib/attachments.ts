/**
 * What a ticket accepts as an attachment: the same types and size the server checks
 * (backend ALLOWED_FILE_EXTENSIONS, MAX_FILE_SIZE). Checked in the browser first so a wrong
 * file says why at once, instead of failing after an upload.
 */

const EXTENSIONS = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg', 'pdf', 'md', 'markdown', 'txt', 'log', 'rtf',
  'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'csv', 'json', 'zip', 'html', 'htm'];

export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
/** For a file input's `accept`. */
export const ATTACHMENT_ACCEPT = EXTENSIONS.map(ext => `.${ext}`).join(',');
/** One line for hints and overlays. */
export const ATTACHMENT_RULES = 'Images, PDF, Word, Excel, PowerPoint, text, CSV, JSON, HTML or zip · up to 10 MB each';

export function isAllowedAttachment(file: File): boolean {
  const ext = file.name.toLowerCase().split('.').pop() || '';
  return EXTENSIONS.includes(ext) && file.size <= MAX_ATTACHMENT_BYTES;
}

/** The files that may be attached, and a message naming the ones that may not (null when all are fine). */
export function splitAttachments(files: File[]): { accepted: File[]; problem: string | null } {
  const accepted = files.filter(isAllowedAttachment);
  const rejected = files.filter(file => !accepted.includes(file));
  if (!rejected.length) return { accepted, problem: null };
  const names = rejected.slice(0, 3).map(file => file.name).join(', ') + (rejected.length > 3 ? `, and ${rejected.length - 3} more` : '');
  return { accepted, problem: `Can't attach ${names}. ${ATTACHMENT_RULES}.` };
}
