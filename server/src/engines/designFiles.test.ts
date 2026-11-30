// SPDX-License-Identifier: GPL-2.0-only
// Copyright (C) 2026 Rune Langøy

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { designFilesFor } from './designFiles.js';

const names = (files: readonly { name: string }[]) => files.map((f) => f.name);
const files = ['halfadder.vhd', 'fulladder.vhd', 'alu.vhd', 'alu_tb.vhd', 'and_gate_tb.vhdl'].map((name) => ({ name }));

describe('designFilesFor', () => {
  it('leaves every testbench out of a board run, keeping the design files in order', () => {
    assert.deepEqual(names(designFilesFor(files, 'alu.vhd')), ['halfadder.vhd', 'fulladder.vhd', 'alu.vhd']);
  });

  it('keeps the testbench the run was started on, so a student can run their own', () => {
    assert.deepEqual(names(designFilesFor(files, 'alu_tb.vhd')), ['halfadder.vhd', 'fulladder.vhd', 'alu.vhd', 'alu_tb.vhd']);
  });

  it('matches names regardless of case and either VHDL extension', () => {
    assert.deepEqual(names(designFilesFor(files, 'ALU_TB.VHD')), ['halfadder.vhd', 'fulladder.vhd', 'alu.vhd', 'alu_tb.vhd']);
    assert.deepEqual(names(designFilesFor(files, undefined)), ['halfadder.vhd', 'fulladder.vhd', 'alu.vhd']);
  });

  it('keeps a project of nothing but testbenches, so GHDL reports the real error', () => {
    const only = [{ name: 'alu_tb.vhd' }, { name: 'adder_tb.vhd' }];
    assert.deepEqual(names(designFilesFor(only, 'alu.vhd')), ['alu_tb.vhd', 'adder_tb.vhd']);
  });

  it('matches the _tb suffix only, not tb elsewhere in the name', () => {
    const design = [{ name: 'tb.vhd' }, { name: 'tb_core.vhd' }, { name: 'adder_tb_extra.vhd' }];
    assert.deepEqual(names(designFilesFor(design, 'tb.vhd')), ['tb.vhd', 'tb_core.vhd', 'adder_tb_extra.vhd']);
  });
});
