// SPDX-License-Identifier: GPL-2.0-only
// Copyright (C) 2026 Rune Langøy

import { useState, type ReactNode } from 'react';
import { cx } from '../board';
import { pinsOf } from '../../boards/parsePins';
import type { BoardPins } from '../../boards/types';
import { readXdc } from '../../boards/xdcImport';
import { writeXdc, xdcFileName } from '../../boards/xdcExport';
import { downloadBlob } from './download';
import { Dialog } from './Dialog';
import { ChipIcon, PlayIcon } from './icons';
import content from './designFlowContent.json';
import {
  BOARD_STAGE_TEXT,
  STATUS_TEXT,
  STEP_LABEL,
  unmetPrerequisites,
  canRun,
  stepGroups,
  type FlowStep,
  type FlowStepRow,
  type FlowWire,
  type FlowWirePort,
} from './designFlow';
import './DesignFlowPanel.css';

/** The Flow Navigator's sections, computed once: the step list is static. */
const GROUPS = stepGroups();
const EXPLANATION: Readonly<Record<FlowStep, { vivado: string; why: string; here: string }>> = content;

/**
 * RTL ANALYSIS's one entry, which is not a flow step (§ 7.2 lists seven, and this is a
 * view of the design rather than a move through the flow), so it carries its own text.
 */
const SCHEMATIC_EXPLAIN = {
  vivado: 'Open Elaborated Design builds the design from RTL without optimising it; the Schematic view draws its blocks and wires.',
  why: 'It shows what the code means before synthesis rewrites it, so a wrong connection is visible while it still looks like the source.',
  here: 'Real: GHDL elaborates the same sources a RUN compiles, and the netlist it writes is drawn as blocks with their wires.',
} as const;

export interface DesignFlowPanelProps {
  /** The backend's latest `FLOW` frame; null before the first one arrives. */
  flow: FlowWire | null;
  /** A step or a simulation is running: every button is locked until it finishes (§ 7.8). */
  busy: boolean;
  /** The board's package pins (PRD.md § 4.2), so each row can name the pin on the real part. */
  pins: BoardPins;
  /** The board's name, which the exported `.xdc` heads its comments with (`Nexys A7`). */
  boardName: string;
  /** The top file's name, which the exported `.xdc` is named after (`Nexys_A7.xdc`). */
  topFile: string;
  onRun: (step: FlowStep) => void;
  /** I/O Planning's pin for one design port (§ 7.6); undefined goes back to the name match. */
  onPin: (port: string, boardPort: string | undefined) => void;
  /**
   * Opens the RTL schematic of the elaborated design (PRD.md § 3.4). Vivado keeps
   * RTL ANALYSIS beside the seven flow steps, not among them, so it is its own button:
   * it is a view of the design, and it never moves the flow on.
   */
  onSchematic: () => void;
}

interface Jump {
  readonly step: FlowStep;
  readonly missing: readonly FlowStep[];
}

/**
 * § 7.5: a step whose prerequisites are missing asks first; the ones that can run are
 * asked for directly. Program Device is never asked for — its button is disabled instead.
 */
export function DesignFlowPanel({ flow, busy, pins, boardName, topFile, onRun, onPin, onSchematic }: DesignFlowPanelProps) {
  const [explained, setExplained] = useState<FlowStep | null>(null);
  const [jump, setJump] = useState<Jump | null>(null);
  const request = (step: FlowStep): void => {
    const missing = unmetPrerequisites(flow, step);
    if (missing.length > 0) setJump({ step, missing });
    else onRun(step);
  };
  return (
    <section className="wb-flow">
      <div className="wb-flow__header">
        <ChipIcon aria-hidden="true" />
        <h2 className="wb-flow__title">Flow Navigator</h2>
        {flow !== null && <span className={cx('wb-flow__board', `is-${flow.board}`)}>{BOARD_STAGE_TEXT[flow.board]}</span>}
      </div>
      <RtlAnalysisPanel busy={busy} onSchematic={onSchematic} />
      {GROUPS.map(({ group, steps }) => (
        <section className="wb-flow__group" key={group}>
          <h3 className="wb-flow__group-title">{group}</h3>
          <ol className="wb-flow__steps">
            {steps.map((step) => (
              <FlowStepItem
                key={step}
                step={step}
                entry={flow?.steps.find((candidate) => candidate.step === step) ?? { step, status: 'not_run', educational: false }}
                open={explained === step}
                disabled={busy || (flow === null ? step === 'program' : !canRun(flow, step))}
                onToggle={() => setExplained(explained === step ? null : step)}
                onRun={() => request(step)}
              />
            ))}
          </ol>
        </section>
      ))}
      {flow !== null && flow.ports.length > 0 && <PortTable flow={flow} pins={pins} busy={busy} onPin={onPin} boardName={boardName} topFile={topFile} />}
      {jump !== null && <JumpDialog step={jump.step} missing={jump.missing} onRun={onRun} onClose={() => setJump(null)} />}
    </section>
  );
}

