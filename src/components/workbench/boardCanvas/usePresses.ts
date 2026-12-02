// SPDX-License-Identifier: GPL-2.0-only
// Copyright (C) 2026 Ziddan Yanuar

/**
 * What a click on the drawing does to the design's inputs (PRD.md § 4.7). A switch
 * flips; a button or the reset button is held while the pointer is down, and the
 * release is deferred so the level lasts `MIN_PRESS_MS` — shorter would be invisible
 * to a clocked FSM. Shift-click latches a button for a demo.
 *
 * The helpers are plain functions over a small context so the hook stays a hook: it
 * owns the maps and the timer cleanup, and every handler writes onto the *latest*
 * state rather than the one its render closed over.
 */

import { useEffect, useRef } from 'react';
import type { Bit } from '../../board';
import type { BoardInputs } from '../../../boards/boardShape';
import type { BoardPorts } from '../../../boards/types';
import { levelWhen, releasedLevel } from '../../Pushbuttons/levels';
import { holdRemaining, withLevel } from './presses';

/** A pending release: the browser's `number` or Node's `Timeout`, whichever the host's `setTimeout` returns. */
type Timer = ReturnType<typeof setTimeout>;

export interface Presses {
  toggleSwitch(bit: number): void;
  pressButton(index: number, latch: boolean): void;
  releaseButton(index: number): void;
  pressReset(latch: boolean): void;
  releaseReset(): void;
}

interface PressContext {
  readonly ports: BoardPorts;
  /** What the pane holds now, not at the render the handler was made in. */
  inputs(): BoardInputs;
  change(changed: Partial<BoardInputs>): void;
  readonly timers: Map<string, Timer>;
  readonly since: Map<string, number>;
}

const RESET_KEY = 'reset';
const buttonKey = (index: number) => `b${index}`;

function setButton(ctx: PressContext, index: number, level: Bit): void {
  ctx.change({ buttons: withLevel(ctx.inputs().buttons, index, level) });
}

function setReset(ctx: PressContext, level: Bit): void {
  ctx.change({ reset: [level] });
}

/** Hold the release back to `MIN_PRESS_MS`, replacing any release already scheduled. */
function releaseLater(ctx: PressContext, key: string, finish: () => void): void {
  clearTimeout(ctx.timers.get(key));
  const wait = holdRemaining(ctx.since.get(key), Date.now());
  ctx.since.delete(key);
  if (wait === 0) {
    ctx.timers.delete(key);
    finish();
    return;
  }
  ctx.timers.set(key, setTimeout(() => {
    ctx.timers.delete(key);
    finish();
  }, wait));
}

/** The level a part shows when it is pressed, for the two polarities. */
function pressedLevel(ports: BoardPorts): Bit {
  return levelWhen(true, ports.pushbuttons.activeLow);
}

function pressButton(ctx: PressContext, index: number, latch: boolean): void {
  const key = buttonKey(index);
  const pressed = pressedLevel(ctx.ports);
  const down = ctx.inputs().buttons[index] === pressed;
  if (down) {
    if (latch) setButton(ctx, index, releasedLevel(ctx.ports.pushbuttons.activeLow));
    return;
  }
  if (latch) {
    setButton(ctx, index, pressed);
    return;
  }
  clearTimeout(ctx.timers.get(key));
  ctx.since.set(key, Date.now());
  setButton(ctx, index, pressed);
}

function pressReset(ctx: PressContext, latch: boolean): void {
  const reset = ctx.ports.resetButton;
  if (reset === undefined) return;
  const level = levelWhen(true, reset.activeLow);
  if (ctx.inputs().reset[0] === level) {
    if (latch) setReset(ctx, releasedLevel(reset.activeLow));
    return;
  }
  if (latch) {
    setReset(ctx, level);
    return;
  }
  clearTimeout(ctx.timers.get(RESET_KEY));
  ctx.since.set(RESET_KEY, Date.now());
  setReset(ctx, level);
}

function releaseReset(ctx: PressContext): void {
  const reset = ctx.ports.resetButton;
  if (reset === undefined) return;
  releaseLater(ctx, RESET_KEY, () => setReset(ctx, releasedLevel(reset.activeLow)));
}

export function usePresses(
  ports: BoardPorts,
  inputs: BoardInputs,
  onChange: (changed: Partial<BoardInputs>) => void,
): Presses {
  // The handlers outlive the render that made them: they always write onto the latest state.
  const latest = useRef({ inputs, onChange });
  latest.current = { inputs, onChange };
  const timers = useRef(new Map<string, Timer>());
  const since = useRef(new Map<string, number>());

  useEffect(() => {
    const pending = timers.current;
    return () => {
      for (const timer of pending.values()) clearTimeout(timer);
      pending.clear();
    };
  }, []);

  const ctx = (): PressContext => ({
    ports,
    inputs: () => latest.current.inputs,
    change: (changed) => latest.current.onChange(changed),
    timers: timers.current,
    since: since.current,
  });

  return {
    toggleSwitch: (bit) => {
      const switches = latest.current.inputs.switches;
      latest.current.onChange({ switches: withLevel(switches, bit, switches[bit] === 1 ? 0 : 1) });
    },
    pressButton: (index, latch) => pressButton(ctx(), index, latch),
    releaseButton: (index) => releaseLater(ctx(), buttonKey(index), () => setButton(ctx(), index, releasedLevel(ports.pushbuttons.activeLow))),
    pressReset: (latch) => pressReset(ctx(), latch),
    releaseReset: () => releaseReset(ctx()),
  };
}