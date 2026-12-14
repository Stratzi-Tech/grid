import React from 'react';
import { tokens } from '../../design-system/tokens';
import { RichEditor } from '../editor/RichEditor';
import { RichContent } from '../editor/RichContent';

export type DescriptionSaveState = 'saved' | 'dirty' | 'saving' | 'error';

interface DescriptionSectionProps {
  projectId: number;
  /** Changes with the ticket, so a different ticket gets a fresh editor. */
  ticketId: number;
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
 * The ticket description: a box with a formatting toolbar, edited right where it is. Click and
 * type, and it saves as you go. (The Save button in the header still saves every other field,
 * and anything of this still waiting.)
 */
export function DescriptionSection({
  projectId,
  ticketId,
  editDescription,
  setEditDescription,
  canEdit,
  saveState,
  onRetrySave,
}: DescriptionSectionProps) {
  return (
    <div style={{ marginBottom: 36 }} data-ticket-description>
      {canEdit ? (
        <>
          <RichEditor
            key={ticketId}
            format="html"
            variant="compact"
            editable
            value={editDescription}
            onChange={setEditDescription}
            mentionProjectId={projectId}
            minHeight={96}
            placeholder="Add a description…  Use @ to mention people, / for more formatting"
          />
          <div style={{ minHeight: 18, marginTop: 4, fontSize: 12, color: tokens.colors.neutral[500] }} aria-live="polite">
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
                    fontSize: 12,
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
        <RichContent value={editDescription} style={{ fontSize: 15, lineHeight: 1.65, color: tokens.colors.neutral[900] }} />
      ) : (
        <div style={{ fontSize: 15, color: tokens.colors.neutral[500] }}>No description</div>
      )}
    </div>
  );
}
