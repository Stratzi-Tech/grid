import { useEffect, useRef } from 'react';

const CLEANUP_DELAY_MS = 1500;

function attachmentIdsIn(html: string): Set<string> {
  if (typeof DOMParser === 'undefined' || !html.includes('data-attachment-id')) return new Set();
  const document = new DOMParser().parseFromString(html, 'text/html');
  return new Set(Array.from(document.querySelectorAll('[data-attachment-id]')).map(node => node.getAttribute('data-attachment-id') || ''));
}

/**
 * Files uploaded by pasting into the description exist only to be shown there. When the user
 * removes one from the text, `onOrphan` is told so the file does not turn up under Attachments.
 * Only files uploaded through the returned `track` are ever reported, never older attachments,
 * and `isInline` lets the Attachments list hide them so they never appear there at all.
 */
export function useInlineImageCleanup(description: string, onOrphan: (attachmentId: string) => void): {
  track: (attachmentId: string) => void;
  /** True for a file uploaded by pasting into the description; those never belong in the Attachments list. */
  isInline: (attachmentId: string) => boolean;
} {
  const tracked = useRef(new Set<string>());
  const seen = useRef(new Set<string>());
  const orphan = useRef(onOrphan);
  orphan.current = onOrphan;
  useEffect(() => {
    // Wait a moment before deleting so a quick undo of the removal still finds its file.
    const present = attachmentIdsIn(description);
    present.forEach(id => { if (tracked.current.has(id)) seen.current.add(id); });
    const gone = Array.from(seen.current).filter(id => !present.has(id));
    if (!gone.length) return;
    const timer = setTimeout(() => {
      gone.forEach(id => { seen.current.delete(id); tracked.current.delete(id); orphan.current(id); });
    }, CLEANUP_DELAY_MS);
    return () => clearTimeout(timer);
  }, [description]);
  return {
    track: attachmentId => { tracked.current.add(attachmentId); },
    isInline: attachmentId => tracked.current.has(attachmentId),
  };
}
