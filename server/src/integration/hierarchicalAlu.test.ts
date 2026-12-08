// SPDX-License-Identifier: GPL-2.0-only
// Copyright (C) 2026 Rune Langøy
/**
 * The Bab 7 ALU as the lab hands it out (`PRD.md` § 7.4, § 7.6, § 9.1; ticket T9): one
 * project joined by `component` / `port map` four levels deep —
 *     halfadder -> fulladder -> adder_3bit -> alu
 *
 * Three things this pins, and each of them broke the run before:
 *
 * 1. Analysis follows the hierarchy. GHDL analyses files in the order they are given, so
 *    a parent given before its child fails with `unit "fulladder" not found`. The
 *    project is listed alphabetically, which is *not* dependency order (`adder_3bit`
 *    sorts before `fulladder`), so the order is the run's job, not the student's.
 * 2. A student's `alu_tb.vhd` in the project is not analysed: the board flow builds its
 *    own `hdl_board_tb`, and the student's testbench is for running on its own. The
 *    example card copies the eight design files only, so a project opened from it holds
 *    no testbench and no second pane; the testbench below stands in for one the student
 *    wrote or brought along.
 * 3. I/O Planning lists the Top Module's ports only — `halfadder`'s `s` and `cout` are
 *    not ports of the board design and must not appear as rows to pin.
 *
 * The handout's Bab 7 sources use only `ieee.std_logic_1164`, so unlike the chapter 5
 * examples (`synopsysPackages.test.ts`) nothing here depends on `-fsynopsys`. The flag is
 * still in force for every stage, which is why the design compiles unmodified.
 */
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { stateFields } from '../engines/boardShape.js';
import { NEXYS_A7_BOARD_IO } from '../testSupport/boards.js';
import { requireTool } from '../testSupport/requireTool.js';
import { startTestBackend, type TestBackend } from '../testSupport/testBackend.js';
import { lastFlow, runFlowStep } from '../testSupport/flowPanel.js';
import { withSession } from '../testSupport/withSession.js';
import type { VhdlFileInput } from '../protocol.js';
import type { WsTestClient } from '../testSupport/WsTestClient.js';

const ghdl = requireTool('ghdl');
const READY_TIMEOUT_MS = 120_000;
const STATE_TIMEOUT_MS = 10_000;

/**
 * The example as the app ships it, read from the frontend's own folder rather than copied
 * here: a handout edited in one place and not the other is the bug this test would miss.
 */
const EXAMPLE_DIR = join(process.cwd(), '..', 'src', 'components', 'workbench', 'boardExamples', 'nexys-a7', 'vhdl');

/** The Bab 7 ALU's design files. The folder also holds other examples, which this design does not use. */
const isAluFile = (name: string): boolean =>
  !/^(?:Nexys_A7|bcd7Seg|blinkTest|keyCounter7Seg|keyCouter2Led|keyUartTx|upDownCounter7Seg)\./.test(name);

/** A student's testbench for the Top Module, in the handout's port list (`c` is the carry in). */
const STUDENT_TB: VhdlFileInput = {
  name: 'alu_tb.vhd',
  content: `library IEEE;
use IEEE.STD_LOGIC_1164.ALL;

entity alu_tb is
end alu_tb;

architecture sim of alu_tb is
    component alu is
        Port ( a      : in  STD_LOGIC_VECTOR (2 downto 0);
               b      : in  STD_LOGIC_VECTOR (2 downto 0);
               c      : in  STD_LOGIC;
               sel    : in  STD_LOGIC_VECTOR (1 downto 0);
               result : out STD_LOGIC_VECTOR (5 downto 0));
    end component;

    signal a, b   : STD_LOGIC_VECTOR (2 downto 0) := "000";
    signal sel    : STD_LOGIC_VECTOR (1 downto 0) := "00";
    signal c      : STD_LOGIC := '0';
    signal result : STD_LOGIC_VECTOR (5 downto 0);
begin
    DUT: alu port map (a => a, b => b, c => c, sel => sel, result => result);

    stimulus: process
    begin
        a <= "101"; b <= "011";
        sel <= "00"; wait for 10 ns;
        sel <= "01"; wait for 10 ns;
        sel <= "10"; wait for 10 ns;
        sel <= "11"; wait for 10 ns;
        wait;
    end process;
end sim;
`,
};

