import React, { useLayoutEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Plus, X } from 'lucide-react';
import { labelChipColors } from '../../lib/labelColors';
import { LabelMenu } from '../labels/LabelMenu';
import type { Label } from '../../lib/api/settings';
import s from './LabelsField.module.css';

interface LabelsFieldProps {
  labels: Label[];
  selectedLabelIds: number[];
  setSelectedLabelIds: React.Dispatch<React.SetStateAction<number[]>>;
  projectId: number;
  setLabels: React.Dispatch<React.SetStateAction<Label[]>>;
  showLabelsDropdown: boolean;
  setShowLabelsDropdown: React.Dispatch<React.SetStateAction<boolean>>;
  labelsDropdownRef: React.RefObject<HTMLDivElement | null>;
  setShowTypeDropdown: React.Dispatch<React.SetStateAction<boolean>>;
  setShowPriorityDropdown: React.Dispatch<React.SetStateAction<boolean>>;
  setShowAssigneeDropdown: React.Dispatch<React.SetStateAction<boolean>>;
  setShowEpicDropdown: React.Dispatch<React.SetStateAction<boolean>>;
}

/** Labels multi-select for the create-issue form, with search, create-on-the-fly and inline edit/delete. */
export function LabelsField({
  labels, selectedLabelIds, setSelectedLabelIds, projectId, setLabels,
  showLabelsDropdown, setShowLabelsDropdown, labelsDropdownRef,
  setShowTypeDropdown, setShowPriorityDropdown, setShowAssigneeDropdown, setShowEpicDropdown,
}: LabelsFieldProps) {
  const [position, setPosition] = useState<React.CSSProperties | null>(null);
  useLayoutEffect(() => {
    if (!showLabelsDropdown) return;
    const place = () => {
      const rect = labelsDropdownRef.current?.getBoundingClientRect();
      if (!rect) return;
      const width = Math.min(310, window.innerWidth - 24);
      const up = window.innerHeight - rect.bottom < 330 && rect.top > 340;
      setPosition({ position: 'fixed', width, left: Math.max(12, Math.min(rect.left, window.innerWidth - width - 12)), ...(up ? { bottom: window.innerHeight - rect.top + 6 } : { top: rect.bottom + 6 }), zIndex: 100050 });
    };
    place(); window.addEventListener('resize', place); window.addEventListener('scroll', place, true);
    return () => { window.removeEventListener('resize', place); window.removeEventListener('scroll', place, true); };
  }, [showLabelsDropdown, labelsDropdownRef]);
  const toggle = () => {
    setShowLabelsDropdown(!showLabelsDropdown);
    setShowTypeDropdown(false); setShowPriorityDropdown(false); setShowAssigneeDropdown(false); setShowEpicDropdown(false);
  };
  const chosen = labels.filter(label => selectedLabelIds.includes(label.id));
  return <div ref={labelsDropdownRef} className={s.field}>
    <span className={s.label}>Labels</span>
    <div className={s.chips} onClick={toggle}>
      {chosen.map(label => { const colors = labelChipColors(label); return <span key={label.id} className={s.chip} style={{ background: colors.bg, color: colors.fg }}><span>{label.name}</span><button type="button" onClick={event => { event.stopPropagation(); setSelectedLabelIds(previous => previous.filter(id => id !== label.id)); }} aria-label={`Remove label ${label.name}`}><X size={11} /></button></span>; })}
      <button type="button" className={s.add} aria-label="Add labels" aria-expanded={showLabelsDropdown}><Plus size={14} />{chosen.length === 0 && 'Add labels'}</button>
    </div>
    {showLabelsDropdown && position && createPortal(<div className={s.menu} style={position} onMouseDown={event => event.stopPropagation()}>
      <LabelMenu projectId={projectId} labels={labels} selectedIds={selectedLabelIds} closeOnSelect={false}
        onToggle={id => setSelectedLabelIds(previous => previous.includes(id) ? previous.filter(value => value !== id) : [...previous,id])}
        onDone={() => setShowLabelsDropdown(false)}
        onCreated={label => { setLabels(previous => [...previous,label]); setSelectedLabelIds(previous => [...previous,label.id]); }}
        onUpdated={label => setLabels(previous => previous.map(value => value.id === label.id ? label : value))}
        onDeleted={id => { setLabels(previous => previous.filter(value => value.id !== id)); setSelectedLabelIds(previous => previous.filter(value => value !== id)); }}
      />
    </div>, document.body)}
  </div>;
}
