'use client';

import React, { useMemo } from 'react';
import { Select, SelectOption } from './Select';

export interface FilterSelectOption<T extends string | number> {
  value: T;
  label: string;
}

export interface FilterSelectProps<T extends string | number> {
  /** Current filter value. Equal to `allValue` when the filter is off. */
  value: T;
  onChange: (value: T) => void;
  options: FilterSelectOption<T>[];
  /** The "no filter" value, e.g. 'all'. It is added as the first row. */
  allValue: T;
  /** Label for the "no filter" row and for the pill while the filter is off. */
  allLabel: string;
  icon?: React.ReactNode;
  ariaLabel?: string;
  minMenuWidth?: number;
}

/**
 * Toolbar filter pill: a `Select` in its 'filter' variant, with the usual
 * "All ..." row on top and the blue filtered state once something is picked.
 * One component for every filter bar, so board, backlog and the rest cannot
 * drift apart in radius, height or font again.
 */
export function FilterSelect<T extends string | number>({
  value,
  onChange,
  options,
  allValue,
  allLabel,
  icon,
  ariaLabel,
  minMenuWidth = 200,
}: FilterSelectProps<T>) {
  const rows = useMemo<SelectOption<T>[]>(
    () => [{ value: allValue, label: allLabel }, ...options.filter((o) => o.value !== allValue)],
    [allValue, allLabel, options],
  );

  return (
    <Select<T>
      variant="filter"
      icon={icon}
      active={value !== allValue}
      value={value}
      options={rows}
      onChange={(next) => onChange(next ?? allValue)}
      placeholder={allLabel}
      ariaLabel={ariaLabel ?? allLabel}
      minMenuWidth={minMenuWidth}
    />
  );
}
