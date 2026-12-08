// SPDX-License-Identifier: GPL-2.0-only
// Copyright (C) 2026 Rune Langøy

import { describe, expect, it } from 'vitest';
import { topChoice } from './topFileChoice';
import type { FileRow } from './fileRows';

const row = (over: Partial<FileRow> = {}): FileRow => ({
  id: 'f1',
  name: 'Nexys_A7.vhd',
  folder: 'vhdl',
  role: undefined,
  shown: false,
  isTop: false,
  problems: { errors: 0, warnings: 0 },
  ...over,
});

describe('topChoice', () => {
  it('offers Set Top-File on a design file that is not the top', () => {
    expect(topChoice(row(), false)).toEqual({ checked: false, disabled: false, title: 'Set Top-File' });
  });

  it('is checked and disabled on the file Start runs', () => {
    expect(topChoice(row({ isTop: true }), false)).toEqual({ checked: true, disabled: true, title: 'Top-File' });
  });

  it('is disabled with the reason while a simulation holds the top', () => {
    expect(topChoice(row(), true)).toEqual({
      checked: false,
      disabled: true,
      title: 'Stop the simulation to change the Top-File',
    });
  });

  it('stays checked, not unlocked, on the top file during a run', () => {
    expect(topChoice(row({ isTop: true }), true)).toEqual({ checked: true, disabled: true, title: 'Top-File' });
  });

  it('exists for verilog/ as well as vhdl/', () => {
    expect(topChoice(row({ folder: 'verilog', name: 'blink.v' }), false)?.disabled).toBe(false);
  });

  it('is absent on a work/ testbench, which no run elaborates as top', () => {
    expect(topChoice(row({ folder: 'work', name: 'tb_nexus.vhd' }), false)).toBeNull();
  });
});