/**
 * RTL ANALYSIS's one entry: a view of the elaborated design, not a step of § 7.2's seven.
 * It draws the schematic the backend already elaborated, so it never moves the flow on.
 */
function RtlAnalysisPanel({ busy, onSchematic }: { busy: boolean; onSchematic: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <section className="wb-flow__group">
      <h3 className="wb-flow__group-title">RTL ANALYSIS</h3>
      <ol className="wb-flow__steps">
        <li className="wb-flow__step">
          <div className="wb-flow__row">
            <span className="wb-flow__dot" aria-hidden="true" />
            <button type="button" className="wb-flow__label" aria-expanded={open} onClick={() => setOpen(!open)}>
              Open Elaborated Design
            </button>
            <button type="button" className="wb-flow__run" aria-label="Open Elaborated Design" title="Draw the elaborated design" disabled={busy} onClick={onSchematic}>
              <PlayIcon aria-hidden="true" />
            </button>
          </div>
          {open && (
            <div className="wb-flow__explain">
              <p>
                <strong>Vivado:</strong> {SCHEMATIC_EXPLAIN.vivado}
              </p>
              <p>
                <strong>Why:</strong> {SCHEMATIC_EXPLAIN.why}
              </p>
              <p>
                <strong>Here:</strong> {SCHEMATIC_EXPLAIN.here}
              </p>
            </div>
          )}
        </li>
      </ol>
    </section>
  );
}

interface FlowStepItemProps {
  step: FlowStep;
  entry: FlowStepRow;
  open: boolean;
  disabled: boolean;
  onToggle: () => void;
  onRun: () => void;
}

/** One step: its status, its Run button, and — when opened — what it does in Vivado and here. */
function FlowStepItem({ step, entry, open, disabled, onToggle, onRun }: FlowStepItemProps) {
  return (
    <li className={cx('wb-flow__step', `is-${entry.status}`)}>
      <div className="wb-flow__row">
        <span className="wb-flow__dot" aria-hidden="true" />
        <button type="button" className="wb-flow__label" aria-expanded={open} onClick={onToggle}>
          {STEP_LABEL[step]}
        </button>
        <span className="wb-flow__status">{STATUS_TEXT[entry.status]}</span>
        {entry.educational && <span className="wb-flow__badge">Simulated</span>}
        <button type="button" className="wb-flow__run" aria-label={`Run ${STEP_LABEL[step]}`} disabled={disabled} onClick={onRun}>
          <PlayIcon aria-hidden="true" />
        </button>
      </div>
      {open && (
        <dl className="wb-flow__explain">
          <dt>In Vivado</dt>
          <dd>{EXPLANATION[step].vivado}</dd>
          <dt>Why it is needed</dt>
          <dd>{EXPLANATION[step].why}</dd>
          <dt>Here</dt>
          <dd>{EXPLANATION[step].here}</dd>
        </dl>
      )}
    </li>
  );
}

/** What placing or writing an `.xdc` did, in one line, and the lines it could not. */
type XdcOutcome = { readonly line: string; readonly problems: readonly string[] };

/** What both `.xdc` controls need (§ 7.6): the table's rows, the board's pins and where to report. */
interface XdcControls {
  busy: boolean;
  ports: FlowWire['ports'];
  pins: BoardPins;
  /** The board's name, for the exported file's comment lines. */
  boardName: string;
  /** The top file's name, which the exported file is named after. */
  topFile: string;
  onPin: DesignFlowPanelProps['onPin'];
  onReport: (report: XdcOutcome) => void;
}

/**
 * § 7.6's import: a handout's `.xdc` names its own pins, and the student should not retype
 * them. The file's pins go through I/O Planning one by one, so what the board does next is
 * the same as if they had been chosen from the selects.
 */
