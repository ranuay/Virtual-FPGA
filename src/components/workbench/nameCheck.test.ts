// SPDX-License-Identifier: GPL-2.0-only
/**
 * The live name check (docs/editor_diagnostics_implementation_plan.md § 1, D9):
 * every undeclared name of a file at once, where a run names only the first, and
 * every design the app ships staying quiet. A red line on correct handout code
 * would be worse than no check, so the corpus test is the one that matters most.
 */
import { describe, expect, it } from 'vitest';
import type { LineDiagnostic } from './diagnosticStore';
import { adviceText } from './diagnosticText';
import { EXAMPLE_FILES } from './files';
import { nameContext, nameMarks, type CheckedFile } from './nameCheck';

const marksOf = (file: CheckedFile, files: readonly CheckedFile[] = [file]) =>
  nameMarks(file, nameContext(files));

const vhdl = (id: string, name: string, content: string): CheckedFile => ({ id, name, content });

/** A board's own examples, as `examples.ts` loads them: one folder per board. */
const BOARD_SOURCES: Record<string, string> = import.meta.glob('./boardExamples/*/vhdl/*', {
  query: '?raw',
  import: 'default',
  eager: true,
});

const boardProjects = (): { board: string; files: CheckedFile[] }[] => {
  const boards = new Map<string, CheckedFile[]>();
  for (const [path, content] of Object.entries(BOARD_SOURCES)) {
    const [, board, name] = /boardExamples\/([^/]+)\/vhdl\/([^/]+)$/.exec(path) ?? [];
    if (board === undefined || name === undefined) throw new Error(`Unexpected example path "${path}"`);
    const files = boards.get(board) ?? [];
    files.push(vhdl(name, name, content));
    boards.set(board, files);
  }
  return [...boards.entries()].map(([board, files]) => ({ board, files }));
};

/** The chapter 7 half adder as the handout hands it out, with two mistakes in it. */
const BROKEN = `library IEEE;
use IEEE.STD_LOGIC_1164.ALL;
entity halfadder is
 Port ( a : in STD_LOGIC_vector(1 downto 0);
 b : in STD_LOGIC;
 s : out STD_LOGIC;
 cot : out STD_LOGIC);
end halfadder;
architecture Behavioral of halfadder is
begin
s <= a(3) xo b;
cot <= a and t;
end Behavioral;
`;

describe('nameMarks', () => {
  it('names every undeclared name of a file at once, where a run stops at the first', () => {
    const marks = marksOf(vhdl('f1', 'halfadder.vhd', BROKEN));
    expect(marks.map((mark) => [mark.line, mark.severity])).toEqual([[11, 'error'], [12, 'error']]);
    expect(marks[0]?.messages.map((message) => message.message)).toEqual([
      adviceText.indexOutOfRange('a', '3', '1 downto 0'),
      // Two letters is too short to suggest a correction: `xo` names the operator, not `xor`.
      adviceText.undeclaredAlone('xo'),
    ]);
    expect(marks[1]?.messages[0]?.message).toBe(adviceText.undeclaredAlone('t'));
  });

  it('judges a name against the other files of the project', () => {
    const alu = vhdl('f1', 'alu.vhd', `library ieee;
use ieee.std_logic_1164.all;
entity alu is
    port (a, b : in std_logic; y : out std_logic);
end entity;
architecture rtl of alu is
begin
    y <= a and b;
end architecture;
`);
    const tb = vhdl('f2', 'alu_tb.vhd', `library ieee;
use ieee.std_logic_1164.all;
entity alu_tb is
end entity;
architecture sim of alu_tb is
    signal a, b, y : std_logic;
begin
    dut : alu port map (a => a, b => b, y => y);
end architecture;
`);
    expect(marksOf(tb, [alu, tb])).toEqual([]);
    // Alone, the instantiated component is unknown: GHDL would say so too.
    expect(marksOf(tb, [tb]).map((mark) => mark.line)).toEqual([8]);
  });

  it('says nothing about a file that uses a package it cannot see', () => {
    const fixed = vhdl('f1', 'scaled.vhd', `library ieee;
use ieee.fixed_pkg.all;
entity scaled is
    port (x : in ufixed(3 downto 0); y : out sfixed(3 downto 0));
end entity;
`);
    expect(marksOf(fixed)).toEqual([]);
  });

  it('says nothing about a work package that is not in the project', () => {
    const tb = vhdl('f1', 'tb.vhd', `library ieee;
use ieee.std_logic_1164.all;
use work.missing_pkg.all;
entity tb is
end entity;
architecture sim of tb is
    signal state : StateType;
begin
end architecture;
`);
    expect(marksOf(tb)).toEqual([]);
  });

  it('checks a work package the project does declare', () => {
    const pkg = vhdl('f1', 'pkg.vhd', `package pkg is
    type StateType is (IDLE, RUN);
end package;
`);
    const tb = vhdl('f2', 'tb.vhd', `library ieee;
use ieee.std_logic_1164.all;
use work.pkg.all;
entity tb is
end entity;
architecture sim of tb is
    signal state : StateType := IDLE;
begin
    state <= RUNN;
end architecture;
`);
    expect(marksOf(tb, [pkg, tb]).map((mark) => mark.line)).toEqual([9]);
  });

  it('marks a name after a label colon, which declares nothing', () => {
    const design = vhdl('f1', 'design.vhd', `library ieee;
use ieee.std_logic_1164.all;
entity top is
    port (a, b : in std_logic; y : out std_logic);
end entity;
architecture rtl of top is
begin
    u1 : and_gate port map (a => a, b => b, y => y);
end architecture;
`);
    expect(marksOf(design).map((mark) => mark.line)).toEqual([8]);
  });

  it('reads a literal index against the vector the project declares', () => {
    const design = vhdl('f1', 'design.vhd', `library ieee;
use ieee.std_logic_1164.all;
entity top is
    port (v : in std_logic_vector(7 downto 0); y : out std_logic);
end entity;
architecture rtl of top is
    signal low : std_logic_vector(0 to 3);
begin
    y <= v(0) and v(7) and low(3);
    y <= v(8);
end architecture;
`);
    expect(marksOf(design).map((mark) => [mark.line, mark.severity])).toEqual([[10, 'warning']]);
  });

  it('has nothing to say about Verilog', () => {
    expect(marksOf(vhdl('f1', 'design.v', 'module m; wire w; endmodule\n'))).toEqual([]);
  });
});

/** `name:line message`, for a test failure that says which handout code it disagrees with. */
const spoken = (files: readonly CheckedFile[], judge: (file: CheckedFile) => readonly LineDiagnostic[]) =>
  files.flatMap((file) =>
    judge(file).flatMap((mark) =>
      mark.messages.map((message) => `${file.name}:${mark.line} ${message.severity} ${message.message}`),
    ),
  );

describe('the examples the app ships', () => {
  it('leaves every built-in example alone, on its own and with the whole project', () => {
    const builtIn = EXAMPLE_FILES.filter((file) => file.folder === 'vhdl');
    expect(spoken(builtIn, (file) => marksOf(file))).toEqual([]);
    expect(spoken(builtIn, (file) => marksOf(file, builtIn))).toEqual([]);
  });

  it('leaves every board example alone, on its own and with its board', () => {
    for (const { board, files } of boardProjects()) {
      expect({ board, said: spoken(files, (file) => marksOf(file)) }).toEqual({ board, said: [] });
      expect({ board, said: spoken(files, (file) => marksOf(file, files)) }).toEqual({ board, said: [] });
    }
  });
});
