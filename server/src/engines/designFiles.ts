// SPDX-License-Identifier: GPL-2.0-only
// Copyright (C) 2026 Rune Langøy

/**
 * Which of a project's files a board run analyses (`PRD.md` § 7.4, § 9.1).
 *
 * A hierarchical design is a folder of files: leaf components, the entities above them,
 * and the top module — and, alongside them, the project's own testbenches, which the
 * student keeps to run on their own. GHDL would analyse those too, and a testbench that
 * instantiates a component whose ports have since been renamed fails analysis, taking the
 * whole run down with it before the board testbench is even built. The board run builds
 * its own `hdl_board_tb` and never instantiates the student's testbenches, so they are
 * left unanalysed — unless one of them is the file the run was started on, which is how a
 * student runs their own testbench.
 *
 * The `_tb` suffix is the convention `Examples/` and the handouts both use, and the same
 * one `hdl_board_tb` follows. Pure.
 */

/** A file the run does not need: a testbench that is not the design being run. */
export function isTestbenchName(name: string): boolean {
  return /_tb\.(vhd|vhdl)$/i.test(name);
}

const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/**
 * The files a run analyses: every design file, and the top file even when its own name
 * carries the testbench suffix. A project holding nothing but testbenches keeps them all,
 * so the run reports GHDL's own error instead of analysing nothing.
 */
export function designFilesFor<T extends { readonly name: string }>(
  files: readonly T[],
  topFile: string | undefined,
): readonly T[] {
  const design = files.filter((file) => !isTestbenchName(file.name) || sameName(file.name, topFile ?? ''));
  return design.length > 0 ? design : files;
}
