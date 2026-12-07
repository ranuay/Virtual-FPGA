// SPDX-License-Identifier: GPL-2.0-only
// Copyright (C) 2026 Rune Langøy

/** I/O Planning's wiring written as a Vivado `.xdc` (PRD.md § 7.6). */

import { describe, expect, it } from 'vitest';
import { builtInBoard } from './boardCatalog';
import { readXdc } from './xdcImport';
import { writeXdc, xdcFileName, type XdcPort } from './xdcExport';

const PINS = builtInBoard('nexys-a7').pins;
const HEADER = { board: 'Nexys A7', top: 'Nexys_A7.vhd' };

const lines = (text: string): string[] => text.split('\n').filter((line) => line.startsWith('set_property'));
const file = (ports: readonly XdcPort[]) => writeXdc(ports, PINS, HEADER);

describe('writeXdc', () => {
  it('writes one line per design bit, bit 0 first, for a port pinned to a slice of a board word', () => {
    const { text, placed, pins } = file([{ name: 'sw', width: 4, pin: 'SW[3:0]' }]);
    expect(lines(text)).toEqual([
      'set_property -dict { PACKAGE_PIN J15 IOSTANDARD LVCMOS33 } [get_ports { sw[0] }]',
      'set_property -dict { PACKAGE_PIN L16 IOSTANDARD LVCMOS33 } [get_ports { sw[1] }]',
      'set_property -dict { PACKAGE_PIN M13 IOSTANDARD LVCMOS33 } [get_ports { sw[2] }]',
      'set_property -dict { PACKAGE_PIN R15 IOSTANDARD LVCMOS33 } [get_ports { sw[3] }]',
    ]);
    expect(placed).toEqual(['sw']);
    expect(pins).toBe(4);
  });

  it('keeps a word pinned bit by bit in the design port’s order', () => {
    // The display's segments: `seg[0]` on CA … `seg[7]` on DP, as the panel's own rows hold them.
    const bits = ['CA', 'CB', 'CC', 'CD', 'CE', 'CF', 'CG', 'DP'];
    const { text } = file([{ name: 'seg', width: 8, bits }]);
    expect(lines(text)).toEqual([
      'set_property -dict { PACKAGE_PIN T10 IOSTANDARD LVCMOS33 } [get_ports { seg[0] }]',
      'set_property -dict { PACKAGE_PIN R10 IOSTANDARD LVCMOS33 } [get_ports { seg[1] }]',
      'set_property -dict { PACKAGE_PIN K16 IOSTANDARD LVCMOS33 } [get_ports { seg[2] }]',
      'set_property -dict { PACKAGE_PIN K13 IOSTANDARD LVCMOS33 } [get_ports { seg[3] }]',
      'set_property -dict { PACKAGE_PIN P15 IOSTANDARD LVCMOS33 } [get_ports { seg[4] }]',
      'set_property -dict { PACKAGE_PIN T11 IOSTANDARD LVCMOS33 } [get_ports { seg[5] }]',
      'set_property -dict { PACKAGE_PIN L18 IOSTANDARD LVCMOS33 } [get_ports { seg[6] }]',
      'set_property -dict { PACKAGE_PIN H15 IOSTANDARD LVCMOS33 } [get_ports { seg[7] }]',
    ]);
  });

  it('writes a one-bit port without a bit index, and reads its constraint when nothing is pinned', () => {
    const { text } = file([
      { name: 'clk', width: 1, constraint: 'CLK100MHZ' },
      { name: 'run', pin: 'BTNC' },
    ]);
    expect(lines(text)).toEqual([
      'set_property -dict { PACKAGE_PIN E3 IOSTANDARD LVCMOS33 } [get_ports { clk }]',
      'set_property -dict { PACKAGE_PIN N17 IOSTANDARD LVCMOS33 } [get_ports { run }]',
    ]);
  });

  it('reports a port with no board port, and one the pin table does not cover, instead of writing half of it', () => {
    const { text, placed, missing } = file([
      { name: 'led', width: 3, pin: 'LED[2:0]' },
      { name: 'loose', width: 1 },
      { name: 'sw', width: 20, pin: 'SW[19:0]' },
    ]);
    expect(placed).toEqual(['led']);
    expect(lines(text)).toHaveLength(3);
    expect(missing).toEqual([
      { port: 'loose', reason: 'no board port in I/O Planning' },
      { port: 'sw', reason: 'the board names no package pins for SW[19:0]' },
    ]);
    expect(text).toContain('# No package pin, so not written: loose, sw.');
  });

  it('names the board, the top file and the count in its comment lines', () => {
    const { text } = file([{ name: 'sw', width: 2, pin: 'SW[1:0]' }]);
    expect(text).toMatch(/^# Nexys A7 I\/O constraints for Nexys_A7\.vhd, written by the ACSL Virtual FPGA Lab\.\n/);
    expect(text).toContain('# 1 port on 2 package pins: add this file to the Vivado project as a constraint set.\n');
    expect(text.endsWith('\n')).toBe(true);
  });

  it('round-trips through the importer: the pins I/O Planning wrote are the pins it reads back', () => {
    const ports: XdcPort[] = [
      { name: 'sw', width: 3, pin: 'SW[2:0]' },
      { name: 'seg', width: 8, bits: ['CA', 'CB', 'CC', 'CD', 'CE', 'CF', 'CG', 'DP'] },
      { name: 'clk', width: 1, pin: 'CLK100MHZ' },
    ];
    const read = readXdc(file(ports).text, PINS);
    expect(read.problems).toEqual([]);
    expect(read.pins).toEqual([
      { port: 'sw', spec: 'sw[0],sw[1],sw[2]', packagePins: ['J15', 'L16', 'M13'] },
      { port: 'seg', spec: 'ca,cb,cc,cd,ce,cf,cg,dp', packagePins: ['T10', 'R10', 'K16', 'K13', 'P15', 'T11', 'L18', 'H15'] },
      { port: 'clk', spec: 'clk100mhz', packagePins: ['E3'] },
    ]);
  });
});

describe('xdcFileName', () => {
  it('names the constraint set after the top file, whatever its extension', () => {
    expect(xdcFileName('Nexys_A7.vhd')).toBe('Nexys_A7.xdc');
    expect(xdcFileName('alu.VHDL')).toBe('alu.xdc');
    expect(xdcFileName('top')).toBe('top.xdc');
    expect(xdcFileName('.vhd')).toBe('constraints.xdc');
  });
});
