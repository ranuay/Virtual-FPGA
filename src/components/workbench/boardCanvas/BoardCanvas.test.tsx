// SPDX-License-Identifier: GPL-2.0-only
// Copyright (C) 2026 Ziddan Yanuar

/** The Board pane drawn as its PCB (PRD.md § 4.7). */

import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { builtInBoard } from '../../../boards/boardCatalog';
import { boardArtFor, columnX, digitX } from '../../../boards/boardArt';
import { outputsOff, restInputs, type BoardInputs, type BoardOutputs } from '../../../boards/boardShape';
import { fillBits } from '../../board';
import { BoardCanvas } from './BoardCanvas';
import { holdRemaining, MIN_PRESS_MS, withLevel } from './presses';

const nexys = builtInBoard('nexys-a7');
const render = (outputs: BoardOutputs = outputsOff(nexys.ports), inputs: BoardInputs = restInputs(nexys.ports)): string =>
  renderToStaticMarkup(<BoardCanvas board={nexys} outputs={outputs} inputs={inputs} onInputsChange={() => {}} />);

const count = (html: string, pattern: RegExp): number => html.match(pattern)?.length ?? 0;

describe('BoardCanvas', () => {
  it('draws the Nexys A7 with every part the board has', () => {
    const html = render();
    expect(count(html, /role="switch"/g)).toBe(16);
    expect(count(html, /class="pb-canvas__led[ "]/g)).toBe(16);
    // Seven bars and the decimal point: the Nexys A7's words carry bit 7.
    expect(count(html, /class="pb-canvas__seg[ "]/g)).toBe(8 * 8);
    // Every input twice: drawn on the board, and as a 44 px chip that is the target.
    expect(count(html, /class="pb-canvas__chip[ "]/g)).toBe(16 + 5 + 1);
    expect(count(html, /role="button"/g)).toBe(6);
    expect(html).toContain('NEXYS A7');
  });

  it('names every part the way the silkscreen does', () => {
    const html = render();
    for (const name of ['SW15', 'SW0', 'LD15', 'LD0', 'BTNC', 'BTNU', 'BTNL', 'BTNR', 'BTND', 'CPU_RESETN (reset)', 'AN7', 'AN0']) {
      expect(html).toContain(name);
    }
  });

  it('shows the inputs the pane holds, with the board’s own numbering', () => {
    const inputs = { ...restInputs(nexys.ports), switches: withLevel(restInputs(nexys.ports).switches, 3, 1) };
    const html = render(outputsOff(nexys.ports), inputs);
    expect(html).toContain('aria-checked="true" aria-label="SW3"');
    expect(html).toContain('aria-checked="false" aria-label="SW2"');
  });

  it('lights an LED per driven bit, and no others', () => {
    const leds = fillBits(16, 0);
    leds[0] = 1;
    leds[15] = 1;
    const html = render({ leds, displays: outputsOff(nexys.ports).displays });
    expect(count(html, /pb-canvas__led is-lit/g)).toBe(2);
  });

  it('lights the segments a word drives, active low', () => {
    const displays = outputsOff(nexys.ports).displays.map(() => fillBits(8, 1));
    displays[0] = [0, 1, 1, 1, 1, 1, 1, 1];
    displays[1] = [0, 0, 1, 1, 1, 1, 1, 1];
    const html = render({ leds: outputsOff(nexys.ports).leds, displays });
    // Display 0: one segment; display 1: two; the other six stay fully off.
    expect(count(html, /pb-canvas__seg is-lit/g)).toBe(3);
  });

  it('shows a released active-low reset as not pressed, and a driven one as pressed', () => {
    expect(render()).toContain('aria-pressed="false" aria-label="CPU_RESETN (reset)"');
    const held: BoardInputs = { ...restInputs(nexys.ports), reset: [0] };
    expect(render(outputsOff(nexys.ports), held)).toContain('aria-pressed="true" aria-label="CPU_RESETN (reset)"');
  });

  it('draws nothing for a board without a drawing, so the pane keeps its panel view', () => {
    const html = renderToStaticMarkup(<BoardCanvas board={builtInBoard('basys3')} outputs={outputsOff(builtInBoard('basys3').ports)} inputs={restInputs(builtInBoard('basys3').ports)} onInputsChange={() => {}} />);
    expect(html).toBe('');
  });
});

describe('boardArtFor', () => {
  it('has a drawing for the Nexys A7 and none for a board it does not know', () => {
    expect(boardArtFor('nexys-a7')?.width).toBe(900);
    expect(boardArtFor('basys3')).toBeUndefined();
    expect(boardArtFor('toString')).toBeUndefined();
  });

  it('puts bit 0 at the right-hand end, where the silkscreen numbers it', () => {
    const art = boardArtFor('nexys-a7');
    if (art === undefined) throw new Error('the Nexys A7 art is missing');
    expect(columnX(art.switches, 0, 16)).toBeGreaterThan(columnX(art.switches, 15, 16));
    expect(digitX(art, 0, 8)).toBeGreaterThan(digitX(art, 7, 8));
  });
});

describe('presses', () => {
  it('drives one bit and leaves the rest alone', () => {
    expect(withLevel([0, 1, 0], 1, 0)).toEqual([0, 0, 0]);
    expect(withLevel([0, 1, 0], 2, 1)).toEqual([0, 1, 1]);
  });

  it('holds a press for at least the minimum, and not at all once it has lasted', () => {
    expect(holdRemaining(1000, 1040)).toBe(MIN_PRESS_MS - 40);
    expect(holdRemaining(1000, 1000 + MIN_PRESS_MS)).toBe(0);
    expect(holdRemaining(1000, 5000)).toBe(0);
    expect(holdRemaining(undefined, 5000)).toBe(0);
  });
});