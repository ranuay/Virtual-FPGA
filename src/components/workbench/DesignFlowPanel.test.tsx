// SPDX-License-Identifier: GPL-2.0-only
// Copyright (C) 2026 Rune Langøy

/** The Design Flow panel as a student sees it (PRD.md § 7.2–§ 7.8). */

import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { DesignFlowPanel } from './DesignFlowPanel';
import { parseFlow, type FlowStep, type FlowWire } from './designFlow';

const flowOf = (statuses: Partial<Record<FlowStep, string>>, extra: Record<string, unknown> = {}): FlowWire | undefined =>
  parseFlow(
    JSON.stringify({
      steps: Object.entries(statuses).map(([step, status]) => ({ step, status })),
      board: 'unconnected',
      ports: [],
      canProgram: false,
      ...extra,
    }),
  );

const PINS = {
  BTNC: ['N17'],
  SW: ['J15', 'L16'],
  CLOCK_50: ['E3'],
  CA: ['T10'],
  CB: ['R10'],
  CC: ['K16'],
  CD: ['K13'],
  CE: ['P15'],
  CF: ['T11'],
  CG: ['L18'],
  DP: ['H15'],
  LED: ['H17', 'K15', 'J13', 'N14', 'R18', 'V17', 'U17', 'U16', 'V16'],
};

const render = (flow: FlowWire | undefined, busy = false, onPin: (port: string, boardPort: string | undefined) => void = () => {}): string =>
  renderToStaticMarkup(
    <DesignFlowPanel
      flow={flow ?? null}
      pins={PINS}
      boardName="Nexys A7"
      topFile="Nexys_A7.vhd"
      busy={busy}
      onRun={() => {}}
      onPin={onPin}
      onSchematic={() => {}}
    />,
  );

const runButtons = (html: string): string[] => html.match(/<button[^>]*class="wb-flow__run"[^>]*>/g) ?? [];

