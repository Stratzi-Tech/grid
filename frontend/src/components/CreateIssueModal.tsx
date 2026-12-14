'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { X, ChevronDown, ChevronRight, Plus } from 'lucide-react';
import type { Ticket } from '../lib/api/tickets';
import type { CloneTicketData } from './createIssue/types';
import { ButtonCore, Select } from './ui';
import { ISSUE_TYPE_ICON } from './issue/issueTypeMeta';
import { todayLocal } from '../lib/date';
import { tokens } from '../design-system/tokens';
import { ISSUE_TYPES, DISCIPLINE_OPTIONS } from './createIssue/constants';
import { useCreateIssue } from './createIssue/useCreateIssue';
import { PriorityAssigneeRow } from './createIssue/PriorityAssigneeRow';
import { ParentIssueSection } from './createIssue/ParentIssueSection';
import { DescriptionField } from './createIssue/DescriptionField';
import { SprintField } from './createIssue/SprintField';
import { RelatedTicketField } from './createIssue/RelatedTicketField';
import { FileAttachmentsField } from './createIssue/FileAttachmentsField';
import { FileDropOverlay, useFileDrop } from './files/FileDrop';
import { DateRangeRow } from './createIssue/DateRangeRow';
import { ProjectTile } from './createIssue/ProjectTile';
import s from './createIssue/CreateIssueModal.module.css';
import { hasPendingImages, standaloneAttachments } from './editor/imagePaste';

interface CreateIssueModalProps {
  isOpen: boolean;
  onClose: () => void;
  projectId: number;
  onIssueCreated?: () => void;
  /** Called with the created ticket, for callers that act on it (e.g. link it in standup). */
  onCreated?: (ticket: Ticket) => void;
  defaultStatusId?: number;
  defaultSprintId?: number;
  cloneData?: CloneTicketData;
}

