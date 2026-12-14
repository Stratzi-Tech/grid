import React from 'react';
import { tokens } from '../../design-system/tokens';
import { RichEditor } from '../editor/RichEditor';
import type { InlineImageUpload } from '../editor/imagePaste';
import { useIsMobile } from '../../hooks/useIsMobile';

export type DescriptionSaveState = 'saved' | 'dirty' | 'saving' | 'error';

interface DescriptionSectionProps {
  projectId: number;
  onImagePaste?: InlineImageUpload;
  /** Changes with the ticket, so a different ticket gets a fresh editor. */
  ticketId: number;
  /** Ticket key (e.g. GRID-12), shown in the expanded view. */
  ticketKey?: string;
  editDescription: string;
  setEditDescription: React.Dispatch<React.SetStateAction<string>>;
  canEdit: boolean;
  saveState: DescriptionSaveState;
  onRetrySave: () => void;
}

const STATUS_TEXT: Record<Exclude<DescriptionSaveState, 'error'>, string> = {
  saved: 'Saved',
  dirty: 'Unsaved changes',
  saving: 'Saving…',
};

/**
 * The ticket description is a spacious document canvas. Click and
 * type, and it saves as you go. (The Save button in the header still saves every other field,
 * and anything of this still waiting.)
 */
export function DescriptionSection({
  projectId,
  ticketId,
  ticketKey,
  editDescription,
  setEditDescription,
  canEdit,
  saveState,
  onRetrySave,
  onImagePaste,
}: DescriptionSectionProps) {
  // Phones: a shorter empty editor, so the rest of the ticket isn't pushed off screen.
  const minHeight = useIsMobile() ? 160 : 360;
  return (
    <div style={{ marginBottom: 36 }} data-ticket-description>
      {canEdit ? (
        <>
          <RichEditor
            key={ticketId}
            format="html"
            expandable
            expandedLabel={ticketKey}
            variant="compact"
            editable
            value={editDescription}
            onChange={setEditDescription}
            onImagePaste={onImagePaste}
            mentionProjectId={projectId}
            minHeight={minHeight}
            frameStyle={{ border: '1px solid #dfe4ec', borderRadius: 8, background: 'transparent' }}
            placeholder="Add a description…  Use @ to mention people, / for more formatting"
          />
          <div style={{ minHeight: 18, marginTop: 4, fontSize: 'var(--text-small)', color: tokens.colors.neutral[500] }} aria-live="polite">
            {saveState === 'error' ? (
              <span style={{ color: tokens.colors.error[600] }}>
                Couldn’t save the description.{' '}
                <button
                  type="button"
                  onClick={onRetrySave}
                  style={{
                    background: 'none',
                    border: 'none',
                    padding: 0,
                    cursor: 'pointer',
                    color: tokens.colors.primary[600],
                    fontSize: 'var(--text-small)',
                    fontFamily: 'inherit',
                    textDecoration: 'underline',
                  }}
                >
                  Retry
                </button>
              </span>
            ) : saveState === 'saved' ? null : (
              STATUS_TEXT[saveState]
            )}
          </div>
        </>
      ) : editDescription ? (
        <RichEditor key={ticketId} format="html" variant="compact" editable={false} expandable expandedLabel={ticketKey} value={editDescription} minHeight={minHeight} />
      ) : (
        <div style={{ fontSize: 'var(--text-body-lg)', color: tokens.colors.neutral[500] }}>No description</div>
      )}
    </div>
  );
}
