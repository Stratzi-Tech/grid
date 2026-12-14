'use client';

import React, { useMemo } from 'react';
import { Select, SelectOption } from './Select';

export interface FilterSelectOption<T extends string | number> {
  value: T;
  label: string;
}

interface FilterSelectBaseProps<T extends string | number> {
  options: FilterSelectOption<T>[];
  /** Label for the pill while the filter is off (and the "All ..." row in single mode). */
  allLabel: string;
  icon?: React.ReactNode;
  ariaLabel?: string;
  minMenuWidth?: number;
  /** Stretch the pill to its container (stacked layouts such as the mobile filter sidebar). */
  fullWidth?: boolean;
}

export interface FilterSelectSingleProps<T extends string | number>
  extends FilterSelectBaseProps<T> {
  /** Single-select is the default; omit `multiple` and nothing changes. */
  multiple?: false;
  /** Current filter value. Equal to `allValue` when the filter is off. */
  value: T;
  onChange: (value: T) => void;
  /** The "no filter" value, e.g. 'all'. It is added as the first row. */
  allValue: T;
}

export interface FilterSelectMultiProps<T extends string | number>
  extends FilterSelectBaseProps<T> {
  /** Opt in to picking several values at once. */
  multiple: true;
  /** Selected values. Empty means the filter is off. */
  values: T[];
  onChange: (values: T[]) => void;
}

export type FilterSelectProps<T extends string | number> =
  | FilterSelectSingleProps<T>
  | FilterSelectMultiProps<T>;

/**
 * Toolbar filter pill: a `Select` in its 'filter' variant. One component for every
 * filter bar, so board, backlog and the rest cannot drift apart in radius, height or
 * font again.
 *
 * Single (default): an "All ..." row on top and the blue filtered state once something
 * is picked. Multi (`multiple`): checkboxes, the menu stays open while picking, a
 * "Clear all" action at the top right, and the pill shows the first pick plus "+N".
 */
export function FilterSelect<T extends string | number>(props: FilterSelectProps<T>) {
  const { options, allLabel, icon, ariaLabel, minMenuWidth = 200, fullWidth } = props;

  const rows = useMemo<SelectOption<T>[]>(() => {
    if (props.multiple) return options;
    const { allValue } = props;
    return [{ value: allValue, label: allLabel }, ...options.filter((o) => o.value !== allValue)];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [options, allLabel, props.multiple, props.multiple ? null : props.allValue]);

  if (props.multiple) {
    return (
      <Select<T>
        variant="filter"
        multiple
        icon={icon}
        active={props.values.length > 0}
        values={props.values}
        onChangeValues={props.onChange}
        options={rows}
        placeholder={allLabel}
        ariaLabel={ariaLabel ?? allLabel}
        minMenuWidth={minMenuWidth}
        fullWidth={fullWidth}
      />
    );
  }

  return (
    <Select<T>
      variant="filter"
      icon={icon}
      active={props.value !== props.allValue}
      value={props.value}
      options={rows}
      onChange={(next) => props.onChange(next ?? props.allValue)}
      placeholder={allLabel}
      ariaLabel={ariaLabel ?? allLabel}
      minMenuWidth={minMenuWidth}
      fullWidth={fullWidth}
    />
  );
}
