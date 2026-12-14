import { readableTextColor } from '../../lib/labelColors';
import React from 'react';
import { ChevronDown } from 'lucide-react';
import { tokens } from '../../design-system/tokens';
import { LabelMenu } from '../labels/LabelMenu';
import { Label } from '../../lib/api/settings';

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
  labels, selectedLabelIds, setSelectedLabelIds,
  projectId, setLabels, showLabelsDropdown, setShowLabelsDropdown,
  labelsDropdownRef,
  setShowTypeDropdown, setShowPriorityDropdown, setShowAssigneeDropdown, setShowEpicDropdown,
}: LabelsFieldProps) {
  return (
          <div style={{ position: 'relative', minWidth: 0 }} ref={labelsDropdownRef}>
            <label
              style={{
                display: 'block',
                marginBottom: 8,
                fontSize: 14,
                fontWeight: 600,
                color: '#0a0a0a',
                fontFamily: tokens.fontFamily.sans,
              }}
            >
              Labels
            </label>
            <button
              onClick={() => {
                setShowLabelsDropdown(!showLabelsDropdown);
                if (!showLabelsDropdown) {
                  // Close other dropdowns
                  setShowTypeDropdown(false);
                  setShowPriorityDropdown(false);
                  setShowAssigneeDropdown(false);
                  setShowEpicDropdown(false);
                }
              }}
              style={{
                width: '100%',
                padding: '12px 16px',
                backgroundColor: 'white',
                border: '1px solid rgba(0,0,0,0.1)',
                borderRadius: 8,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                cursor: 'pointer',
                fontSize: 14,
                fontFamily: tokens.fontFamily.sans,
                color: selectedLabelIds.length > 0 ? '#0a0a0a' : '#9ca3af',
                transition: 'all 150ms ease',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  gap: 6,
                  alignItems: 'center',
                  minWidth: 0,
                  overflow: 'hidden',
                }}
              >
                {selectedLabelIds.length === 0 && <span>Select labels</span>}
                {selectedLabelIds.length > 0 &&
                  labels
                    .filter((label) => selectedLabelIds.includes(label.id))
                    .map((label) => (
                      <span
                        key={label.id}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          padding: '2px 8px',
                          borderRadius: 999,
                          border: '1px solid rgba(0,0,0,0.06)',
                          backgroundColor: label.color || '#f3f4f6',
                          fontSize: 12,
                          color: readableTextColor(label.color),
                          maxWidth: '100%',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {label.name}
                      </span>
                    ))}
              </div>
              <ChevronDown size={18} style={{ flexShrink: 0 }} />
            </button>

            {showLabelsDropdown && (
              <div
                style={{
                  position: 'absolute',
                  top: '100%',
                  left: 0,
                  right: 0,
                  marginTop: 4,
                  backgroundColor: 'white',
                  border: '1px solid rgba(0,0,0,0.1)',
                  borderRadius: 8,
                  overflow: 'hidden',
                  boxShadow: '0 4px 12px rgba(0,0,0,0.15)',
                  zIndex: 1000,
                  maxHeight: 260,
                  overflowY: 'auto',
                }}
              >
                <LabelMenu
                  projectId={projectId}
                  labels={labels}
                  selectedIds={selectedLabelIds}
                  onToggle={(id) =>
                    setSelectedLabelIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
                  }
                  onDone={() => setShowLabelsDropdown(false)}
                  onCreated={(label) => {
                    setLabels((prev) => [...prev, label]);
                    setSelectedLabelIds((prev) => [...prev, label.id]);
                  }}
                  onUpdated={(label) => setLabels((prev) => prev.map((l) => (l.id === label.id ? label : l)))}
                  onDeleted={(id) => {
                    setLabels((prev) => prev.filter((l) => l.id !== id));
                    setSelectedLabelIds((prev) => prev.filter((x) => x !== id));
                  }}
                />
              </div>
            )}
          </div>
  );
}
