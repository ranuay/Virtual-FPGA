// SPDX-License-Identifier: GPL-2.0-only
/**
 * The live guard of an editor that marks a line before any run
 * (docs/editor_diagnostics_implementation_plan.md § 1, D8). Each test below is one
 * structural mistake a student actually makes, and one clean design that must stay quiet:
 * a checker that reddens correct handout code would be worse than no checker at all.
 *
 * These read `structureMarks`, the half that judges the file's own shape; the names
 * it uses are `nameCheck.test.ts`, and `liveMarks` is both halves on one line.
 */
import { describe, expect, it } from 'vitest';
import { liveMarks, structureMarks, withLiveMarks, type LiveFile } from './liveDiagnostics';

const file = (content: string, name = 'design.vhd'): LiveFile => ({ id: 'f1', name, content });
const lines = (content: string): number[] => structureMarks(file(content)).map((mark) => mark.line);
const first = (content: string): string => structureMarks(file(content))[0]?.messages[0]?.message ?? '';

/** The chapter 7 ALU as the Examples pane ships it: entity, a component, a case, a process. */
const CLEAN = `library IEEE;
use IEEE.STD_LOGIC_1164.ALL;

entity alu is
    Port ( a : in std_logic_vector (2 downto 0);
        b : in std_logic_vector (2 downto 0);
        c : in STD_LOGIC;
        sel : in std_logic_vector (1 downto 0);
        result : out std_logic_vector (5 downto 0));
end alu;

architecture Behavioral of alu is
component comparator_3bit
    Port ( a : in std_logic_vector (2 downto 0);
        b : in std_logic_vector (2 downto 0);
        less : out STD_LOGIC;
        equal : out STD_LOGIC;
        greater : out STD_LOGIC);
end component;

signal t_comp, t_adder : std_logic_vector (5 downto 0) := (others => '0');
begin
alu1 : adder_3bit port map (a=>a,b=>b,cin=>c,sum=>t_adder(2 downto 0),cout=>t_adder(3));

process (sel, t_comp, t_adder)
begin
case sel is
when "00"=>
    result<=t_adder; when "11"=>
    result<=t_comp; when others=>
    result<="000000";
end case;
end process;
end Behavioral;
`;

describe('structureMarks', () => {
  it('leaves the handout ALU alone', () => {
    expect(structureMarks(file(CLEAN))).toEqual([]);
  });

  it('marks a string literal that never closes, on its own line', () => {
    expect(lines('signal s : std_logic := "1;\n')).toEqual([1]);
    expect(first('signal s : std_logic := "1;\n')).toContain('never closed');
  });

  it('marks a ) that closes nothing', () => {
    expect(first('x <= a);\n')).toContain("no '(' is open");
  });

  it('marks the ( that is never closed, where it was opened', () => {
    expect(lines('x <= f(a,\n  b;\n')).toEqual([1]);
    expect(first('x <= f(a,\n  b;\n')).toContain("'(' is never closed");
  });

  it('marks a process that an end of the architecture leaves open', () => {
    const design = `architecture rtl of top is
begin
p : process (clk)
begin
end rtl;
`;
    expect(lines(design)).toEqual([3]);
    expect(first(design)).toContain("'process' is never closed");
  });

  it('marks end if when no if is open, naming the region it would have closed', () => {
    const design = `architecture rtl of top is
begin
case sel is
when others => x <= '0';
end if;
end rtl;
`;
    expect(structureMarks(file(design)).map((mark) => [mark.line, mark.messages[0]?.message])).toEqual([
      [3, "this 'case' is never closed: no 'end case;' below it"],
      [5, "'end if;' does not close the 'case' opened on line 3"],
    ]);
  });

  it('marks an assignment whose right-hand side is missing', () => {
    expect(first('x <=\n')).toContain('nothing after it');
  });

  it('leaves a right-hand side that continues on the next line alone', () => {
    expect(lines('x <=\n  a and b;\n')).toEqual([]);
  });

  it('marks an end that lost its semicolon', () => {
    const design = `architecture rtl of top is
begin
if a = b then
  x <= '1';
end if
end rtl;
`;
    expect(lines(design)).toEqual([5]);
    expect(first(design)).toContain("needs its ';'");
  });

  it('marks an assignment that lost its semicolon when the next keyword cannot continue it', () => {
    const design = `architecture rtl of top is
begin
cout <= a and b
end rtl;
`;
    expect(lines(design)).toEqual([3]);
    expect(first(design)).toContain("this assignment has no ';': 'end' cannot continue it");
  });

  it('does not read a comparison or a conditional assignment as a statement cut short', () => {
    const design = `architecture rtl of top is
begin
  if a <= b then
    y <= a when c = '1'
      else b;
  elsif a <= b then
  end if;
end rtl;
`;
    expect(structureMarks(file(design))).toEqual([]);
  });

  it('reads a subprogram declaration without a body as no region at all', () => {
    expect(lines(`package p is
  function f (x : integer) return integer;
end package;
`)).toEqual([]);
  });

  it('does not read an if that opens a generate as an if of its own', () => {
    expect(lines(`architecture rtl of top is
begin
gen : if c = '1' generate
  x <= '1';
end generate;
end rtl;
`)).toEqual([]);
  });

  it('does not read a component instance of an entity as a design unit', () => {
    expect(lines(`architecture rtl of top is
begin
u1 : entity work.alu port map (a => a, y => y);
end rtl;
`)).toEqual([]);
  });

  it('has nothing to say about Verilog', () => {
    expect(structureMarks(file('module m; endmodule\n', 'design.v'))).toEqual([]);
  });

  it('reports the deepest region that never closes, not every enclosing one', () => {
    const design = `entity top is
end top;
architecture rtl of top is
begin
if a = b then
  x <= '1';
`;
    expect(structureMarks(file(design)).map((mark) => [mark.line, mark.messages[0]?.message])).toEqual(
      [[5, expect.stringContaining("'if' is never closed")]],
    );
  });
});

describe('liveMarks', () => {
  it('puts what a line\'s shape says and the names it uses on one mark', () => {
    const marks = liveMarks(file(`architecture rtl of top is
begin
  x <= a);
end rtl;
`));
    expect(marks.map((mark) => mark.line)).toEqual([3]);
    expect(marks[0]?.messages.map((message) => message.message)).toEqual([
      expect.stringContaining("no '(' is open"),
      expect.stringContaining('`x` is not declared'),
      expect.stringContaining('`a` is not declared'),
    ]);
  });
});

describe('withLiveMarks', () => {
  const broken = file('x <= a);\n');
  const clean = file(`library ieee;
use ieee.std_logic_1164.all;
entity gate is
    port (a, b : in std_logic; y : out std_logic);
end entity;
architecture rtl of gate is
begin
    y <= a and b;
end architecture;
`);

  it('keeps a run verdict where the run already spoke about the file', () => {
    const run = { f1: [{ line: 9, severity: 'error' as const, messages: [{ severity: 'error' as const, message: 'GHDL said so', details: [] }] }] };
    expect(withLiveMarks(run, [broken]).f1).toBe(run.f1);
  });

  it('fills a file the run has not spoken about, and leaves a clean one out', () => {
    const marks = withLiveMarks({}, [broken, { ...clean, id: 'f2' }]);
    expect(Object.keys(marks)).toEqual(['f1']);
    expect(marks.f1?.map((mark) => mark.line)).toEqual([1]);
  });
});