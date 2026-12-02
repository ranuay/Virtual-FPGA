// SPDX-License-Identifier: GPL-2.0-only
// Copyright (C) 2026 Ziddan Yanuar

/**
 * Presses on the board drawing (PRD.md § 4.7). A click shorter than 100 ms of board
 * time is invisible to a clocked FSM, so a level the canvas sets lasts at least
 * `MIN_PRESS_MS`: the release is scheduled, and a new run of the hook cancels it.
 * Pure: the clock and the timers are handed in, so a test drives it without a DOM.
 */

import type { Bit, BitVector } from '../../board';

/** The shortest press a board gets, in milliseconds of wall time. */
export const MIN_PRESS_MS = 100;

/** The buttons with bit `index` driven to `level`. */
export function withLevel(bits: BitVector, index: number, level: Bit): BitVector {
  return bits.map((bit, at) => (at === index ? level : bit));
}

/** How long a release still waits so the press lasts `MIN_PRESS_MS`; 0 when it already has. */
export function holdRemaining(since: number | undefined, now: number): number {
  if (since === undefined) return 0;
  return Math.max(0, MIN_PRESS_MS - (now - since));
}