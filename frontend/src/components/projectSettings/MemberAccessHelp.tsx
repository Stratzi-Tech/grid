import React from 'react';
import { Check, SlidersHorizontal } from 'lucide-react';

type Cell = 'yes' | 'toggle' | 'set';

const ROWS: { role: string; cells: [Cell, Cell, Cell, Cell] }[] = [
  { role: 'Global admin', cells: ['yes', 'yes', 'yes', 'yes'] },
  { role: 'Project admin', cells: ['yes', 'toggle', 'yes', 'yes'] },
  { role: 'Member', cells: ['yes', 'set', 'set', 'set'] },
];

function Mark({ cell }: { cell: Cell }) {
  if (cell === 'yes') return <Check size={12} aria-label="Yes" />;
  if (cell === 'toggle') return <span style={{ fontSize: 10, opacity: 0.85 }}>if on</span>;
  return <SlidersHorizontal size={11} aria-label="Set per member" />;
}

/** Tooltip body: the ticket permission rules, as a compact grid. */
export function MemberAccessHelp() {
  const cell: React.CSSProperties = { padding: '2px 6px', textAlign: 'center' };
  return (
    <div>
      <div style={{ fontWeight: 600, marginBottom: 6 }}>Ticket permissions</div>
      <table style={{ borderCollapse: 'collapse', fontSize: 11 }}>
        <thead>
          <tr style={{ opacity: 0.7 }}>
            <th style={{ ...cell, textAlign: 'left', paddingLeft: 0 }} />
            <th style={cell}>Create</th><th style={cell}>Due date</th><th style={cell}>Move</th><th style={cell}>Delete</th>
          </tr>
        </thead>
        <tbody>
          {ROWS.map(r => (
            <tr key={r.role}>
              <td style={{ ...cell, textAlign: 'left', paddingLeft: 0, whiteSpace: 'nowrap' }}>{r.role}</td>
              {r.cells.map((c, i) => <td key={i} style={cell}><Mark cell={c} /></td>)}
            </tr>
          ))}
        </tbody>
      </table>
      <div style={{ marginTop: 6, opacity: 0.8, display: 'flex', alignItems: 'center', gap: 4 }}>
        <SlidersHorizontal size={11} /> set per member on the Members page
      </div>
    </div>
  );
}
