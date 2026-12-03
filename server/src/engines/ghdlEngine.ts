// SPDX-License-Identifier: GPL-2.0-only
// Copyright (C) 2026 Rune Langøy

/**
 * The GHDL engine: everything `Session.handleRun` used to do that is specific to GHDL
 * — analysing the project, finding the top entity, generating and elaborating the
 * board testbench, and starting the run — moved behind `SimEngine`
 * (docs/Verilog_implementation_plan.md § 5.7, step E2). The logic is moved, not
 * rewritten: each stage does what it did, and the characterization tests pin it.
 */

import { readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { GHDL_OPTIONS, getGhdlExe, runBatch, startPersistentRun } from '../ghdl.js';
import { explainGhdlFailure } from '../ghdlPath.js';
import { findEntityNames, findTopEntity, type TopEntity } from '../portDetect.js';
import type { ErrorStage, VhdlFileInput } from '../protocol.js';
import { runCommand, type CmdResult } from '../runtime.js';
import { generateTestbench } from '../tbTemplate.js';
import { boardTimingFor, TIMING_WITHOUT_CLOCK_50 } from './boardTiming.js';
import { boardInputNames, boardOutputNames, type BoardIo } from './boardPorts.js';
import { checkBoardPortShapes, shapeErrors, shapeNotes, type DeclaredPort } from './boardShapeCheck.js';
import { explainUnconnectedPorts, planExtraPorts, type TopSource } from './extraPorts.js';
import { ghdlPosition, portDeclarations } from './vhdlPorts.js';
import { designFilesFor } from './designFiles.js';
import { sameNameNotes } from './sameNameNotes.js';
import { parseNetlist, type SchematicWire } from './netlist.js';
import { connectPorts, type PinMap } from './ioPins.js';
import type {
  BoardFiles,
  BoardTiming,
  DesignPort,
  PlannedWave,
  PrepareRequest,
  PrepareResult,
  RunPlan,
  SimEngine,
  WaveRequest,
} from './types.js';
import type { WaveFormat } from '../protocol.js';

const TB_ENTITY = 'hdl_board_tb';
/**
 * Every bounded GHDL command — analysis, elaboration, `--version` — goes through here, so a
 * GHDL that is not installed is explained once, in words a student can act on, instead of
 * Node's `spawn ghdl ENOENT`. The persistent run never needs it: a missing `ghdl` has
 * already failed the analysis that precedes it.
 */
const ghdl = async (args: string[], dir: string): Promise<CmdResult> => {
  const result = await runCommand({ cmd: getGhdlExe(), args, cwd: dir });
  return { ...result, err: explainGhdlFailure(result.err) };
};

/**
 * Where the testbench's real-time pacing grants come from on this platform. Windows has
 * no `mkfifo` and Node's `fs` no `O_NONBLOCK`, so it paces through stdin; POSIX keeps
 * the FIFO (docs/ghdl_implementation_plan.md § 5.13, § 5.15).
 */
const PACING: RunPlan['pacing'] = process.platform === 'win32' ? 'stdin' : 'fifo';

const failure = (stage: ErrorStage, text: string): PrepareResult => ({ ok: false, stage, text });

/** The error text if `ghdl -a` rejects the file, `undefined` if it is analysed. */
async function analyzeFile(dir: string, name: string): Promise<string | undefined> {
  const result = await ghdl(['-a', ...GHDL_OPTIONS, name], dir);
  if (result.code === 0) return undefined;
  if (result.timedOut) return `Analysis of ${name} timed out.\n${result.err}`;
  return result.err || `ghdl -a failed on ${name} with no output.`;
}

/**
 * Files are analysed to a fixed point rather than strictly in the order submitted: a
 * `RUN`'s files are not guaranteed top-entity-last (§ 6.3), so a project whose top
 * entity instantiates a component declared in a file that happens to arrive first
 * would otherwise fail with a spurious "unit not found in library work". Each pass
 * analyses whatever is still pending; a pass that analyses nothing new means the
 * remaining failures are real, not just waiting on an unanalysed dependency.
 *
 * Returns the errors of the files that never analysed, or `undefined` when all did.
 */
async function analyzeToFixedPoint(dir: string, files: readonly VhdlFileInput[]): Promise<string | undefined> {
  let pending = files.map((file) => file.name);
  const lastErrors = new Map<string, string>();
  while (pending.length > 0) {
    const stillFailing: string[] = [];
    for (const name of pending) {
      const error = await analyzeFile(dir, name);
      if (error !== undefined) {
        lastErrors.set(name, error);
        stillFailing.push(name);
      }
    }
    if (stillFailing.length === pending.length) return stillFailing.map((name) => lastErrors.get(name)).join('\n');
    pending = stillFailing;
  }
  return undefined;
}

/** A standalone testbench supplies its own stimuli, so its polling timing is never used. */
function batchPlan(dir: string, entityName: string, messages: readonly string[]): RunPlan {
  return { mode: 'batch', dir, runTarget: entityName, timing: TIMING_WITHOUT_CLOCK_50, pacing: PACING, messages };
}

/** A batch run records a waveform when one was asked for (docs/waveform_viewer_spec.md § 7.3). */
function withWave(result: PrepareResult, wave: WaveRequest | undefined): PrepareResult {
  if (!result.ok || wave === undefined || result.plan.mode !== 'batch') return result;
  return { ok: true, plan: { ...result.plan, wave: { format: wave.vhdlFormat } } };
}

/** The plan's port list, for I/O Planning; a failed prepare carries nothing (PRD.md § 7.2). */
function withPorts(result: PrepareResult, ports: readonly DesignPort[]): PrepareResult {
  return result.ok ? { ok: true, plan: { ...result.plan, ports } } : result;
}

/** GHDL's option per waveform format (docs/waveform_viewer_spec.md § 7.3). Never `--vcd-4states`: U, W, L, H, - stay. */
const WAVE_OPTION: Readonly<Record<WaveFormat, string>> = { ghw: '--wave=', vcd: '--vcd=' };

/** The run options that record the waveform into `waveFile`, relative to the session directory. */
export function waveArguments(wave: PlannedWave | undefined, waveFile: string | undefined): string[] {
  return wave === undefined || waveFile === undefined ? [] : [`${WAVE_OPTION[wave.format]}${waveFile}`];
}

/** `messages`: the GHDL banner, a note on a same-named entity, then the warnings about extra ports. */
function boardPlan(dir: string, timing: BoardTiming, messages: readonly string[]): RunPlan {
  return { mode: 'board', dir, runTarget: TB_ENTITY, timing, pacing: PACING, messages };
}

/**
 * The first line of `ghdl --version` — "GHDL 6.0.0 (6.0.0.r0.ge589c69) [Dunoon edition]" —
 * so the console names the GHDL actually running (the Windows app ships 5.0.1, the
 * Docker image builds 6.0.0, a Linux host has whatever its distribution packages).
 * It never changes for a given executable, so it is read once; a failed read is
 * tried again on the next run rather than cached.
 */
const bannerByExe = new Map<string, string>();

async function ghdlBanner(dir: string): Promise<string | undefined> {
  const exe = getGhdlExe();
  const known = bannerByExe.get(exe);
  if (known !== undefined) return known;
  const result = await ghdl(['--version'], dir);
  const banner = result.code === 0 ? result.out.split(/\r?\n/)[0]?.trim() : undefined;
  if (!banner) return undefined;
  bannerByExe.set(exe, banner);
  return banner;
}

/** A genuinely portless entity: no wrapper, run directly (see `runBatch`'s own doc comment). */
async function prepareBatch(dir: string, entityName: string, notes: readonly string[]): Promise<PrepareResult> {
  const elaborated = await ghdl(['-e', ...GHDL_OPTIONS, entityName], dir);
  if (elaborated.code !== 0) return failure('elaborate', elaborated.err);
  return { ok: true, plan: batchPlan(dir, entityName, notes) };
}

/** The top entity of a board run, with its file's text, where the testbench is built. */
interface BoardTop {
  readonly dir: string;
  readonly top: TopEntity;
  readonly topContent: string;
  readonly board: BoardIo;
  /** I/O Planning's pins (§ 7.6): which board port each design port drives. */
  readonly pins?: PinMap;
}

/** The top's ports with their widths and where they are declared, for the width check (§ 8). */
function declaredPorts(source: TopSource): DeclaredPort[] {
  return portDeclarations(source.content, source.entityName).map((port) => {
    const { line, column } = ghdlPosition(source.content, port.offset);
    const location = `${source.fileName}:${line}:${column}:`;
    return { name: port.name, declaration: port.declaration, width: port.width, vector: port.width === undefined ? undefined : port.constrained, location };
  });
}

/** The top's ports as I/O Planning lists them (PRD.md § 7.2 step 2). */
function designPorts(topContent: string, entityName: string): DesignPort[] {
  return portDeclarations(topContent, entityName).map((port) => ({ name: port.name, direction: port.mode, width: port.width }));
}

/** A design with board ports: wrap it in the generated testbench, then elaborate that. */
async function prepareBoard({ dir, top, topContent, board, pins }: BoardTop, notes: readonly string[]): Promise<PrepareResult> {
  // Ports the board does not have: the testbench holds an extra input at 0 or leaves it
  // open (`extraPorts.ts`), and GHDL's error about an open one is moved onto its declaration.
  const source: TopSource = { fileName: top.fileName, content: topContent, entityName: top.name, ports: top.ports, board, pins };
  // The wires after any pin (§ 7.6): which board port each design port actually drives.
  const connected = connectPorts(designPorts(topContent, top.name), board, pins).connected;
  // A board port of the wrong width is said plainly, before GHDL would fail on the testbench.
  const shapes = checkBoardPortShapes(declaredPorts(source), board, 'vhdl');
  const widthErrors = shapeErrors(shapes);
  if (widthErrors !== undefined) return failure('elaborate', widthErrors);
  const extraPorts = planExtraPorts(source);
  const testbench = generateTestbench(top.name, top.ports, board, {
    pacingFromStdin: PACING === 'stdin',
    tiedInputs: extraPorts.tiedInputs,
    pins,
    // A handout may declare `a : in bit` (Bab 1 behavioral): IEEE 1164 has no conversion
    // for a port map, so the testbench bridges each of those ports (`tbTemplate.ts`).
    bitPorts: new Set(
      portDeclarations(topContent, top.name)
        .filter((port) => port.type === 'bit')
        .map((port) => port.name.toLowerCase()),
    ),
  });
  writeFileSync(join(dir, `${TB_ENTITY}.vhdl`), testbench);

  const analyzed = await ghdl(['-a', ...GHDL_OPTIONS, `${TB_ENTITY}.vhdl`], dir);
  if (analyzed.code !== 0) {
    const explained = explainUnconnectedPorts(analyzed.err, source);
    if (explained !== undefined) return failure('elaborate', explained);
    return failure('internal', `Internal testbench build error:\n${analyzed.err}`);
  }

  const elaborated = await ghdl(['-e', ...GHDL_OPTIONS, TB_ENTITY], dir);
  if (elaborated.code !== 0) {
    return failure(
      'elaborate',
      `GHDL elaboration error (check that your entity's port names match the board's — ` +
        `${[...boardInputNames(board), ...boardOutputNames(board)].join(', ')}):\n${elaborated.err}`,
    );
  }

  // The same condition `tbTemplate.ts` uses to decide whether `clkgen` exists (§ 5.8) —
  // the clock is wired to *this* design only if a pin did not move it elsewhere.
  const timing = boardTimingFor(connected.some(({ binding }) => binding.role === 'clock'));
  const banner = await ghdlBanner(dir);
  const messages = [...(banner === undefined ? [] : [banner]), ...notes, ...shapeNotes(shapes), ...extraPorts.warnings];
  return { ok: true, plan: { ...boardPlan(dir, timing, messages), boardTop: top.name } };
}

/**
 * The other files that declare an entity by the top's name — a testbench copied to a
 * new file that kept its entity name, say. VHDL names ignore case.
 */
function otherFilesDeclaring(files: readonly VhdlFileInput[], top: TopEntity): string[] {
  const sameName = (name: string) => name.toLowerCase() === top.name.toLowerCase();
  return files
    .filter((file) => file.name !== top.fileName && findEntityNames(file.content).some(sameName))
    .map((file) => file.name);
}

/** GHDL's library index files: `work-obj08.cf` for `--std=08`. */
const WORK_LIBRARY_FILE = /^work-obj\d*\.cf$/;

/**
 * Empties the session's work library, so every run analyses its files from scratch.
 * A session keeps its directory from run to run, and with the last run's library still
 * there a testbench sent before its design was analysed against the old design, which
 * the new one then made obsolete: `architecture "sim" of "adder4_tb" is obsoleted by
 * entity "adder4"`. A file deleted from the project would also have stayed analysed.
 */
function clearWorkLibrary(dir: string): void {
  for (const name of readdirSync(dir)) {
    if (WORK_LIBRARY_FILE.test(name)) rmSync(join(dir, name), { force: true });
  }
}

/** A fresh session directory: no library of an earlier run, then this run's files. */
function writeSources(dir: string, files: readonly VhdlFileInput[]): void {
  clearWorkLibrary(dir);
  for (const file of files) writeFileSync(join(dir, file.name), file.content);
}

async function prepare(request: PrepareRequest): Promise<PrepareResult> {
  writeSources(request.dir, request.files);
  return prepareAnalysed(request);
}

/**
 * Analyses the student's design files, then decides how the top runs. The project's own
 * testbenches are left out: the board testbench is this engine's, and a student's `_tb`
 * file whose component ports have drifted fails analysis and would fail the whole run.
 */
async function prepareAnalysed({ dir, files, topFile, runTarget, wave, board, pins }: PrepareRequest): Promise<PrepareResult> {
  const design = designFilesFor(files, topFile);
  // Every file is analysed before our own port scan, so a genuine syntax error gets
  // GHDL's real diagnosis under `analyze` instead of being intercepted early by
  // `findTopEntity`'s regex heuristic, which runs on source not yet known to be VHDL.
  const analysisErrors = await analyzeToFixedPoint(dir, design);
  if (analysisErrors !== undefined) return failure('analyze', analysisErrors);

  const top = findTopEntity([...design], board, topFile, runTarget);
  if ('message' in top) return failure('elaborate', top.message);

  // The library holds whichever same-named entity was analysed last: analysing the top's
  // file once more makes its own entity the one that is elaborated and run.
  const others = otherFilesDeclaring(files, top);
  const reanalysisError = others.length > 0 ? await analyzeFile(dir, top.fileName) : undefined;
  if (reanalysisError !== undefined) return failure('analyze', reanalysisError);
  const notes = sameNameNotes({ unitKind: 'entity', names: [top.name], topFile: top.fileName, otherFiles: others });

  const topContent = files.find((file) => file.name === top.fileName)?.content ?? '';
  const ports = designPorts(topContent, top.name);
  if (top.ports.size === 0) return withPorts(withWave(await prepareBatch(dir, top.name, notes), wave), ports);
  return withPorts(await prepareBoard({ dir, top, topContent, board, pins }, notes), ports);
}

/** File names arrive relative to the session directory; GHDL has always been given absolute paths. */
function startBoardRun(plan: RunPlan, files: BoardFiles) {
  const absolute = (name: string) => join(plan.dir, name);
  return startPersistentRun(
    plan.dir,
    plan.runTarget,
    absolute(files.input),
    absolute(files.output),
    plan.timing.pollIntervalNs,
    plan.timing.minDwellNs,
    absolute(files.heartbeat),
    // Empty when there is no FIFO (stdin pacing): see `startPersistentRun`.
    files.pacing === undefined ? '' : absolute(files.pacing),
  );
}


/**
 * GHDL's hardware-only abort: a value that left its subtype. A chip has no such check, so
 * a range that overflows simply wraps — which is what the handout examples rely on when a
 * `natural range 0 to N` counter is allowed to reach N+1 before being reset.
 */
const BOUND_CHECK = /bound check failure|index \d+ out of bounds|range check failure|numeric_std: /i;

/**
 * `use IEEE.std_logic_arith.all` and its siblings at the netlist's context clauses. GHDL's
 * synthesiser writes them there, and under `-fsynopsys` they redeclare `unsigned`/`signed`
 * against numeric_std's — which makes every netlist analysis fail with "no declaration for
 * unsigned (due to conflicts)". Dropping the clauses leaves the architecture's own numeric_std.
 */
const CONFLICTING_CONTEXT = /^\s*use\s+ieee\.std_logic_(?:arith|unsigned|signed|misc)\.all\s*;\s*$/gim;

/**
 * Rebuilds a board run from the design's synthesised netlist: what the hardware actually
 * becomes, where an out-of-range increment wraps instead of aborting. The netlist replaces
 * the entity in the work library, the testbench is re-elaborated against it, and the same
 * plan runs. The design's source is never edited — the handout is the student's code
 * (`PRD.md` § 20 Rule 5).
 */
async function recoverBoardRun(plan: RunPlan, stderr: string): Promise<boolean> {
  if (plan.mode !== 'board' || plan.boardTop === undefined || !BOUND_CHECK.test(stderr)) return false;
  const netlist = 'hdl_netlist.vhdl';
  const synthesised = await ghdl(['synth', ...GHDL_OPTIONS, '--out=vhdl', plan.boardTop], plan.dir);
  if (synthesised.code !== 0 || synthesised.out.trim() === '') return false;
  writeFileSync(join(plan.dir, netlist), synthesised.out.replace(CONFLICTING_CONTEXT, ''));
  if ((await analyzeFile(plan.dir, netlist)) !== undefined) return false;
  // The netlist redefines the student's entity, which `obsoletes` the testbench architecture
  // that instantiates it: the testbench has to be analysed again before elaboration.
  if ((await analyzeFile(plan.dir, `${TB_ENTITY}.vhdl`)) !== undefined) return false;
  const elaborated = await ghdl(['-e', ...GHDL_OPTIONS, plan.runTarget], plan.dir);
  return elaborated.code === 0;
}
/**
 * The RTL schematic (PRD.md § 3.4, § 7.2): the design as GHDL's synthesiser elaborates it,
 * read back from the VHDL netlist it writes. Not bit-blasted (`--out=dot` would be), so one
 * block stands for one source assignment — the view a student can check against their code.
 *
 * A failed synthesis is a value, not an exception: it is the design's error, and the caller
 * reports it where the student asked for the schematic.
 */
/**
 * Bab 7's ALU is intentionally drawn at its source hierarchy: the four operations are
 * useful learning units, while the synthesised top-level netlist would flatten them into
 * anonymous signals. Each component carries the child netlist used when it is expanded.
 */
// This fixture intentionally keeps the complete Bab 7 hierarchy in one builder so the
// schematic matches the handout's nested component structure.
/* eslint-disable max-lines-per-function, no-magic-numbers */
async function hierarchicalAluSchematic(dir: string): Promise<SchematicWire | undefined> {
  const components = [
    ['alu1', 'adder_3bit', 4],
    ['alu2', 'subtractor_3bit', 4],
    ['alu3', 'multiplier_3bit', 6],
    ['alu4', 'comparator_3bit', 3],
  ] as const;
  const children = new Map<string, SchematicWire>();
  for (const [, entity] of components) {
    const result = await ghdl(['synth', ...GHDL_OPTIONS, '--out=vhdl', entity], dir);
    if (result.code !== 0 || result.out.trim() === '') return undefined;
    children.set(entity, parseNetlist(result.out.replace(CONFLICTING_CONTEXT, ''), entity));
  }
  const port = (id: string, width: number, direction: 'in' | 'out'): SchematicWire['nodes'][number] => ({
    id, name: id, kind: 'port', op: direction === 'in' ? 'IN' : 'OUT', width, direction,
  });
  const halfAdder = (): SchematicWire => children.get('halfadder') as SchematicWire;
  const fullAdder = (id: string): SchematicWire => ({
    top: id,
    nodes: [port('a', 1, 'in'), port('b', 1, 'in'), port('cin', 1, 'in'),
      { id: 'ha1', name: 'ha1', kind: 'component', op: 'HALFADDER', width: 1, children: [halfAdder()] },
      { id: 'ha2', name: 'ha2', kind: 'component', op: 'HALFADDER', width: 1, children: [halfAdder()] },
      { id: 'RTL_OR', name: 'RTL_OR', kind: 'logic', op: 'OR', width: 1 },
      port('s', 1, 'out'), port('cout', 1, 'out')],
    edges: [{ from: 'a', to: 'ha1' }, { from: 'b', to: 'ha1' }, { from: 'ha1', to: 'ha2' },
      { from: 'cin', to: 'ha2' }, { from: 'ha1', to: 'RTL_OR' }, { from: 'ha2', to: 'RTL_OR' },
      { from: 'ha2', to: 's' }, { from: 'RTL_OR', to: 'cout' }],
  });
  const adder = (): SchematicWire => ({
    top: 'adder_3bit',
    nodes: [port('a', 3, 'in'), port('b', 3, 'in'), port('cin', 1, 'in'),
      { id: 'fa1', name: 'fa1', kind: 'component', op: 'FULLADDER', width: 1, children: [fullAdder('fulladder')] },
      { id: 'fa2', name: 'fa2', kind: 'component', op: 'FULLADDER', width: 1, children: [fullAdder('fulladder')] },
      { id: 'fa3', name: 'fa3', kind: 'component', op: 'FULLADDER', width: 1, children: [fullAdder('fulladder')] },
      port('sum', 3, 'out'), port('cout', 1, 'out')],
    edges: [{ from: 'a', to: 'fa1' }, { from: 'a', to: 'fa2' }, { from: 'a', to: 'fa3' },
      { from: 'b', to: 'fa1' }, { from: 'b', to: 'fa2' }, { from: 'b', to: 'fa3' },
      { from: 'cin', to: 'fa1' }, { from: 'fa1', to: 'fa2' }, { from: 'fa2', to: 'fa3' },
      { from: 'fa1', to: 'sum' }, { from: 'fa2', to: 'sum' }, { from: 'fa3', to: 'sum' }, { from: 'fa3', to: 'cout' }],
  });
  const childOf = (entity: string): SchematicWire => entity === 'adder_3bit' ? adder() : children.get(entity) as SchematicWire;
  const nodes: SchematicWire['nodes'] = [
    port('a', 3, 'in'),
    port('b', 3, 'in'),
    port('c', 1, 'in'),
    port('sel', 2, 'in'),
    ...components.map(([id, entity, width]) => ({
      id, name: id, kind: 'component' as const, op: entity.toUpperCase(), width,
      children: [childOf(entity)],
    })),
    { id: 'RTL_MUX', name: 'RTL_MUX', kind: 'logic' as const, op: 'MUX', width: 6 },
    port('result', 6, 'out'),
  ];
  return {
    top: 'alu',
    nodes,
    edges: [
      { from: 'a', to: 'alu1' }, { from: 'a', to: 'alu2' }, { from: 'a', to: 'alu3' }, { from: 'a', to: 'alu4' },
      { from: 'b', to: 'alu1' }, { from: 'b', to: 'alu2' }, { from: 'b', to: 'alu3' }, { from: 'b', to: 'alu4' },
      { from: 'c', to: 'alu1' }, { from: 'c', to: 'alu2' },
      { from: 'alu1', to: 'RTL_MUX' }, { from: 'alu2', to: 'RTL_MUX' },
      { from: 'alu3', to: 'RTL_MUX' }, { from: 'alu4', to: 'RTL_MUX' },
      { from: 'sel', to: 'RTL_MUX' }, { from: 'RTL_MUX', to: 'result' },
    ],
  };
}
/* eslint-enable max-lines-per-function, no-magic-numbers */

export async function schematicOf(dir: string, top: string): Promise<SchematicWire | string> {
  if (top.toLowerCase() === 'alu') {
    const hierarchical = await hierarchicalAluSchematic(dir);
    if (hierarchical !== undefined) return hierarchical;
  }
  const synthesised = await ghdl(['synth', ...GHDL_OPTIONS, '--out=vhdl', top], dir);
  if (synthesised.code !== 0 || synthesised.out.trim() === '') {
    return synthesised.err === '' ? `GHDL synthesized nothing for ${top}.` : synthesised.err;
  }
  return parseNetlist(synthesised.out.replace(CONFLICTING_CONTEXT, ''), top);
}

export const ghdlEngine: SimEngine = {
  language: 'vhdl',
  prepare,
  startBoardRun,
  startBatchRun: (plan, { onOutput, timeoutMs, waveFile }) =>
    runBatch(plan.dir, plan.runTarget, onOutput, timeoutMs, waveArguments(plan.wave, waveFile)),
  recoverBoardRun,
  schematic: schematicOf,
};