function XdcImportControl(props: XdcControls) {
  const { busy, ports, pins, onPin, onReport } = props;
  const known = new Set(ports.map((port) => port.name.toLowerCase()));
  return (
    <label className="wb-flow__ports-import">
      Import XDC…
      <input
        type="file"
        accept=".xdc,text/plain"
        disabled={busy}
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file !== undefined) void importPins(file, { known, pins, onPin, onReport });
        }}
      />
    </label>
  );
}

/**
 * § 7.6's other half, and § 22.3's need: the pins on the table written as the `.xdc` Vivado
 * takes, so the project opened there needs no I/O Planning of its own. The project's .zip
 * carries the same file (Download all), so a student who unpacks one has it too.
 */
function XdcExportControl(props: XdcControls) {
  const { busy, topFile } = props;
  const name = xdcFileName(topFile);
  return (
    <button
      type="button"
      className="wb-flow__ports-export"
      disabled={busy}
      title={`Download ${name}: the pins above, as a Vivado constraint file`}
      onClick={() => saveXdc(props)}
    >
      Export XDC…
    </button>
  );
}

/**
 * What Export XDC writes and says (§ 7.6). A row with no board port is plain in the table -
 * it reads "unassigned" - so only the surprising gap, a board port the pin table cannot
 * pin, is repeated below the button; the rows still empty are one count.
 */
function saveXdc(props: XdcControls) {
  const { ports, pins, boardName, topFile, onReport } = props;
  const name = xdcFileName(topFile);
  const file = writeXdc(ports, pins, { board: boardName, top: topFile });
  const waiting = new Set(ports.filter((port) => (port.pin ?? port.constraint) === undefined).map((port) => port.name));
  const problems = file.missing.filter((entry) => !waiting.has(entry.port)).map((entry) => `${entry.port}: ${entry.reason}.`);
  if (file.placed.length === 0) {
    onReport({ line: `Nothing pinned, so ${name} has no line to write.`, problems });
    return;
  }
  downloadBlob(new Blob([file.text], { type: 'text/plain;charset=utf-8' }), name);
  const rest = waiting.size === 0 ? [] : [`${counted(waiting.size, 'row')} without a board port.`];
  onReport({ line: `Wrote ${name}: ${counted(file.placed.length, 'port')} on ${counted(file.pins, 'package pin')}.`, problems: [...problems, ...rest] });
}

/**
 * The file's pins, placed. A port the design does not have is the file's mistake, not the
 * student's: it is reported and the rest still placed, rather than the whole file refused
 * over one stale name.
 */
async function importPins(
  file: File,
  target: Pick<XdcControls, 'pins' | 'onPin' | 'onReport'> & { readonly known: ReadonlySet<string> },
): Promise<void> {
  const { known, pins, onPin, onReport } = target;
  const { pins: imported, problems } = readXdc(await file.text(), pins);
  const placed = imported.filter((pin) => known.has(pin.port.toLowerCase()));
  const unknown = imported.filter((pin) => !known.has(pin.port.toLowerCase())).map((pin) => `${pin.port} is not a port of this design.`);
  for (const pin of placed) onPin(pin.port, pin.spec);
  onReport({ line: `${counted(placed.length, 'port')} pinned from the file.`, problems: [...unknown, ...problems] });
}

/** What the last import or export did, above the port table. */
function XdcReport({ report }: { report: XdcOutcome | null }) {
  if (report === null) return null;
  return (
    <p className="wb-flow__ports-report">
      {report.line}
      {report.problems.map((problem) => (
        <span key={problem} className="wb-flow__ports-problem">
          {problem}
        </span>
      ))}
    </p>
  );
}

