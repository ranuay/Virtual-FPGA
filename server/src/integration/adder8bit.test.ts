// SPDX-License-Identifier: GPL-2.0-only
// Copyright (C) 2026 Rune Langøy
/**
 * The lab's 8-bit adder on the Nexys A7 (Adder_8bit.docx, PRD.md section 7.6).
 *
 * The handout's table is a board session: `a` on SW[7:0], `b` on SW[15:8], `cin` on
 * BTNC, `sum` on LED[7:0], `cout` on LED[8]. Each row below is one `STIM` of the sixteen
 * switches, and the LEDs must answer with that row's `cout` and `sum`. That only happens
 * if I/O Planning's pins wire the design to the board, which is what this test pins.
 */
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { NEXYS_A7_BOARD_IO } from '../testSupport/boards.js';
import { requireTool } from '../testSupport/requireTool.js';
import { startTestBackend, type TestBackend } from '../testSupport/testBackend.js';
import { withSession } from '../testSupport/withSession.js';
import { runFlowStep } from '../testSupport/flowPanel.js';
import type { WsTestClient } from '../testSupport/WsTestClient.js';

const ghdl = requireTool('ghdl');
const READY_TIMEOUT_MS = 120_000;
const STATE_TIMEOUT_MS = 10_000;

/** The example as the app ships it, read from the frontend's folder rather than copied. */
const EXAMPLE_DIR = join(process.cwd(), '..', 'src', 'components', 'workbench', 'boardExamples', 'nexys-a7', 'vhdl');

/** The 8-bit adder and the two leaves it is built from, exactly as the Examples pane copies them. */
const FILES = ['adder_8bit.vhd', 'fulladder.vhd', 'halfadder.vhd'].map((name) => ({
  name,
  content: readFileSync(join(EXAMPLE_DIR, name), 'utf8'),
}));
const STEP = { files: FILES, topFile: 'adder_8bit.vhd', timeoutMs: READY_TIMEOUT_MS } as const;

/**
 * The handout's pins, chosen from the I/O Planning select: `a` on the low eight switches,
 * `b` on the high eight, `cin` on the centre button, `sum` on LED0..7 and `cout` on LED8.
 * These are the labels the panel sends, which is what a student clicks.
 */
const PINS: readonly (readonly [string, string])[] = [
  ['a', 'SW[7:0]'],
  ['b', 'SW[15:8]'],
  ['cin', 'BTNC'],
  ['sum', 'LED[7:0]'],
  ['cout', 'LED[8]'],
];

/**
 * One row of Adder_8bit.docx: the 26 cells in the document's order, which is bit 7 first
 * for `A`, for `B`, then `CIN`, `COUT`, and `S` bit 7 first. The switches read `b` first
 * because `b` sits on the high half, so the document's `A` and `B` swap places on the wire.
 */
const ROWS: readonly string[] = [
  // The document's fifteen rows, its spaces dropped: A7..A0, B7..B0, CIN, COUT, S7..S0.
  '01111000101001100100011110',
  '11001101011011000100111001',
  '10110101110110010110001110',
  '00010001011001010001110110',
  '11010110110111100110110100',
  '01101100000100010001111101',
  '10100101100001010100101010',
  '11101110001000010100001111',
  '00001110100101000010100010',
  '01010101011001100010111011',
  '10110101010010110100000000',
  '00011011111000110011111110',
  '11001010101010000101110010',
  '00000001001111110001000000',
  '11111111111111110111111110',
];

/** One row as the board sees it: the switch word to send, and the LEDs it must light. */
function rowBits(row: string): { readonly stim: string; readonly leds: string } {
  const a = row.slice(0, 8);
  const b = row.slice(8, 16);
  const cout = row[17] ?? '0';
  // Switches: bit 15 first, so the high half (`b`) comes first. Buttons: BTNC, then the
  // four others, then CPU_RESETN, which is active low and rests at 1.
  return { stim: b + a + (row[16] ?? '0') + '0000' + '1', leds: '0'.repeat(7) + cout + row.slice(18, 26) };
}

describe("the lab's 8-bit adder, pinned the way its XDC places it", { skip: ghdl.skip }, () => {
  let backend: TestBackend;

  before(async () => {
    backend = await startTestBackend({ ghdlExe: ghdl.exe ?? undefined });
  });

  after(() => backend.stop());

  /** Synthesis, then the pins, then the flow a student clicks, then `program`. */
  const program = async (client: WsTestClient): Promise<void> => {
    client.board(NEXYS_A7_BOARD_IO);
    await runFlowStep(client, 'synthesis', STEP);
    for (const [port, boardPort] of PINS) client.sendFrame({ verb: 'FLOW-PIN', port, boardPort });
    for (const step of ['ioPlanning', 'implement', 'bitstream', 'hardware', 'connect']) {
      await runFlowStep(client, step, STEP);
    }
    client.sendFrame({ verb: 'FLOW-RUN', step: 'program', files: FILES, topFile: STEP.topFile });
    const ready = await client.until((frame) => frame.verb === 'READY' || frame.verb === 'ERROR', READY_TIMEOUT_MS);
    assert.equal(ready.verb, 'READY', ready.verb === 'ERROR' ? ready.text : 'no READY frame');
  };

  test("every row of the handout's table is what the LEDs show", () =>
    withSession(backend.port, async (client) => {
      await program(client);
      for (const [index, row] of ROWS.entries()) {
        const { stim, leds } = rowBits(row);
        client.stim(stim);
        const state = await client.until((frame) => frame.verb === 'STATE' && frame.bits.slice(0, 16) === leds, STATE_TIMEOUT_MS);
        assert.equal(state.verb === 'STATE' ? state.bits.slice(0, 16) : 'no STATE', leds, `row ${index + 1}: ${row}`);
      }
      client.stop();
    }));
});