function aluFiles(): VhdlFileInput[] {
  const design = readdirSync(EXAMPLE_DIR)
    .filter(isAluFile)
    .map((name) => ({ name, content: readFileSync(join(EXAMPLE_DIR, name), 'utf8') }));
  return [...design, STUDENT_TB];
}

/** `a(3) b(3) sel(2) result(6) c(1)`: the Top Module's ports, and nothing below it. */
const TOP_PORTS = ['a', 'b', 'c', 'result', 'sel'];
/**
 * The pins the handout's `.xdc` puts on the board: `a` on `SW[5:3]`, `b` on `SW[2:0]`,
 * `c` on `SW[6]`, `sel` on `SW[15:14]`, `result` on `LED[5:0]`.
 *
 * A pin list is written `bit 0` first (`resolvePin`: "one wire per bit, in the order
 * written"), so `a`'s least significant bit goes on `SW[3]` and the list ascends. The
 * handout's `.xdc` names the package pins in the opposite order, but the association it
 * makes is the same one: `a(0)` is the lowest switch of the slice.
 */
const PINS: readonly (readonly [string, string])[] = [
  ['a', 'sw[3],sw[4],sw[5]'],
  ['b', 'sw[0],sw[1],sw[2]'],
  ['c', 'sw[6]'],
  ['sel', 'sw[14],sw[15]'],
  ['result', 'led[0],led[1],led[2],led[3],led[4],led[5]'],
];

/** The ALU's files, as every flow step of the test runs them. */
const ALU_STEP = { files: aluFiles(), topFile: 'alu.vhd', timeoutMs: READY_TIMEOUT_MS } as const;


/** The LEDs of a `STATE` frame, most significant bit first, as `stateFields` lays them out. */
function ledBits(bits: string): string {
  const leds = stateFields(NEXYS_A7_BOARD_IO).find((field) => field.role === 'leds');
  assert.ok(leds !== undefined);
  return bits.slice(0, leds.width);
}

