// SPDX-License-Identifier: GPL-2.0-only
// Copyright (C) 2026 Rune Langøy
/**
 * I/O Planning's wiring as a Vivado `.xdc` — the other half of `xdcImport.ts` (PRD.md
 * § 7.6, § 22.3: the student may "melihat file `.xdc` hasil mapping"). Each port row
 * becomes the lines Vivado's own master XDC writes, one per design bit:
 *
 *   set_property -dict { PACKAGE_PIN J15 IOSTANDARD LVCMOS33 } [get_ports { SW[0] }]
 *
 * so a project saved from here opens in Vivado with its pins already placed instead of
 * being retyped in the real I/O Planning.
 *
 * The package pins are the board file's `pins` table (`parsePins.ts`), the same one the
 * panel shows, so a board that names none writes no line: an XDC that guesses a pin is
 * worse than no XDC at all.
 */
import { pinsOf } from './parsePins';
import type { BoardPins } from './types';

/**
 * The I/O standard the pin tables belong to: the Xilinx boards are 3.3 V throughout
 * (PRD.md § 7.6, "LVCMOS33 pada Nexys A7"). A board without a pin table never reaches it.
 */
const IOSTANDARD = 'LVCMOS33';

/** One I/O Planning row, as the `FLOW` frame sends it (`FlowWirePort`). */
export interface XdcPort {
  /** As the design spells it. */
  readonly name: string;
  /** Bits; absent when the port reader could not tell, which leaves it out of the file. */
  readonly width?: number;
  /** The board port I/O Planning wrote as this port's constraint (§ 7.6). */
  readonly constraint?: string;
  /** The board port the student pinned it to, which wins over the constraint until it is written. */
  readonly pin?: string;
  /** A word pin's board ports (`CA`…`DP`), least significant first. */
  readonly bits?: readonly string[];
}

/** What the file says it is for, in its comment lines. */
export interface XdcHeader {
  /** The board's name as the student reads it: `Nexys A7`. */
  readonly board: string;
  /** The top file's name, which names the constraint set. */
  readonly top: string;
}

/** A port the file leaves out, and why, for the panel to report. */
export interface XdcMissing {
  readonly port: string;
  readonly reason: string;
}

export interface XdcFile {
  /** The whole file: its comment lines, then one `set_property` per design bit. */
  readonly text: string;
  /** The ports that got at least one line, in row order. */
  readonly placed: readonly string[];
  /** How many bits the file constrains, i.e. its `set_property` lines. */
  readonly pins: number;
  /** The ports left out, and why. */
  readonly missing: readonly XdcMissing[];
}

/** `alu.xdc` for `alu.vhd`: Vivado names a constraint set after the top it constrains. */
export function xdcFileName(top: string): string {
  const base = top.replace(/\.[^./\\]*$/, '');
  return `${base === '' ? 'constraints' : base}.xdc`;
}

/** The `.xdc` for `ports`, against the board's pin table. */
export function writeXdc(ports: readonly XdcPort[], pins: BoardPins, header: XdcHeader): XdcFile {
  const rows = ports.map((port) => ({ port, lines: linesFor(port, pins) }));
  const lines = rows.flatMap((row) => row.lines);
  const placed = rows.filter((row) => row.lines.length > 0).map((row) => row.port.name);
  const missing = rows.filter((row) => row.lines.length === 0).map((row) => ({ port: row.port.name, reason: missingReason(row.port) }));
  const comments = headerLines(header, { ports: placed.length, pins: lines.length, missing });
  return { text: `${[...comments, ...lines].join('\n')}\n`, placed, pins: lines.length, missing };
}

/** One port's `set_property` lines, bit 0 first; none when the board names no pins for it. */
function linesFor(port: XdcPort, pins: BoardPins): string[] {
  const list = portPins(port, pins);
  if (list === undefined) return [];
  const width = port.width ?? 1;
  return list.map((pin, index) => propertyLine(designBit(port.name, width, index), pin));
}

/**
 * The package pins of one row, in the design port's bit order: a word's own bits, or the
 * board port the row names (`SW[7:0]`, `CLK100MHZ`). Undefined when the pin table does not
 * cover the port exactly — a short list would constrain some of its bits and leave the
 * rest to Vivado's default, which is the mistake this file exists to prevent.
 */
function portPins(port: XdcPort, pins: BoardPins): readonly string[] | undefined {
  const width = port.width ?? 1;
  if (port.bits === undefined) return pinsOf(pins, port.pin ?? port.constraint, width);
  const list = port.bits.map((bit) => pinsOf(pins, bit, 1) ?? []);
  if (list.length !== width || list.some((entry) => entry.length !== 1)) return undefined;
  return list.flat();
}

/** `sw[3]` for a bit of a vector, `clk` for a one-bit port. */
function designBit(name: string, width: number, index: number): string {
  return width === 1 ? name : `${name}[${index}]`;
}

/** One bit's constraint, in the shape Vivado 2020.2 writes and `xdcImport.ts` reads. */
function propertyLine(port: string, pin: string): string {
  return `set_property -dict { PACKAGE_PIN ${pin} IOSTANDARD ${IOSTANDARD} } [get_ports { ${port} }]`;
}

/** Why a row wrote no line: no board port at all, or a board port the pin table does not cover. */
function missingReason(port: XdcPort): string {
  const target = port.pin ?? port.constraint;
  if (target === undefined) return 'no board port in I/O Planning';
  return `the board names no package pins for ${target}`;
}

/** The file's opening comments: what it is, how much of the design it covers, and what it leaves out. */
function headerLines({ board, top }: XdcHeader, counts: { ports: number; pins: number; missing: readonly XdcMissing[] }): string[] {
  const lines = [
    `# ${board} I/O constraints for ${top}, written by the ACSL Virtual FPGA Lab.`,
    `# ${plural(counts.ports, 'port')} on ${plural(counts.pins, 'package pin')}: add this file to the Vivado project as a constraint set.`,
  ];
  if (counts.missing.length > 0) lines.push(`# No package pin, so not written: ${counts.missing.map((entry) => entry.port).join(', ')}.`);
  return lines;
}

/** `1 port`, `3 ports`. */
function plural(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? '' : 's'}`;
}
