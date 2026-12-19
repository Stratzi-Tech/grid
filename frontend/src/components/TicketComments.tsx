'use client';

import React, { useState, useEffect } from 'react';
import { MessageSquare, Send, Edit2, Trash2, X, Check } from 'lucide-react';
import { apiErrorMessage } from '../lib/api/client';
import { ticketsAPI, TicketComment } from '../lib/api/tickets';
import { tokens } from '../design-system/tokens';
import { useAuth } from '../hooks/useAuth';
import { RichEditor } from './editor/RichEditor';
import { RichContent } from './editor/RichContent';
import { isRichEmpty } from './editor/richText';
import { ButtonCore } from './ui';
import { useIsMobile } from '../hooks/useIsMobile';
import { useCommentUploads } from './useCommentUploads';

const UPLOADING_HINT = 'Wait for the upload to finish';

interface TicketCommentsProps {
  projectId: number;
  ticketId: number;
  onCommentAdded?: () => void;
  /** Bump to re-fetch when a comment was added from outside this component (e.g. the status-move evidence prompt). */
  refreshKey?: number;
}

export default function TicketComments({ projectId, ticketId, onCommentAdded, refreshKey = 0 }: TicketCommentsProps) {
  const { user } = useAuth();
  const isMobile = useIsMobile();
  const [comments, setComments] = useState<TicketComment[]>([]);
  const [newComment, setNewComment] = useState('');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editingCommentId, setEditingCommentId] = useState<number | null>(null);
  const [editContent, setEditContent] = useState('');
  const newUploads = useCommentUploads(projectId, ticketId);
  const editUploads = useCommentUploads(projectId, ticketId);

  useEffect(() => {
    // The first load shows the spinner; refreshKey-driven reloads are silent so the list doesn't flash.
    loadComments(refreshKey === 0);
  }, [projectId, ticketId, refreshKey]);

  useEffect(() => {
    let active = true;
    const refresh = (event: Event) => {
      const detail = (event as CustomEvent<{ projectId: number; ticketId: number }>).detail;
      if (detail?.projectId !== projectId || detail?.ticketId !== ticketId) return;
      ticketsAPI.getComments(projectId, ticketId).then(value => { if (active) setComments(value); }).catch(() => {});
    };
    window.addEventListener('agent-handoff-updated', refresh);
    return () => { active = false; window.removeEventListener('agent-handoff-updated', refresh); };
  }, [projectId, ticketId]);

  const loadComments = async (showSpinner = true) => {
    try {
      if (showSpinner) setLoading(true);
      setError(null);
      const fetchedComments = await ticketsAPI.getComments(projectId, ticketId);
      setComments(fetchedComments);
    } catch (err) {
      console.error('Failed to load comments:', err);
      setError(apiErrorMessage(err, 'Failed to load comments'));
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isRichEmpty(newComment) || submitting || newUploads.uploading) return;

    try {
      setSubmitting(true);
      setError(null);
      const comment = await ticketsAPI.addComment(projectId, ticketId, newComment.trim());
      setComments(prev => [...prev, comment]);
      newUploads.settle(comment.content);
      setNewComment('');
      if (onCommentAdded) {
        onCommentAdded();
      }
    } catch (err) {
      console.error('Failed to add comment:', err);
      setError(apiErrorMessage(err, 'Failed to add comment. Please try again.'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleEditClick = (comment: TicketComment) => {
    editUploads.settle(''); // another comment's unsaved edit ends here
    setEditingCommentId(comment.id);
    setEditContent(comment.content);
  };

  const handleCancelEdit = () => {
    editUploads.settle('');
    setEditingCommentId(null);
    setEditContent('');
  };

  const handleSaveEdit = async (commentId: number) => {
    if (isRichEmpty(editContent) || editUploads.uploading) return;

    try {
      setError(null);
      const updatedComment = await ticketsAPI.updateComment(projectId, ticketId, commentId, editContent.trim());
      setComments(prev => prev.map(c => c.id === commentId ? updatedComment : c));
      editUploads.settle(updatedComment.content);
      setEditingCommentId(null);
      setEditContent('');
    } catch (err) {
      console.error('Failed to update comment:', err);
      setError(apiErrorMessage(err, 'Failed to update comment. Please try again.'));
    }
  };

  const handleDeleteComment = async (commentId: number) => {
    if (!confirm('Are you sure you want to delete this comment?')) return;

    try {
      setError(null);
      await ticketsAPI.deleteComment(projectId, ticketId, commentId);
      setComments(prev => prev.filter(c => c.id !== commentId));
    } catch (err) {
      console.error('Failed to delete comment:', err);
      setError(apiErrorMessage(err, 'Failed to delete comment. Please try again.'));
    }
  };

  const formatDate = (dateString: string) => {
    const date = new Date(dateString);
    const now = new Date();
    const diffMs = now.getTime() - date.getTime();
    const diffMins = Math.floor(diffMs / 60000);
    const diffHours = Math.floor(diffMs / 3600000);
    const diffDays = Math.floor(diffMs / 86400000);

    if (diffMins < 1) return 'Just now';
    if (diffMins < 60) return `${diffMins} minute${diffMins > 1 ? 's' : ''} ago`;
    if (diffHours < 24) return `${diffHours} hour${diffHours > 1 ? 's' : ''} ago`;
    if (diffDays < 7) return `${diffDays} day${diffDays > 1 ? 's' : ''} ago`;
    return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: date.getFullYear() !== now.getFullYear() ? 'numeric' : undefined });
  };

  return (
    <div style={{ fontFamily: tokens.fontFamily.sans }}>
      {/* Header (phones: the Comments tab above already says it) */}
      {!isMobile && <div style={{ display: 'flex', alignItems: 'center', gap: tokens.spacing[2], marginBottom: tokens.spacing[4] }}>
        <MessageSquare size={20} color={tokens.colors.semantic.text.primary} />
        <h3 style={{
          margin: 0,
          fontSize: tokens.typography.styles.h4.fontSize,
          fontWeight: tokens.typography.styles.h4.fontWeight,
          color: tokens.colors.semantic.text.primary,
        }}>
          Comments ({comments.length})
        </h3>
      </div>}

      {/* Error */}
      {error && (
        <div style={{
          padding: tokens.spacing[3],
          backgroundColor: tokens.colors.error[50],
          border: `1px solid ${tokens.colors.error[200]}`,
          borderRadius: tokens.borderRadius.md,
          color: tokens.colors.error[700],
          fontSize: tokens.typography.styles.bodyMedium.fontSize,
          marginBottom: tokens.spacing[4],
        }}>
          {error}
        </div>
      )}

      {/* Comments List */}
      <div style={{ marginBottom: isMobile ? tokens.spacing[3] : tokens.spacing[6] }}>
        {loading ? (
          <div style={{ padding: tokens.spacing[4], textAlign: 'center', color: tokens.colors.neutral[500] }}>
            Loading comments...
          </div>
        ) : comments.length === 0 ? (
          <div style={{ padding: isMobile ? `${tokens.spacing[2]} 0` : tokens.spacing[4], textAlign: isMobile ? 'left' : 'center', color: tokens.colors.neutral[500], fontSize: isMobile ? 14 : undefined }}>
            {isMobile ? 'No comments yet.' : 'No comments yet. Be the first to comment!'}
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: tokens.spacing[4] }}>
            {comments.map((comment) => {
              const isEditing = editingCommentId === comment.id;
              const isAuthor = user && comment.author.id === user.id;

              return (
                <div
                  key={comment.id}
                  style={{
                    display: 'flex',
                    gap: tokens.spacing[3],
                    padding: tokens.spacing[3],
                    backgroundColor: tokens.colors.semantic.background.secondary,
                    borderRadius: tokens.borderRadius.md,
                  }}
                >
                  {/* Avatar */}
                  <div style={{
                    width: 32,
                    height: 32,
                    borderRadius: tokens.borderRadius.pill,
                    backgroundColor: tokens.colors.primary[500],
                    color: 'white',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontSize: tokens.typography.styles.caption.fontSize,
                    fontWeight: tokens.typography.weights.semibold,
                    flexShrink: 0,
                  }}>
                    {comment.author.initials}
                  </div>

                  {/* Content */}
                  <div style={{ flex: 1 }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: tokens.spacing[1] }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: tokens.spacing[2] }}>
                        <span style={{
                          fontSize: tokens.typography.styles.bodyMedium.fontSize,
                          fontWeight: tokens.typography.weights.semibold,
                          color: tokens.colors.semantic.text.primary,
                        }}>
                          {comment.author.name}
                        </span>
                        <span style={{
                          fontSize: tokens.typography.styles.caption.fontSize,
                          color: tokens.colors.neutral[500],
                        }}>
                          {formatDate(comment.created_at)}
                          {comment.updated_at && ' (edited)'}
                        </span>
                      </div>

                      {/* Edit/Delete buttons - only show for author */}
                      {isAuthor && !isEditing && (
                        <div style={{ display: 'flex', gap: tokens.spacing[2] }}>
                          <button
                            onClick={() => handleEditClick(comment)}
                            style={{
                              padding: 4,
                              backgroundColor: 'transparent',
                              border: 'none',
                              borderRadius: tokens.borderRadius.sm,
                              cursor: 'pointer',
                              display: 'flex',
                              alignItems: 'center',
                              color: tokens.colors.neutral[500],
                            }}
                            onMouseEnter={(e) => e.currentTarget.style.backgroundColor = tokens.colors.neutral[100]}
                            onMouseLeave={(e) => e.currentTarget.style.backgroundColor = 'transparent'}
                          >
                            <Edit2 size={14} />
                          </button>
                          <button
                            onClick={() => handleDeleteComment(comment.id)}
                            style={{
                              padding: 4,
                              backgroundColor: 'transparent',
                              border: 'none',
                              borderRadius: tokens.borderRadius.sm,
                              cursor: 'pointer',
                              display: 'flex',
                              alignItems: 'center',
                              color: tokens.colors.error[500],
                            }}
                            onMouseEnter={(e) => e.currentTarget.style.backgroundColor = tokens.colors.error[50]}
                            onMouseLeave={(e) => e.currentTarget.style.backgroundColor = 'transparent'}
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Comment content or edit form */}
                    {isEditing ? (
                      <div style={{ marginTop: tokens.spacing[2] }}>
                        <RichEditor
                          format="html"
                          variant="compact"
                          editable
                          autoFocus
                          value={editContent}
                          onChange={setEditContent}
                          mentionProjectId={projectId}
                          {...editUploads.editorProps}
                          minHeight={80}
                          onSubmit={() => handleSaveEdit(comment.id)}
                        />
                        <div style={{ display: 'flex', gap: tokens.spacing[2], justifyContent: 'flex-end', padding: `${tokens.spacing[3]} 0 ${tokens.spacing[2]}` }}>
                          <ButtonCore
                            onClick={handleCancelEdit}
                            variant="secondary"
                            size="sm"
                            leftIcon={<X size={14} />}
                          >
                            Cancel
                          </ButtonCore>
                          <ButtonCore
                            onClick={() => handleSaveEdit(comment.id)}
                            disabled={isRichEmpty(editContent) || editUploads.uploading}
                            title={editUploads.uploading ? UPLOADING_HINT : undefined}
                            variant="primary"
                            size="sm"
                            leftIcon={<Check size={14} />}
                          >
                            Save
                          </ButtonCore>
                        </div>
                      </div>
                    ) : (
                      <RichContent
                        value={comment.content}
                        compact
                        style={{
                          fontSize: tokens.typography.styles.bodyMedium.fontSize,
                          lineHeight: tokens.typography.styles.bodyMedium.lineHeight,
                          color: tokens.colors.semantic.text.primary,
                        }}
                      />
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Comment Form */}
      {isMobile ? (
        // Phones: a chat-style composer pinned to the bottom, like Slack or WhatsApp. One rounded
        // box with the send button inside it; Enter sends, Shift+Enter is a new line.
        <form
          onSubmit={handleSubmit}
          style={{ position: 'sticky', bottom: 0, zIndex: 2, margin: '0 -16px', padding: `8px 12px calc(8px + env(safe-area-inset-bottom))`, background: '#FFFFFF', borderTop: `1px solid ${tokens.colors.neutral[200]}` }}
        >
          <div className="tc-composer" style={{ position: 'relative', border: `1px solid ${tokens.colors.neutral[300]}`, borderRadius: 12, background: '#FFFFFF' }}>
            {/* Focus ring on the whole box; text keeps clear of the send button in the corner. */}
            <style>{`.tc-composer:focus-within { border-color: #0052CC !important; } .tc-composer .ProseMirror { padding-right: 40px; } .tc-composer .rich-compact-toolbar { border-radius: 11px 11px 0 0 !important; }`}</style>
            <RichEditor
              format="html"
              variant="compact"
              editable
              value={newComment}
              onChange={setNewComment}
              mentionProjectId={projectId}
              {...newUploads.editorProps}
              minHeight={24}
              maxHeight={140}
              frameStyle={{ border: 'none', borderRadius: 0, background: 'transparent' }}
              placeholder="Add a comment…"
              submitOnEnter
              onSubmit={() => void handleSubmit({ preventDefault() {} } as React.FormEvent)}
            />
            <ButtonCore
              type="submit"
              variant="primary"
              disabled={isRichEmpty(newComment) || newUploads.uploading}
              loading={submitting}
              aria-label="Post comment"
              title={newUploads.uploading ? UPLOADING_HINT : 'Post comment'}
              style={{ position: 'absolute', right: 6, bottom: 4, width: 32, height: 32, padding: 0, borderRadius: 16 }}
            >
              {!submitting && <Send size={15} />}
            </ButtonCore>
          </div>
        </form>
      ) : (
        <form onSubmit={handleSubmit}>
          <div style={{ display: 'flex', gap: tokens.spacing[2] }}>
            {user && (
              <div style={{
                width: 32,
                height: 32,
                borderRadius: tokens.borderRadius.pill,
                backgroundColor: tokens.colors.primary[500],
                color: 'white',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: tokens.typography.styles.caption.fontSize,
                fontWeight: tokens.typography.weights.semibold,
                flexShrink: 0,
              }}>
                {user.name.split(' ').map(n => n[0]).join('').toUpperCase().slice(0, 2)}
              </div>
            )}
            <div style={{ flex: 1 }}>
              <RichEditor
                format="html"
                variant="compact"
                editable
                value={newComment}
                onChange={setNewComment}
                mentionProjectId={projectId}
                {...newUploads.editorProps}
                minHeight={80}
                placeholder="Add a comment…  Use @ to mention people, / for formatting. Ctrl+Enter to post"
                onSubmit={() => void handleSubmit({ preventDefault() {} } as React.FormEvent)}
              />
              <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: tokens.spacing[2] }}>
                <ButtonCore
                  type="submit"
                  variant="primary"
                  disabled={isRichEmpty(newComment) || newUploads.uploading}
                  title={newUploads.uploading ? UPLOADING_HINT : undefined}
                  loading={submitting}
                  leftIcon={<Send size={16} />}
                >
                  {submitting ? 'Posting...' : 'Post Comment'}
                </ButtonCore>
              </div>
            </div>
          </div>
        </form>
      )}
    </div>
  );
}