describe('the Bab 7 ALU, verbatim from the example folder', { skip: ghdl.skip }, () => {
  let backend: TestBackend;

  before(async () => {
    backend = await startTestBackend({ ghdlExe: ghdl.exe ?? undefined });
  });

  after(() => backend.stop());

  /** Synthesis on the whole project, as the panel runs it: the ports it leaves behind. */
  const synthesize = async (client: WsTestClient, files: VhdlFileInput[]): Promise<readonly string[]> => {
    client.board(NEXYS_A7_BOARD_IO);
    client.sendFrame({ verb: 'FLOW-RUN', step: 'synthesis', files, topFile: 'alu.vhd' });
    const finished = await client.until(
      (frame) => frame.verb === 'LOG' && (frame.text.startsWith('Synthesis finished') || frame.text.startsWith('Cannot run')),
      READY_TIMEOUT_MS,
    );
    assert.equal(finished.verb, 'LOG');
    if (finished.verb !== 'LOG') return [];
    assert.doesNotMatch(finished.text, /^Cannot run/, finished.text);
    return lastFlow(client).ports.map((port) => port.name).sort();
  };

  test('the nine files analyse as one hierarchy, four levels deep, testbench left out', () =>
    withSession(backend.port, async (client) => {
      const ports = await synthesize(client, aluFiles());
      // Every leaf is elaborated: the four levels below `alu` resolved without the student
      // reordering anything, and `alu_tb`'s presence did not fail the run.
      assert.deepEqual(ports, TOP_PORTS);
    }));

  test('I/O Planning lists the Top Module ports, never a leaf component\'s', () =>
    withSession(backend.port, async (client) => {
      const ports = await synthesize(client, aluFiles());
      // `halfadder` has `s` and `cout`; `fulladder` adds `cin` and `cout`; `adder_3bit`
      // has `sum` and `cout`. None of them is a port of the board design.
      for (const leaf of ['s', 'cout', 'cin', 'sum', 'diff', 'bout', 'p', 'less', 'equal', 'greater']) {
        assert.equal(ports.includes(leaf), false, `${leaf} belongs to a leaf component, not the Top Module`);
      }
    }));

/**
 * The switches as `bab7_alu.xdc` pins them, indexed by switch number: `sel[1:0]` on
 * `SW[15:14]`, `c` on `SW[6]`, `a[2:0]` on `SW[5:3]`, `b[2:0]` on `SW[2:0]`. `STIM` writes
 * the switch field bit 15 first, so the word is reversed.
 *
 * `c` is an *input* — the handout's `.xdc` puts it on U18, `SW[6]` — so it is the carry
 * into the adder and the borrow into the subtractor. The carry out is `result(3)`, which
 * is why `LED[3]` reads high when `011 + 011` overflows.
 */
const switchWord = (sel: string, c: string, a: string, b: string): string => {
  const sw = '0'.repeat(16).split('');
  const put = (pin: readonly number[], bits: string): void => {
    pin.forEach((index, offset) => (sw[index] = bits[offset] ?? '0'));
  };
  put([15, 14], sel);
  put([6], c);
  put([5, 4, 3], a);
  put([2, 1, 0], b);
  return sw.reverse().join('');
};

/** What the LEDs show: `result` on `LED[5:0]`, high bit first, and the rest dark. */
const ledsOf = (result: string): string => '0'.repeat(10) + result;

/**
 * Drives the switches, then waits for the LEDs to show `result`. The design is
 * combinational, so one `STIM` is enough — the testbench reports a `STATE` once the
 * simulator has settled on the new inputs.
 */
const play = async (
  client: WsTestClient,
  step: { readonly sel: string; readonly a: string; readonly b: string; readonly c: string; readonly result: string },
): Promise<void> => {
  client.stim(switchWord(step.sel, step.c, step.a, step.b) + '00000' + '1');
  const expected = ledsOf(step.result);
  const frame = await client.until((f) => f.verb === 'STATE' && ledBits(f.bits) === expected, STATE_TIMEOUT_MS);
  assert.equal(frame.verb === 'STATE' ? ledBits(frame.bits) : 'no STATE', expected);
};


  test('Program Device runs the hierarchy: the ALU\'s four operations reach the LEDs', () =>
    withSession(backend.port, async (client) => {
      await synthesize(client, aluFiles());
      for (const [port, boardPort] of PINS) client.sendFrame({ verb: 'FLOW-PIN', port, boardPort });
      // § 7.4 refuses `program` without a bitstream and a connection, so the chain is walked
      // the way a student clicks it; what the test checks is what `program` then runs.
      for (const step of ['ioPlanning', 'implement', 'bitstream', 'hardware', 'connect']) {
        await runFlowStep(client, step, ALU_STEP);
      }
      client.sendFrame({ verb: 'FLOW-RUN', step: 'program', files: ALU_STEP.files, topFile: ALU_STEP.topFile });
      const ready = await client.until((frame) => frame.verb === 'READY' || frame.verb === 'ERROR', READY_TIMEOUT_MS);
      assert.equal(ready.verb, 'READY', ready.verb === 'ERROR' ? ready.text : 'no READY frame');
      // `fulladder` -> `halfadder`, the difference by the subtractor chain, the product by
      // `multiplier_3bit`, the relations by `comparator_3bit`. A run that only elaborated
      // `alu` would leave them at `X`, which `ledBits` cannot spell.
      //
      // Every expected value here was taken from the handout's own design simulated on its
      // own, so a failure is this pipeline's, not the expectation's. `result(3)` is the
      // carry out of the adder and the borrow out of the subtractor; `c` is the input.
      await play(client, { sel: '00', c: '0', a: '011', b: '011', result: '000110' });
      await play(client, { sel: '00', c: '0', a: '101', b: '011', result: '001000' });
      await play(client, { sel: '00', c: '1', a: '011', b: '011', result: '000111' });
      await play(client, { sel: '00', c: '1', a: '111', b: '111', result: '001111' });
      await play(client, { sel: '01', c: '0', a: '011', b: '011', result: '000000' });
      await play(client, { sel: '01', c: '0', a: '101', b: '011', result: '000010' });
      await play(client, { sel: '01', c: '1', a: '011', b: '101', result: '001101' });
      await play(client, { sel: '10', c: '0', a: '011', b: '101', result: '001111' });
      await play(client, { sel: '10', c: '0', a: '111', b: '111', result: '110001' });
      await play(client, { sel: '11', c: '0', a: '011', b: '101', result: '000001' });
      await play(client, { sel: '11', c: '0', a: '101', b: '101', result: '000010' });
      await play(client, { sel: '11', c: '0', a: '110', b: '011', result: '000100' });

      client.stop();
    }));
});
