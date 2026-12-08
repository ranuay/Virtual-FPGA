// SPDX-License-Identifier: GPL-2.0-only
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { parseNetlist, type SchematicWire } from './netlist.js';

/** Trimmed from `ghdl synth --out=vhdl`: a hierarchy, shared terms, a `case`, a register. */
const NETLIST = `
entity top is
  port ( a, b, clk : in std_logic; sel : in std_logic_vector (1 downto 0);
    y : out std_logic_vector (1 downto 0); q : out std_logic );
end top;
entity leaf is
  port ( a : in std_logic; b : in std_logic; y : out std_logic );
end entity leaf;
architecture rtl of leaf is
  signal n1_o : std_logic;
  signal n2_o : std_logic;
  signal n3_o : std_logic;
  signal n4_o : std_logic;
  signal n5_o : std_logic;
begin
  y <= n5_o;
  n1_o <= not a;
  n2_o <= n1_o and b;
  n3_o <= not a;
  n4_o <= n3_o and b;
  n5_o <= n2_o or n4_o;
end rtl;
architecture rtl of top is
  signal u_c_y : std_logic;
  signal d : std_logic;
  signal n6_q : std_logic;
  signal n7_o : std_logic;
  signal n8_o : std_logic;
  signal n9_o : std_logic;
  signal n10_o : std_logic;
  signal n11_o : std_logic;
  signal n12_o : std_logic_vector (3 downto 0);
  signal n13_o : std_logic_vector (1 downto 0);
begin
  y <= n13_o;
  q <= n6_q;
  d <= u_c_y;
  u : entity work.leaf port map (
    a => a,
    b => b,
    y => u_c_y);
  process (clk)
  begin
    if rising_edge (clk) then
      n6_q <= d;
    end if;
  end process;
  n7_o <= '1' when sel = "00" else '0';
  n8_o <= '1' when sel = "01" else '0';
  n9_o <= '1' when sel = "10" else '0';
  n10_o <= '1' when sel = "11" else '0';
  n12_o <= n10_o & n9_o & n8_o & n7_o;
  with n12_o select n13_o <=
    "11" when "1000",
    '0' & a when "0100",
    '0' & b when "0010",
    a & b when "0001",
    "XX" when others;
end rtl;
`;

const links = (wire: SchematicWire, to: string): string[] => {
  const names = new Map(wire.nodes.map((node) => [node.id, node.name]));
  const target = wire.nodes.find((node) => node.name === to);
  return wire.edges
    .filter((edge) => edge.to === target?.id)
    .map((edge) => `${edge.toPin}<${names.get(edge.from)}.${edge.fromPin}[${edge.width}]`);
};

describe('parseNetlist', () => {
  const top = parseNetlist(NETLIST, 'top');

  test('keeps the instance, with its implementation inside it', () => {
    const leaf = top.nodes.find((node) => node.name === 'u');
    assert.equal(leaf?.kind, 'component');
    assert.equal(leaf?.child?.top, 'leaf');
    assert.deepEqual(links(top, 'u'), ['a<a.a[1]', 'b<b.b[1]']);
  });

  test('shares identical terms and names cells the way Vivado does', () => {
    const leaf = top.nodes.find((node) => node.name === 'u')?.child;
    const cells = leaf?.nodes.filter((node) => node.kind === 'cell').map((node) => `${node.name}:${node.op}`);
    assert.deepEqual(cells?.sort(), ['y0_i:AND', 'y1_i:INV', 'y_i:OR']);
  });

  test('draws a case statement as one mux, inputs in choice order', () => {
    assert.equal(top.nodes.filter((node) => node.op === 'MUX').length, 1);
    assert.equal(top.nodes.some((node) => node.op === 'EQ'), false);
    assert.deepEqual(links(top, 'y_i'), [
      'I0<b.b[1]', 'I0<a.a[1]',
      'I1<b.b[1]', 'I1<0.O[1]',
      'I2<a.a[1]', 'I2<0.O[1]',
      'I3<1.O[2]',
      'S<sel.sel[2]',
    ]);
  });

  test('connects names GHDL spells in different cases, and its constants', () => {
    const wire = parseNetlist(`
entity Mixed is
  port ( SW : in std_logic; LED : out std_logic; DP : out std_logic );
end entity;
architecture rtl of mixed is
  signal wrap_SW : std_logic;
  constant n1_o : std_logic := '1';
begin
  wrap_sw <= sw;
  led <= wrap_SW;
  dp <= n1_o;
end rtl;
`, 'mixed');
    assert.deepEqual(links(wire, 'LED'), ['LED<SW.SW[1]']);
    assert.deepEqual(links(wire, 'DP'), ['DP<1.O[1]']);
  });

  test('draws a clocked assignment as a register', () => {
    const register = top.nodes.find((node) => node.op === 'REG');
    assert.deepEqual(links(top, register?.name ?? ''), ['C<clk.clk[1]', 'D<u.y[1]']);
  });
});