/** `1 port`, `3 ports`: a count as the report lines read. */
function counted(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? '' : 's'}`;
}

function PortTable({ flow, pins, busy, onPin, boardName, topFile }: {
  flow: FlowWire;
  pins: BoardPins;
  busy: boolean;
  onPin: DesignFlowPanelProps['onPin'];
  boardName: string;
  topFile: string;
}) {
  const [report, setReport] = useState<XdcOutcome | null>(null);
  const unpinned = flow.ports.filter((port) => (port.pin ?? port.constraint) === undefined).length;
  const controls: XdcControls = { busy, ports: flow.ports, pins, boardName, topFile, onPin, onReport: setReport };
  return (
    <div className="wb-flow__ports">
      <PortsHeader unpinned={unpinned} {...controls} />
      <XdcReport report={report} />
      <table>
        <thead>
          <tr>
            <th scope="col">Port</th>
            <th scope="col">Dir</th>
            <th scope="col">Bits</th>
            <th scope="col">Board port</th>
            <th scope="col">Package pin</th>
          </tr>
        </thead>
        <tbody>
          {flow.ports.map((port) => (
            <PortRow key={port.name} port={port} pins={pins} busy={busy} onPin={onPin} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** The table's heading, its unpinned count, and the `.xdc` export and import beside them. */
function PortsHeader({ unpinned, ...xdc }: XdcControls & { unpinned: number }) {
  return (
    <h3 className="wb-flow__ports-title">
      I/O ports
      {unpinned > 0 && <span className="wb-flow__ports-note">{unpinned} without a pin</span>}
      <XdcExportControl {...xdc} />
      <XdcImportControl {...xdc} />
    </h3>
  );
}

/** One port's row: its name, direction, width, board port and the package pins behind it. */
function PortRow({ port, pins, busy, onPin }: {
  port: FlowWirePort;
  pins: BoardPins;
  busy: boolean;
  onPin: DesignFlowPanelProps['onPin'];
}) {
  return (
    <tr>
      <td>
        <code>{port.name}</code>
      </td>
      <td>{port.direction}</td>
      <td>{port.width ?? '—'}</td>
      <td>
        <PinCell port={port} busy={busy} onPin={onPin} />
      </td>
      <td>
        <code>{pinsText(pins, port)}</code>
      </td>
    </tr>
  );
}

/**
 * The package pins a row's board port lands on: `N17` for one bit, `J15…V10` for a
 * vector, `—` when the board names no pins for it. Showed beside the board port so the
 * student can find the same pin on the real Nexys A7 and in the master XDC.
 */
function pinsText(pins: BoardPins, port: FlowWirePort): string {
  // A word pin's label is the run of board ports (`CA…DP`), which names no pins itself.
  const list =
    port.bits === undefined
      ? pinsOf(pins, port.pin ?? port.constraint, port.width ?? 1)
      : port.bits.flatMap((bit) => pins[bit] ?? []);
  if (list === undefined || list.length === 0) return '—';
  if (list.length === 1) return list[0] ?? '—';
  return `${list[0]}…${list[list.length - 1]}`;
}

/** One row's board port: a select when the board offers candidates, plain text otherwise. */
function PinCell({ port, busy, onPin }: { port: FlowWirePort; busy: boolean; onPin: DesignFlowPanelProps['onPin'] }) {
  const choices = port.choices ?? [];
  const current = port.pin ?? port.constraint ?? '';
  if (choices.length === 0) return <>{pinnedText(current)}</>;
  // An imported pin (§ 7.6) is a bit list no board port names, so it is not one of the
  // choices; showing it as the selected option keeps the row honest about what it pins.
  const extra = current === '' || choices.includes(current) ? [] : [current];
  return (
    <select
      aria-label={`Board port for ${port.name}`}
      value={current}
      disabled={busy}
      onChange={(event) => onPin(port.name, event.target.value === '' ? undefined : event.target.value)}
    >
      <option value="">unassigned</option>
      {[...extra, ...choices].map((choice) => (
        <option key={choice} value={choice}>
          {choice}
        </option>
      ))}
    </select>
  );
}

/** A port with no candidate list: the pin it landed on, or `unassigned`. */
function pinnedText(current: string): ReactNode {
  return current === '' ? <span className="wb-flow__unpinned">unassigned</span> : current;
}

interface JumpDialogProps {
  step: FlowStep;
  missing: readonly FlowStep[];
  onRun: (step: FlowStep) => void;
  onClose: () => void;
}

/** § 7.5's dialog: name the missing steps, then offer to run them in order. */
function JumpDialog({ step, missing, onRun, onClose }: JumpDialogProps) {
  const count = missing.length === 1 ? 'one step' : `${missing.length} steps`;
  return (
    <Dialog
      open
      onClose={onClose}
      title={`${STEP_LABEL[step]} first needs ${count}`}
      subtitle="They run in flow order, then this step."
      icon={<ChipIcon />}
      describedBy="wb-flow-jump-list"
      footer={
        <div className="wb-dialog__actions">
          <button type="button" className="wb-dialog__secondary" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="wb-dialog__close"
            autoFocus
            onClick={() => {
              onClose();
              onRun(step);
            }}
          >
            Run them
          </button>
        </div>
      }
    >
      <ul id="wb-flow-jump-list" className="wb-flow__jump-list">
        {missing.map((needed) => (
          <li key={needed}>{STEP_LABEL[needed]}</li>
        ))}
      </ul>
    </Dialog>
  );
}