import React from 'react';
import s from './CreateIssueModal.module.css';

const TONE_COUNT = 6;

/** Same project always gets the same tone, so projects stay recognisable across the list. */
function toneFor(seed: string): number {
  let hash = 0;
  for (const char of seed) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return hash % TONE_COUNT;
}

interface ProjectTileProps {
  project: { key?: string | null; name: string };
}

/** Rounded initials tile for a project. Decorative: the project name always sits beside it. */
export function ProjectTile({ project }: ProjectTileProps) {
  const initials = (project.key || project.name).slice(0, 2).toUpperCase();
  return (
    <span aria-hidden className={`${s.tile} ${s[`tone${toneFor(project.key || project.name)}`]}`}>
      {initials}
    </span>
  );
}
