import type { Label } from './api/settings';

/** Default chip background when a label has no colour of its own. */
export const DEFAULT_LABEL_BG = '#DFE1E6';

/** Pick black or white text for readable contrast against a #rrggbb background. */
export function readableTextColor(bg: string | undefined | null): string {
  const m = /^#?([0-9a-f]{6})$/i.exec((bg || '').trim());
  if (!m) return '#172B4D';
  const n = parseInt(m[1], 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return luminance > 0.4 ? '#172B4D' : '#FFFFFF';
}

/** Chip colours for a label: its background plus a readable text colour. */
export function labelChipColors(label: { color?: string | null }) {
  const bg = label.color || DEFAULT_LABEL_BG;
  return { bg, fg: readableTextColor(bg) };
}

/** Cards only know label names; overlay the project's label colours onto them. */
export function applyLabelStyles<T extends { labels?: { id: number; name: string; color: string }[] }>(
  cards: T[],
  labels: Label[],
): T[] {
  if (!labels.length) return cards;
  const byName = new Map(labels.map((l) => [l.name, l]));
  return cards.map((card) =>
    card.labels?.length
      ? {
          ...card,
          labels: card.labels.map((cl) => {
            const l = byName.get(cl.name);
            return l ? { ...cl, id: l.id, color: l.color } : cl;
          }),
        }
      : card,
  );
}
