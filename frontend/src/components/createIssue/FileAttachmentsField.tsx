import React from 'react';
import { Upload, X } from 'lucide-react';
import { FileAttachment } from './types';
import s from './CreateIssueFields.module.css';
import compact from './AttachmentList.module.css';
import { standaloneAttachments } from '../editor/imagePaste';
import { ImagePreview } from '../editor/ImagePreview';

interface FileAttachmentsFieldProps {
  files: FileAttachment[];
  description: string;
  setFiles: React.Dispatch<React.SetStateAction<FileAttachment[]>>;
  fileInputRef: React.RefObject<HTMLInputElement | null>;
  acceptAttachments: (incoming: File[]) => File[];
  handleFileSelect: (e: React.ChangeEvent<HTMLInputElement>) => void;
  removeFile: (id: string) => void;
  getFileIcon: (file: File | Blob) => React.ReactNode;
}

/** File-attachment upload area with drag/drop, paste and the pending-file list. */
export function FileAttachmentsField({
  files,
  description,
  setFiles,
  fileInputRef,
  acceptAttachments,
  handleFileSelect,
  removeFile,
  getFileIcon,
}: FileAttachmentsFieldProps) {
  const [dragging, setDragging] = React.useState(false);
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
        <span className={s.hint}>Images, PDFs & HTML · Up to 10 MB each</span>
      </div>
      <button
        type="button"
        className={`${compact.addFiles} ${dragging ? compact.dragging : ''}`}
        onClick={() => fileInputRef.current?.click()}
        onDragOver={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => {
          event.preventDefault();
          setDragging(false);
          const validFiles = acceptAttachments(
            Array.from(event.dataTransfer.files),
          );
          const added: FileAttachment[] = validFiles.map((file) => {
            const id = `${Date.now()}-${Math.random()}`;
            const attachment: FileAttachment = { file, id, name: file.name };
            if (file.type.startsWith('image/')) {
              const reader = new FileReader();
              reader.onload = (event) =>
                setFiles((previous) =>
                  previous.map((value) =>
                    value.id === id
                      ? { ...value, preview: event.target?.result as string }
                      : value,
                  ),
                );
              reader.readAsDataURL(file);
            }
            return attachment;
          });
          setFiles((previous) => [...previous, ...added]);
        }}
      >
        <Upload size={14} />
        <span>Add files</span>
        <span className={compact.dropHint}>or drop here</span>
      </button>
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept="image/*,.pdf,.html,.htm"
        onChange={handleFileSelect}
        style={{ display: 'none' }}
        aria-label="Attach screenshots or PDFs"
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