export default function CreateIssueModal({
  isOpen,
  onClose,
  projectId,
  onIssueCreated,
  onCreated,
  defaultStatusId,
  defaultSprintId,
  cloneData,
}: CreateIssueModalProps) {
  const [showDiscardConfirm, setShowDiscardConfirm] = useState(false);
  const closeRequestRef = useRef<() => void>(() => {});
  const requestClose = useCallback(() => closeRequestRef.current(), []);
  const keepEditing = useRef<HTMLButtonElement>(null);
  const {
    hasDraftChanges,
    addInlineImage,
    pendingTicket,
    activeProjectId,
    assigneeDropdownRef,
    assigneeId,
    assigneeSearchTerm,
    availableSkills,
    chosenParent,
    description,
    dueDate,
    epicDropdownRef,
    epicId,
    epics,
    error,
    fileInputRef,
    files,
    listedFiles,
    filteredMembers,
    getFileIcon,
    handleFileSelect,
    handleProjectChange,
    handleSubmit,
    isSubmitting,
    labels,
    labelsDropdownRef,
    loadMoreParents,
    loadingMoreParents,
    loadingParents,
    loadingRecommendations,
    members,
    parentCursor,
    parentDropdownRef,
    parentId,
    parentIssues,
    parentSearch,
    parentSearchRef,
    parentTotal,
    priority,
    priorityDropdownRef,
    projects,
    recommendations,
    relatedDropdownRef,
    relatedTicketId,
    removeFile,
    selectedAssignee,
    selectedDisciplines,
    selectedLabelIds,
    selectedPriority,
    selectedSkillFilters,
    setAssigneeId,
    setAssigneeSearchTerm,
    setChosenParent,
    setDescription,
    setDueDate,
    setEpicId,
    setFiles,
    addFiles,
    setParentId,
    setParentSearch,
    setPriority,
    setRelatedTicketId,
    setSelectedDisciplines,
    setLabels,
    setSelectedLabelIds,
    setSelectedSkillFilters,
    setShowAssigneeDropdown,
    setShowEpicDropdown,
    setShowLabelsDropdown,
    setShowMoreDetails,
    setShowParentDropdown,
    setShowPriorityDropdown,
    setShowRecommendations,
    setShowRelatedDropdown,
    setShowSprintDropdown,
    setShowTypeDropdown,
    setSprintId,
    setStartDate,
    setStoryPoints,
    setTitle,
    setType,
    showAssigneeDropdown,
    showEpicDropdown,
    showLabelsDropdown,
    showMoreDetails,
    showParentDropdown,
    showPriorityDropdown,
    showRecommendations,
    showRelatedDropdown,
    showSprintDropdown,
    sprintDropdownRef,
    sprintId,
    sprints,
    startDate,
    storyPoints,
    title,
    type,
  } = useCreateIssue({
    isOpen,
    onClose,
    onRequestClose: requestClose,
    projectId,
    onIssueCreated,
    onCreated,
    defaultStatusId,
    defaultSprintId,
    cloneData,
  });
  // Files dropped anywhere on the form are queued as attachments (images dropped on the
  // description go into its text instead).
  const fileDrop = useFileDrop(addFiles, { enabled: !isSubmitting });


  closeRequestRef.current = () => {
    if (isSubmitting) return;
    if (showDiscardConfirm) { setShowDiscardConfirm(false); return; }
    if (hasDraftChanges) setShowDiscardConfirm(true);
    else onClose();
  };
  useEffect(() => {
    if (!isOpen) setShowDiscardConfirm(false);
  }, [isOpen]);
  useEffect(() => {
    if (!showDiscardConfirm) return;
    const previous = document.activeElement as HTMLElement | null;
    keepEditing.current?.focus();
    return () => { if (previous?.isConnected) previous.focus(); };
  }, [showDiscardConfirm]);

  const modal = useRef<HTMLDivElement>(null);
  const attachments = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!isOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [isOpen]);

  if (!isOpen) return null;
  const project = projects.find((value) => value.id === activeProjectId);
  const pendingImages = hasPendingImages(description);
  const attachmentCount = standaloneAttachments(description, listedFiles, file => file.preview).length;
  const missing = pendingImages ? 'Adding screenshots…' : !title.trim()
    ? 'Add a title to continue'
    : !dueDate && type !== 'epic'
      ? 'Add a due date to continue'
      : 'Ready to create';

  return (
    <div
      className={s.backdrop}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) requestClose();
      }}
    >
      <div
        ref={modal}
        inert={showDiscardConfirm}
        className={s.dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby="create-issue-heading"
        style={{ fontFamily: tokens.fontFamily.sans, position: 'relative' }}
        {...fileDrop.handlers}
      >
        {fileDrop.dragging && <FileDropOverlay title="Drop to attach to this ticket" />}
        <header className={s.header}>
          <div className={s.headingGroup}>
            <span className={s.headerIcon}>
              <Plus size={18} />
            </span>
            <div>
              <h2 id="create-issue-heading">Create issue</h2>
              <p>{project?.name || 'Project'} / New issue</p>
            </div>
          </div>
          <div className={s.headerActions}>
            <button
              className={s.iconButton}
              onClick={requestClose}
              aria-label="Close create issue"
            >
              <X size={20} />
            </button>
          </div>
        </header>
        {error && (
          <div className={s.error} role="alert">
            {error}
          </div>
        )}
        <div className={s.body} inert={isSubmitting || !!pendingTicket}>
          <main className={s.composer}>
            <div className={s.destinationRow}>
              <div className={s.destinationProject}>
                <span className={s.smallLabel}>Project <span className={s.required} aria-hidden>*</span></span>
                <Select<number>
                  value={activeProjectId}
                  onChange={value => value !== null && handleProjectChange(value)}
                  options={[...projects].sort((a,b) => Number(b.id === activeProjectId) - Number(a.id === activeProjectId)).map(value => ({
                    value:value.id,label:value.name,hint:value.key,
                    leading:<ProjectTile project={value} />,
                  }))}
                  ariaLabel="Project, required"
                  searchable
                  searchPlaceholder="Search projects by name or key…"
                  minMenuWidth={300}
                  renderTrigger={option => <span className={s.fieldValue}>{option?.leading}<span>{option?.label || 'Select project'}</span></span>}
                  fullWidth
                  size="md"
                  style={{ fontSize: 'var(--text-body)', border: '1px solid rgba(0,0,0,0.1)', borderRadius: 8, padding: '9px 10px' }}
                />
              </div>
              <div className={s.destinationType}>
                <span className={s.smallLabel}>Issue type <span className={s.required} aria-hidden>*</span></span>
                <Select<string>
                  value={type}
                  onChange={value => value !== null && setType(value)}
                  options={ISSUE_TYPES.map(option => { const Icon = ISSUE_TYPE_ICON[option.value]; return {
                    value:option.value,label:option.label,hint:option.description,
                    leading:Icon ? <span className={`${s.tile} ${s[`type_${option.value}`]}`}><Icon size={15} /></span> : null,
                  }; })}
                  ariaLabel="Issue type, required"
                  searchable={false}
                  minMenuWidth={300}
                  renderTrigger={option => <span className={s.fieldValue}>{option?.leading}<span>{option?.label}</span></span>}
                  fullWidth
                  size="md"
                  style={{ fontSize: 'var(--text-body)', border: '1px solid rgba(0,0,0,0.1)', borderRadius: 8, padding: '9px 10px' }}
                />
              </div>
            </div>
            <label className={s.titleLabel} htmlFor="create-issue-title">
              Title <span>*</span>
            </label>
            <input
              id="create-issue-title"
              className={s.titleInput}
              autoFocus
              placeholder={
                type === 'bug'
                  ? 'What’s not working?'
                  : 'What needs to be done?'
              }
              value={title}
              onChange={(event) => setTitle(event.target.value)}
            />
            <DescriptionField
              description={description}
              setDescription={setDescription}
              onImagePaste={addInlineImage}
              disabled={isSubmitting || !!pendingTicket}
              files={files}
              removeFile={removeFile}
              projectId={activeProjectId}
              type={type}
            />
            <div ref={attachments}>
            <FileAttachmentsField
              description={description}
              files={listedFiles}
              fileInputRef={fileInputRef}
              handleFileSelect={handleFileSelect}
              removeFile={removeFile}
              getFileIcon={getFileIcon}
            />
            </div>
            {type === 'story' && (
              <section className={s.disciplines}>
                <div className={s.sectionHeading}>
                  <span className={s.fieldLabel}>Create linked tickets</span>
                  <span className={s.hint}>Optional</span>
                </div>
                <div className={s.disciplineOptions}>
                  {DISCIPLINE_OPTIONS.map((option) => (
                    <label
                      key={option.value}
                      className={`${s.discipline} ${selectedDisciplines.includes(option.value) ? s.disciplineActive : ''}`}
                    >
                      <input
                        type="checkbox"
                        checked={selectedDisciplines.includes(option.value)}
                        onChange={() =>
                          setSelectedDisciplines((previous) =>
                            previous.includes(option.value)
                              ? previous.filter(
                                  (value) => value !== option.value,
                                )
                              : [...previous, option.value],
                          )
                        }
                      />
                      {option.label}
                    </label>
                  ))}
                </div>
                {selectedDisciplines.length > 0 && (
                  <p className={s.hint}>
                    {selectedDisciplines.length} subtask
                    {selectedDisciplines.length > 1 ? 's' : ''} will be created
                    and linked to this story.
                  </p>
                )}
              </section>
            )}
          </main>
          <aside className={s.properties} aria-label="Issue properties">
            <div className={s.propertyHeading}>
              <span>Properties</span>
              <span className={s.hint}>* Required</span>
            </div>
            {type === 'subtask' && (
              <ParentIssueSection
                parentId={parentId}
                setParentId={setParentId}
                parentIssues={parentIssues}
                parentSearch={parentSearch}
                setParentSearch={setParentSearch}
                loadingParents={loadingParents}
                parentCursor={parentCursor}
                parentTotal={parentTotal}
                loadingMoreParents={loadingMoreParents}
                chosenParent={chosenParent}
                setChosenParent={setChosenParent}
                showParentDropdown={showParentDropdown}
                setShowParentDropdown={setShowParentDropdown}
                parentDropdownRef={parentDropdownRef}
                parentSearchRef={parentSearchRef}
                loadMoreParents={loadMoreParents}
                setShowTypeDropdown={setShowTypeDropdown}
                setShowPriorityDropdown={setShowPriorityDropdown}
                setShowAssigneeDropdown={setShowAssigneeDropdown}
                setShowEpicDropdown={setShowEpicDropdown}
                setShowLabelsDropdown={setShowLabelsDropdown}
                setShowSprintDropdown={setShowSprintDropdown}
              />
            )}
            <div className={s.dueField}>
              <label className={s.fieldLabel} htmlFor="create-issue-due">
                Due date{' '}
                {type !== 'epic' ? (
                  <span className={s.required}>*</span>
                ) : (
                  <span className={s.hint}>Optional</span>
                )}
              </label>
              <input
                id="create-issue-due"
                className={s.dateInput}
                type="date"
                value={dueDate}
                min={startDate || todayLocal()}
                onChange={(event) => setDueDate(event.target.value)}
              />
            </div>
            <PriorityAssigneeRow
              type={type}
              priority={priority}
              setPriority={setPriority}
              assigneeId={assigneeId}
              setAssigneeId={setAssigneeId}
              epicId={epicId}
              setEpicId={setEpicId}
              members={members}
              epics={epics}
              labels={labels}
              selectedLabelIds={selectedLabelIds}
              setSelectedLabelIds={setSelectedLabelIds}
              showPriorityDropdown={showPriorityDropdown}
              setShowPriorityDropdown={setShowPriorityDropdown}
              showAssigneeDropdown={showAssigneeDropdown}
              setShowAssigneeDropdown={setShowAssigneeDropdown}
              showEpicDropdown={showEpicDropdown}
              setShowEpicDropdown={setShowEpicDropdown}
              showLabelsDropdown={showLabelsDropdown}
              setShowLabelsDropdown={setShowLabelsDropdown}
              showRecommendations={showRecommendations}
              setShowRecommendations={setShowRecommendations}
              assigneeSearchTerm={assigneeSearchTerm}
              setAssigneeSearchTerm={setAssigneeSearchTerm}
              recommendations={recommendations}
              loadingRecommendations={loadingRecommendations}
              availableSkills={availableSkills}
              selectedSkillFilters={selectedSkillFilters}
              setSelectedSkillFilters={setSelectedSkillFilters}
              priorityDropdownRef={priorityDropdownRef}
              assigneeDropdownRef={assigneeDropdownRef}
              epicDropdownRef={epicDropdownRef}
              labelsDropdownRef={labelsDropdownRef}
              projectId={activeProjectId}
              setLabels={setLabels}
              setShowTypeDropdown={setShowTypeDropdown}
              setShowParentDropdown={setShowParentDropdown}
              setShowSprintDropdown={setShowSprintDropdown}
              selectedPriority={selectedPriority}
              selectedAssignee={selectedAssignee}
              filteredMembers={filteredMembers}
            />
            {type !== 'epic' && (
              <SprintField
                sprintId={sprintId}
                setSprintId={setSprintId}
                sprints={sprints}
                showSprintDropdown={showSprintDropdown}
                setShowSprintDropdown={setShowSprintDropdown}
                sprintDropdownRef={sprintDropdownRef}
                setShowTypeDropdown={setShowTypeDropdown}
                setShowPriorityDropdown={setShowPriorityDropdown}
                setShowAssigneeDropdown={setShowAssigneeDropdown}
                setShowEpicDropdown={setShowEpicDropdown}
                setShowLabelsDropdown={setShowLabelsDropdown}
                setShowParentDropdown={setShowParentDropdown}
              />
            )}
            {type === 'bug' && (
              <RelatedTicketField
                relatedTicketId={relatedTicketId}
                setRelatedTicketId={setRelatedTicketId}
                parentIssues={parentIssues}
                showRelatedDropdown={showRelatedDropdown}
                setShowRelatedDropdown={setShowRelatedDropdown}
                relatedDropdownRef={relatedDropdownRef}
                setShowTypeDropdown={setShowTypeDropdown}
                setShowPriorityDropdown={setShowPriorityDropdown}
                setShowAssigneeDropdown={setShowAssigneeDropdown}
                setShowEpicDropdown={setShowEpicDropdown}
                setShowLabelsDropdown={setShowLabelsDropdown}
                setShowParentDropdown={setShowParentDropdown}
                setShowSprintDropdown={setShowSprintDropdown}
              />
            )}
            <div className={s.moreSection}>
              <button
                className={s.moreButton}
                type="button"
                aria-expanded={showMoreDetails}
                onClick={() => setShowMoreDetails((value) => !value)}
              >
                {showMoreDetails ? (
                  <ChevronDown size={14} />
                ) : (
                  <ChevronRight size={14} />
                )}
                More details
              </button>
              <p className={s.hint}>
                Start date{type !== 'epic' ? ' and story points' : ''}
              </p>
            </div>
            {showMoreDetails && (
              <DateRangeRow
                startDate={startDate}
                setStartDate={setStartDate}
                storyPoints={storyPoints}
                setStoryPoints={setStoryPoints}
                type={type}
              />
            )}
          </aside>
        </div>
        <footer className={s.footer}>
          <div className={s.footerHint}>
            <span
              className={`${s.readinessDot} ${missing === 'Ready to create' ? s.ready : ''}`}
            />
            {isSubmitting ? 'Creating your issue…' : missing}
          </div>
          {attachmentCount > 0 && <button type="button" className={s.attachmentShortcut} onClick={() => attachments.current?.scrollIntoView({block:'nearest',behavior:'smooth'})}>{attachmentCount} attachment{attachmentCount === 1 ? '' : 's'}</button>}
          <div className={s.footerActions}>
            <ButtonCore
              variant="secondary"
              onClick={requestClose}
              disabled={isSubmitting}
            >
              Cancel
            </ButtonCore>
            <ButtonCore
              variant="primary"
              onClick={handleSubmit}
              disabled={pendingImages || !title.trim() || (!dueDate && type !== 'epic')}
              loading={isSubmitting || pendingImages}
              leftIcon={<Plus size={15} />}
              title={
                isSubmitting
                  ? 'Creating issue...'
                  : missing === 'Ready to create'
                    ? ''
                    : missing
              }
            >
              {isSubmitting ? 'Saving...' : pendingTicket ? 'Retry save' : 'Create Issue'}
            </ButtonCore>
          </div>
        </footer>
      </div>
      {showDiscardConfirm && (
        <div className={s.confirmBackdrop}>
          <section onKeyDown={event => {
            if (event.key !== 'Tab') return;
            const buttons = event.currentTarget.querySelectorAll<HTMLButtonElement>('button');
            const first = buttons[0];
            const last = buttons[buttons.length - 1];
            if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
            else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
          }} role="alertdialog" aria-modal="true" aria-labelledby="discard-draft-title" aria-describedby="discard-draft-message" className={s.confirmDialog}>
            <h3 id="discard-draft-title">Discard this draft?</h3>
            <p id="discard-draft-message">{pendingTicket ? 'The ticket already exists, but some content has not finished saving. Closing will leave that ticket incomplete.' : 'Your unsaved text, images, and changes will be lost.'}</p>
            <div className={s.footerActions}>
              <button type="button" ref={keepEditing} className={s.keepEditing} onClick={() => setShowDiscardConfirm(false)}>Keep editing</button>
              <button type="button" className={s.discardDraft} onClick={onClose}>{pendingTicket ? 'Close anyway' : 'Discard draft'}</button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
