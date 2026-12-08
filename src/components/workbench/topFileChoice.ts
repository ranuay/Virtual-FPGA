// SPDX-License-Identifier: GPL-2.0-only
// Copyright (C) 2026 Rune Langøy

/**
 * "Set as Top" as one choice, asked once per row: the Files panel's dot and its
 * right-click menu both read it, so the two can never disagree about which rows
 * have a top at all, or why one is greyed out. Pure — no React, no state.
 *
 * Both gestures exist because Vivado's Sources pane has both: the dot is the one
 * visible without a right-click, the menu is the one a student who learned
 * Vivado reaches for. The tooltips are the dot's, unchanged.
 */

import { hasTopDot } from './fileKinds';
import type { FileRow } from './fileRows';

export interface TopChoice {
  /** The file is the one Start runs. */
  readonly checked: boolean;
  /** The choice cannot be taken: it is already the top, or a run is holding it. */
  readonly disabled: boolean;
  /** Hover text: why it is greyed out, or what choosing it does. */
  readonly title: string;
}

/** The row's top-file choice, or null for a file that cannot be top (`work/` testbenches). */
export function topChoice(file: FileRow, locked: boolean): TopChoice | null {
  if (!hasTopDot(file.folder)) return null;
  if (file.isTop) return { checked: true, disabled: true, title: 'Top-File' };
  const title = locked ? 'Stop the simulation to change the Top-File' : 'Set Top-File';
  return { checked: false, disabled: locked, title };
}
