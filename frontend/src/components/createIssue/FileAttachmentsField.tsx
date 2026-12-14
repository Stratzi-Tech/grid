import React from 'react';
import { Upload, X } from 'lucide-react';
import { FileAttachment } from './types';
import s from './CreateIssueFields.module.css';
import compact from './AttachmentList.module.css';
import { standaloneAttachments } from '../editor/imagePaste';
import { ImagePreview } from '../editor/ImagePreview';
import { ATTACHMENT_ACCEPT, ATTACHMENT_RULES } from '../../lib/attachments';

interface FileAttachmentsFieldProps {
  files: FileAttachment[];
  description: string;
  fileInputRef: React.RefObject<HTMLInputElement | null>;
  handleFileSelect: (e: React.ChangeEvent<HTMLInputElement>) => void;
  removeFile: (id: string) => void;
  getFileIcon: (file: File | Blob) => React.ReactNode;
}

/** File-attachment picker and the pending-file list. Dropping works anywhere on the form (CreateIssueModal). */
export function FileAttachmentsField({
  files,
  description,
  fileInputRef,
  handleFileSelect,
  removeFile,
  getFileIcon,
}: FileAttachmentsFieldProps) {
  const [previewing, setPreviewing] = React.useState<FileAttachment | null>(null);
  const fileName = (attachment: FileAttachment) =>
    attachment.name || (attachment.file as File).name || 'Attachment';
  const listedFiles = standaloneAttachments(description, files, file => file.preview);
  return (
    <section className={s.attachments}>
      <div className={s.sectionHeader}>
        <span className={s.label}>
          Attachments{' '}
          {listedFiles.length > 0 && <span className={s.count}>{listedFiles.length}</span>}
        </span>
        <span className={s.hint}>{ATTACHMENT_RULES}</span>
      </div>
      <button
        type="button"
        className={compact.addFiles}
        onClick={() => fileInputRef.current?.click()}
      >
        <Upload size={14} />
        <span>Add files</span>
        <span className={compact.dropHint}>or drop anywhere on this form</span>
      </button>
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept={ATTACHMENT_ACCEPT}
        onChange={handleFileSelect}
        style={{ display: 'none' }}
        aria-label="Attach files"
      />
      {listedFiles.length > 0 && (
        <div className={compact.list}>
          {listedFiles.map((attachment) => (
            <div key={attachment.id} className={compact.row} title={`${fileName(attachment)} · ${Math.max(1, Math.round(attachment.file.size / 1024))} KB`}>
              {attachment.preview ? <button type="button" className={compact.thumbnail} onClick={() => setPreviewing(attachment)} aria-label={`Preview ${fileName(attachment)}`}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={attachment.preview} alt={fileName(attachment)} />
              </button> : <div className={compact.fileIcon}>{getFileIcon(attachment.file)}</div>}
              <div className={compact.fileInfo}>
                <span title={fileName(attachment)}>{fileName(attachment)}</span>
                <small>
                  {attachment.file.size >= 1024 * 1024
                    ? `${(attachment.file.size / (1024 * 1024)).toFixed(1)} MB`
                    : `${Math.max(1, Math.round(attachment.file.size / 1024))} KB`}
                </small>
              </div>
              <button
                type="button"
                className={compact.remove}
                onClick={() => removeFile(attachment.id)}
                aria-label={`Remove ${fileName(attachment)}`}
              >
                <X size={14} />
              </button>
            </div>
          ))}
        </div>
      )}
      {previewing?.preview && <ImagePreview src={previewing.preview} name={fileName(previewing)} onClose={() => setPreviewing(null)} />}
    </section>
  );
}