describe('DesignFlowPanel', () => {
  it('lists all seven steps before the backend has said anything, with only Program Device locked', () => {
    const html = render(undefined);
    expect(html.match(/class="wb-flow__step /g)).toHaveLength(7);
    // The first click opens the socket, so everything but Program Device is clickable
    // before any FLOW frame — RTL ANALYSIS's own Open Elaborated Design included.
    expect(runButtons(html).filter((button) => !button.includes('disabled'))).toHaveLength(7);
    expect(runButtons(html).at(-1)).toContain('disabled');
  });

  it('shows each step status, and only Implementation and Bitstream carry the Simulated badge', () => {
    const html = render(flowOf({ synthesis: 'done', ioPlanning: 'done', implement: 'done', bitstream: 'outdated' }));
    expect(html).toContain('Synthesis');
    expect(html).toContain('Outdated');
    expect(html.match(/wb-flow__badge/g)).toHaveLength(2);
  });

  it('locks every button while a step runs, and leaves the rest clickable so a jump can ask first', () => {
    const idle = render(flowOf({ synthesis: 'done' }));
    // § 7.5: a step whose prerequisites are missing is still clickable — the panel asks
    // before running them. Only Program Device is disabled, because the backend refuses it.
    // RTL ANALYSIS's Open Elaborated Design is clickable too: it never moves the flow on.
    expect(runButtons(idle).filter((button) => !button.includes('disabled'))).toHaveLength(7);
    const busy = render(flowOf({ synthesis: 'done' }), true);
    expect(runButtons(busy).every((button) => button.includes('disabled'))).toBe(true);
  });

  it('keeps Program Device locked until the backend says the board can be programmed', () => {
    const locked = render(flowOf({}, { canProgram: false }));
    const programmable = render(flowOf({}, { canProgram: true }));
    expect(runButtons(locked).at(-1)).toContain('disabled');
    expect(runButtons(programmable).at(-1)).not.toContain('disabled');
  });

  it('shows the I/O table only once there are ports, and marks the unconstrained ones', () => {
    expect(render(flowOf({ synthesis: 'done' }))).not.toContain('wb-flow__ports');
    const html = render(
      flowOf({ synthesis: 'done' }, { ports: [{ name: 'LED', direction: 'out', width: 16 }, { name: 'SW', direction: 'in', width: 16, constraint: 'SW' }] }),
    );
    expect(html).toContain('1 without a pin');
    expect(html).toContain('unassigned');
    expect(html).toContain('>SW<');
  });

  it('offers a select only for a port with choices, showing the pin when there is one', () => {
    const onPin = vi.fn();
    const html = render(
      flowOf(
        { synthesis: 'done' },
        {
          ports: [
            { name: 'LED', direction: 'out', width: 16, choices: ['LED', 'HEX0_N'] },
            { name: 'SW', direction: 'in', width: 16, choices: ['SW'], pin: 'SW' },
            { name: 'UART_TX', direction: 'out', width: 1 },
          ],
        },
      ),
      false,
      onPin,
    );
    expect(html.match(/<select/g)).toHaveLength(2);
    expect(html).not.toContain('aria-label="Board port for UART_TX"');
    expect(html).toContain('<option value="SW" selected="">SW</option>');
    expect(html).toContain('2 without a pin');
  });

  it('names the package pin of the board port in the row, and — when the board has no pin table', () => {
    const html = render(
      flowOf(
        { synthesis: 'done' },
        {
          ports: [
            { name: 'KEY0', direction: 'in', width: 1, choices: ['BTNC'], pin: 'BTNC' },
            { name: 'sw', direction: 'in', width: 2, choices: ['SW'], pin: 'SW' },
            { name: 'CLK', direction: 'in', width: 1, choices: ['CLOCK_50'], pin: 'CLOCK_50' },
            { name: 'UART_TX', direction: 'out', width: 1 },
          ],
        },
      ),
    );
    expect(html).toContain('<code>N17</code>');
    expect(html).toContain('<code>J15…L16</code>');
    expect(html).toContain('<code>E3</code>');
    // A port pinned to nothing has no package pin to name.
    expect(html.match(/<code>—<\/code>/g)).toHaveLength(1);
  });

  it('shows a word pin as one board port, and its package pins as the range its bits name', () => {
    const html = render(
      flowOf(
        { synthesis: 'done', ioPlanning: 'done' },
        {
          ports: [
            {
              name: 'seg',
              direction: 'out',
              width: 8,
              choices: ['CA…CG', 'CA…DP'],
              pin: 'CA…DP',
              constraint: 'CA…DP',
              bits: ['CA', 'CB', 'CC', 'CD', 'CE', 'CF', 'CG', 'DP'],
            },
          ],
        },
      ),
    );
    expect(html).toContain('<option value="CA…DP" selected="">CA…DP</option>');
    expect(html).toContain('<code>T10…H15</code>');
    // A board that names no pins for the word's bits shows nothing, not half a range.
    const bare = renderToStaticMarkup(
      <DesignFlowPanel
        flow={flowOf({ synthesis: 'done' }, { ports: [{ name: 'seg', direction: 'out', width: 8, pin: 'CA…DP', bits: ['CA', 'DP'] }] }) ?? null}
        pins={{}}
        boardName="Nexys A7"
        topFile="Nexys_A7.vhd"
        busy={false}
        onRun={() => {}}
        onPin={() => {}}
        onSchematic={() => {}}
      />,
    );
    expect(bare).toContain('<code>—</code>');
  });

  it('names the package pin of a pin that is one bit, or a range of bits, of a board port', () => {
    // The 8-bit adder's `cout` is pinned to `LED[8]`; the range `LED[8:6]` is three bits of
    // the same port. Both are a board port the pin table only knows bit by bit.
    const html = render(
      flowOf(
        { synthesis: 'done', ioPlanning: 'done' },
        {
          ports: [
            { name: 'cout', direction: 'out', width: 1, pin: 'LED[8]' },
            { name: 'top', direction: 'out', width: 3, pin: 'LED[8:6]' },
          ],
        },
      ),
    );
    expect(html).toContain('<code>V16</code>');
    expect(html).toContain('<code>U17…V16</code>');
  });

  it('offers Export XDC beside Import XDC, in the top file’s name, locked while a step runs', () => {
    const ports = [{ name: 'clk', direction: 'in', width: 1, pin: 'CLK100MHZ' }];
    const html = render(flowOf({ synthesis: 'done' }, { ports }));
    expect(html).toContain('class="wb-flow__ports-export"');
    expect(html).toContain('title="Download Nexys_A7.xdc: the pins above, as a Vivado constraint file"');
    expect(html).not.toMatch(/wb-flow__ports-export" disabled/);
    // A step in progress locks both controls (§ 7.8): the table's pins may still change under it.
    const busy = render(flowOf({ synthesis: 'running' }, { ports }), true);
    expect(busy).toMatch(/wb-flow__ports-export" disabled/);
  });

  it('names the board stage, so a stale board is visible without reading the log', () => {
    expect(render(flowOf({}, { board: 'stale' }))).toContain('is-stale');
  });

  it('groups the steps under Vivado’s Flow Navigator headings, in Vivado’s order', () => {
    const html = render(undefined);
    const headings = [...html.matchAll(/wb-flow__group-title">([^<]+)</g)].map((match) => match[1]);
    expect(headings).toEqual(['RTL ANALYSIS', 'SYNTHESIS', 'IMPLEMENTATION', 'PROGRAM AND DEBUG']);
    // Get Bitstream belongs under PROGRAM AND DEBUG in Vivado, not under IMPLEMENTATION.
    const implementation = html.slice(html.indexOf('IMPLEMENTATION'), html.indexOf('PROGRAM AND DEBUG'));
    expect(implementation).toContain('Run Implementation');
    expect(implementation).not.toContain('Generate Bitstream');
  });
});