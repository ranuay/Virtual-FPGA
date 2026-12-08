// SPDX-License-Identifier: GPL-2.0-only
/** The Bab 7 ALU's schematic from a real GHDL run: the hierarchy comes from the sources. */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { schematicOf } from '../engines/ghdlEngine.js';
import type { SchematicWire } from '../engines/netlist.js';
import { requireTool } from '../testSupport/requireTool.js';

const ghdl = requireTool('ghdl');
const EXAMPLES = join(process.cwd(), '..', 'src', 'components', 'workbench', 'boardExamples', 'nexys-a7', 'vhdl');
const FILES = ['halfadder', 'fulladder', 'fullsubtractor', 'adder_3bit', 'subtractor_3bit', 'multiplier_3bit', 'comparator_3bit', 'alu'];

const childOf = (wire: SchematicWire, name: string): SchematicWire => {
  const child = wire.nodes.find((node) => node.name === name)?.child;
  assert.ok(child !== undefined, `${name} has no implementation`);
  return child;
};

describe('the Bab 7 ALU schematic', { skip: ghdl.skip }, () => {
  test('expands down to the gates of fullsubtractor and halfadder', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'alu-sch-'));
    try {
      for (const name of FILES) {
        copyFileSync(join(EXAMPLES, `${name}.vhd`), join(dir, `${name}.vhd`));
        execFileSync(ghdl.exe as string, ['-a', '--std=08', '-fsynopsys', `${name}.vhd`], { cwd: dir });
      }
      const alu = await schematicOf(dir, 'alu');
      assert.ok(typeof alu !== 'string', String(alu));
      const gates = (wire: SchematicWire): string[] => wire.nodes.filter((node) => node.kind === 'cell').map((node) => node.op).sort();
      assert.deepEqual(gates(alu), ['MUX']);
      assert.deepEqual(gates(childOf(childOf(alu, 'alu2'), 'fs2')), ['AND', 'AND', 'AND', 'INV', 'OR', 'OR', 'XOR', 'XOR']);
      assert.deepEqual(gates(childOf(childOf(childOf(alu, 'alu1'), 'fa2'), 'ha1')), ['AND', 'XOR']);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
