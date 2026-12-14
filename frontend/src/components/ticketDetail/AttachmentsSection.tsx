import React, { useState } from 'react';
import { standaloneAttachments } from '../editor/imagePaste';
import { ImagePreview } from '../editor/ImagePreview';
import { Camera, Upload, Download, X } from 'lucide-react';
import { tokens } from '../../design-system/tokens';
import { ButtonCore } from '../ui';
import { TicketFile } from '../../lib/api/tickets';
import compact from '../createIssue/AttachmentList.module.css';
import { getFileVisual } from './utils';

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000';

interface AttachmentsSectionProps {
  files: TicketFile[];
  description: string;
  projectId: number;
  ticketId: number;
  isAdmin: boolean;
  isMember: boolean;
  uploading: boolean;
  uploadingScreenshot: boolean;
  fileInputRef: React.RefObject<HTMLInputElement | null>;
  handleFileSelect: (e: React.ChangeEvent<HTMLInputElement>) => void;
  handleDeleteFile: (fileId: number) => void;
}

/** Shared compact tiles; inline images remain in the description only. */
export function AttachmentsSection({ files, description, projectId, ticketId, isAdmin, isMember, uploading, uploadingScreenshot, fileInputRef, handleFileSelect, handleDeleteFile }: AttachmentsSectionProps) {
  const [previewing, setPreviewing] = useState<{ src: string; name: string } | null>(null);
  const fileUrl = (id: number) => `${API_URL}/projects/${projectId}/tickets/${ticketId}/files/${id}/download`;
  const listedFiles = standaloneAttachments(description, files, file => fileUrl(file.id));
  return (
    <section style={{ marginBottom: 24 }} aria-label="Attachments">
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 8 }}>
        <h4 style={{ margin: 0, fontSize: 'var(--text-body)', fontWeight: 600, color: tokens.colors.neutral[700] }}>Attachments ({listedFiles.length})</h4>
        {(isAdmin || isMember) && (
          <ButtonCore variant="secondary" size="sm" onClick={() => fileInputRef.current?.click()} disabled={uploading} leftIcon={<Upload size={14} />}>
            {uploading ? 'Uploading…' : 'Add files'}
          </ButtonCore>
        )}
      </div>
      {uploadingScreenshot && <p style={{ fontSize: 'var(--text-caption)', color: tokens.colors.primary[600], display: 'flex', alignItems: 'center', gap: 4 }}><Camera size={12} /> Uploading screenshot…</p>}
      <input ref={fileInputRef} type="file" multiple accept=".png,.jpg,.jpeg,.gif,.webp,.bmp,.svg,.pdf,.md,.markdown,.txt,.log,.rtf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.csv,.json,.zip,.html,.htm" onChange={handleFileSelect} style={{ display: 'none' }} aria-label="Attach files to ticket" />
      {listedFiles.length > 0 && (
        <div className={compact.list}>
          {listedFiles.map(file => {
            const url = fileUrl(file.id);
            const viewUrl = `${url}?inline=1`;
            const isImage = file.file_type?.startsWith('image/') || /\.(png|jpe?g|gif|webp|bmp|svg)$/i.test(file.filename);
            const { Icon: FileIcon, color } = getFileVisual(file.filename, file.file_type);
            const open = () => {
              if (isImage) setPreviewing({ src: viewUrl, name: file.filename });
              else window.open(viewUrl, '_blank', 'noopener,noreferrer');
            };
            return (
              <div key={file.id} className={compact.row} title={`${file.filename} · ${(file.file_size / 1024).toFixed(1)} KB`}>
                <button type="button" className={compact.thumbnail} onClick={open} aria-label={`Preview ${file.filename}`}>
                  {isImage ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={viewUrl} alt={file.filename} />
                  ) : <FileIcon size={24} color={color} />}
                </button>
                <div className={compact.fileInfo}><span>{file.filename}</span></div>
                <a className={compact.download} href={url} download title={`Download ${file.filename}`} aria-label={`Download ${file.filename}`}><Download size={12} /></a>
                {(isAdmin || isMember) && <button type="button" className={compact.remove} onClick={() => handleDeleteFile(file.id)} aria-label={`Remove ${file.filename}`} title="Remove attachment"><X size={12} /></button>}
              </div>
            );
          })}
        </div>
      )}
      {previewing && <ImagePreview src={previewing.src} name={previewing.name} onClose={() => setPreviewing(null)} />}
    </section>
  );
}
