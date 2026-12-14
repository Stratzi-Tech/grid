import React from 'react';
import { RichEditor } from '../editor/RichEditor';
import type { InlineImageUpload } from '../editor/imagePaste';
import { FileAttachment } from './types';
import s from './CreateIssueFields.module.css';

interface DescriptionFieldProps {
  description: string;
  setDescription: React.Dispatch<React.SetStateAction<string>>;
  files: FileAttachment[];
  removeFile: (id: string) => void;
  projectId: number;
  type: string;
  onImagePaste?: InlineImageUpload;
  disabled?: boolean;
}

/** Rich-text description field with inline pasted-attachment previews. */
export function DescriptionField({
  description,
  setDescription,
  projectId,
  type,
  onImagePaste,
  disabled,
}: DescriptionFieldProps) {
  return (
    <section data-description-field className={s.descriptionSection}>
      <div className={s.sectionHeader}>
        <span className={s.label}>Description</span>
        <span className={s.hint}>Use / for formatting · @ to mention</span>
      </div>
      <RichEditor
        format="html"
            expandable
        variant="compact"
        editable={!disabled}
        onImagePaste={onImagePaste}
        mentionProjectId={projectId}
        minHeight={440}
        frameStyle={{ border: '1px solid #dfe4ec', borderRadius: 8, background: 'transparent' }}
        placeholder={
          type === 'bug'
            ? 'What happened? What did you expect? Add the steps to reproduce, then paste a screenshot.'
            : type === 'epic'
              ? 'Describe the goal, scope, and expected outcomes…'
              : 'Describe the work and expected outcome. Add any context your team needs…'
        }
        value={description}
        onChange={setDescription}
      />
      <p className={s.editorHint}>
        Paste screenshots with Ctrl+V or ⌘V. Images stay inline and also become attachments.
      </p>
    </section>
  );
}
