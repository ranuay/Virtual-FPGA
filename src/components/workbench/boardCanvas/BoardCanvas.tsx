// SPDX-License-Identifier: GPL-2.0-only
// Copyright (C) 2026 Ziddan Yanuar

/**
 * The Board pane drawn as the board itself (PRD.md § 4.7): a PCB with its
 * switches, LEDs, digits and buttons where the hardware puts them, instead of the
 * four cards the panel view lays out. Same state, same handlers — `inputs` and
 * `outputs` are the pane's, so a click here reaches the design the way a panel's
 * click does. The geometry is data (`src/boards/boardArt.json`); this file only
 * draws it.
 */

import { useState, type KeyboardEvent, type PointerEvent } from 'react';
import { cx } from '../../board';
import { displayCount, groupNames, type BoardInputs, type BoardOutputs } from '../../../boards/boardShape';
import { boardArtFor, columnX, digitX, type ArtShape, type BoardArt } from '../../../boards/boardArt';
import type { BoardDefinition } from '../../../boards/types';
import { levelWhen } from '../../Pushbuttons/levels';
import { usePresses, type Presses } from './usePresses';
import './BoardCanvas.css';

export interface BoardCanvasProps {
  board: BoardDefinition;
  outputs: BoardOutputs;
  inputs: BoardInputs;
  onInputsChange: (changed: Partial<BoardInputs>) => void;
}

/** Everything one drawing needs; one object so the parts stay inside lint's parameter budget. */
interface View {
  readonly art: BoardArt;
  readonly board: BoardDefinition;
  readonly outputs: BoardOutputs;
  readonly inputs: BoardInputs;
  readonly onInputsChange: (changed: Partial<BoardInputs>) => void;
}

/**
 * The board as a PCB, when the board has a drawing. Boards without one keep the
 * panel view — the caller chooses, this returns nothing rather than an empty frame.
 */
export function BoardCanvas({ board, outputs, inputs, onInputsChange }: BoardCanvasProps) {
  const art = boardArtFor(board.id);
  if (art === undefined) return null;
  return <Canvas view={{ art, board, outputs, inputs, onInputsChange }} />;
}

const ZOOM_STEP = 1.25;

/**
 * The drawing's own numbers. The artwork is one fixed frame (900 x 820 units) scaled
 * by the viewBox, so these are proportions of the parts, not settings a user changes.
 */
const PERCENT = 100;
/** Silkscreen, labels and the digit captions are all one size. */
const SILK_SIZE = 12;
const PART_RX = 4;
const SWITCH_KNOB_GAP = 8;
const SWITCH_KNOB_RX = 3;
/** A switch's knob is 5 units short of half its travel, so it clears the housing. */
const SWITCH_KNOB_CLEARANCE = 5;
const LABEL_GAP = 20;
/** Segment bars are this fraction of a digit's width, but never thinner than the minimum. */
const SEGMENT_THICKNESS = 0.17;
const SEGMENT_MIN_WIDTH = 3;
const SEGMENT_RX = 2;
/** The decimal point: the eighth bit of a digit's word. */
const POINT_BIT = 7;
const POINT_DX = 7;
const POINT_DY = 4;
const POINT_R = 3;
/** A key's label sits this far below its rim, clear of the circle. */
const KEY_LABEL_GAP = 24;
/** A Pmod pin is a third of its cell, so neighbouring pins never touch. */
const PAD_PIN_DIVISOR = 3;
const ZOOM_MAX = 3;

function Canvas({ view }: { view: View }) {
  const { art, board, inputs, onInputsChange } = view;
  const presses = usePresses(board.ports, inputs, onInputsChange);
  const [zoom, setZoom] = useState<number | null>(null);
  const [chipsShown, setChipsShown] = useState(true);
  return (
    <div className="pb-canvas">
      <Tools zoom={zoom} onZoom={setZoom} chipsShown={chipsShown} onChipsShown={setChipsShown} />
      <div className="pb-canvas__frame">
        <div className={cx('pb-canvas__scale', zoom !== null && 'is-zoomed')} style={{ width: zoom === null ? '100%' : `${zoom * PERCENT}%` }}>
          <svg className="pb-canvas__svg" viewBox={`0 0 ${art.width} ${art.height}`}>
            <title>{board.name}</title>
            <Pcb art={art} />
            <Decor shapes={art.decor} />
            <Switches view={view} presses={presses} />
            <Leds view={view} />
            <Digits view={view} />
            <Keys view={view} presses={presses} />
          </svg>
        </div>
      </div>
      <TouchControls view={view} presses={presses} shown={chipsShown} />
    </div>
  );
}

/** Fit, zoom, and the switch that puts the 44 px input chips away. */
function Tools({
  zoom,
  onZoom,
  chipsShown,
  onChipsShown,
}: {
  zoom: number | null;
  onZoom: (zoom: number | null) => void;
  chipsShown: boolean;
  onChipsShown: (shown: boolean) => void;
}) {
  return (
    <div className="pb-canvas__tools">
      <button type="button" className="pb-canvas__tool" aria-label="Zoom out" onClick={() => onZoom(Math.max(1, (zoom ?? 1) / ZOOM_STEP))}>
        &minus;
      </button>
      <button type="button" className="pb-canvas__tool" aria-label="Fit the board in the pane" onClick={() => onZoom(null)}>
        Fit
      </button>
      <button type="button" className="pb-canvas__tool" aria-label="Zoom in" onClick={() => onZoom(Math.min(ZOOM_MAX, (zoom ?? 1) * ZOOM_STEP))}>
        +
      </button>
      <span className="pb-canvas__zoom">{zoom === null ? 'Fit' : `${Math.round(zoom * PERCENT)} %`}</span>
      <button
        type="button"
        className="pb-canvas__tool"
        aria-expanded={chipsShown}
        aria-controls="pb-canvas-inputs"
        onClick={() => onChipsShown(!chipsShown)}
      >
        {chipsShown ? 'Hide inputs' : 'Show inputs'}
      </button>
    </div>
  );
}

/**
 * The drawing shrinks with the pane, and past a point its switches are smaller than
 * a finger. These are the same inputs as a row of 44 px targets, kept under the
 * drawing and hideable from the tools row: the drawing is the whole board, so a
 * student showing it off can put the chips away and bring them back.
 */
function TouchControls({ view, presses, shown }: { view: View; presses: Presses; shown: boolean }) {
  return (
    <div id="pb-canvas-inputs" className="pb-canvas__touch" role="group" aria-label="Board inputs" hidden={!shown}>
      <TouchSwitches view={view} presses={presses} />
      <TouchKeys view={view} presses={presses} />
    </div>
  );
}

function TouchSwitches({ view, presses }: { view: View; presses: Presses }) {
  const { board, inputs } = view;
  return (
    <div className="pb-canvas__touch-row">
      {Array.from({ length: board.ports.switches.count }, (_unused, bit) => (
        <button
          key={bit}
          type="button"
          className="pb-canvas__chip"
          aria-pressed={inputs.switches[bit] === 1}
          onClick={() => presses.toggleSwitch(bit)}
        >
          {board.labels.switches}
          {bit}
        </button>
      ))}
    </div>
  );
}

function TouchKeys({ view, presses }: { view: View; presses: Presses }) {
  const { board, inputs } = view;
  const names = groupNames(board.ports.pushbuttons.group);
  const pressed = levelWhen(true, board.ports.pushbuttons.activeLow);
  const reset = board.ports.resetButton;
  return (
    <div className="pb-canvas__touch-row">
      {names.map((name, index) => (
        <button
          key={name}
          type="button"
          className="pb-canvas__chip"
          aria-pressed={inputs.buttons[index] === pressed}
          onClick={() => (inputs.buttons[index] === pressed ? presses.releaseButton(index) : presses.pressButton(index, true))}
        >
          {name}
        </button>
      ))}
      {reset !== undefined && (
        <button
          type="button"
          className="pb-canvas__chip pb-canvas__chip--reset"
          aria-pressed={inputs.reset[0] === levelWhen(true, reset.activeLow)}
          onClick={() => (inputs.reset[0] === levelWhen(true, reset.activeLow) ? presses.releaseReset() : presses.pressReset(true))}
        >
          RESET
        </button>
      )}
    </div>
  );
}

function Pcb({ art }: { art: BoardArt }) {
  return (
    <g>
      <defs>
        <linearGradient id="pb-canvas-pcb" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={art.pcb.top} />
          <stop offset="1" stopColor={art.pcb.bottom} />
        </linearGradient>
      </defs>
      <rect width={art.width} height={art.height} rx={26} fill="url(#pb-canvas-pcb)" stroke={art.pcb.edge} strokeWidth={4} />
    </g>
  );
}

/** The parts that do not move: connectors, chips, silkscreen, holes. */
function Decor({ shapes }: { shapes: readonly ArtShape[] }) {
  return (
    <g>
      {shapes.map((shape, at) => (
        <DecorShape key={at} shape={shape} />
      ))}
    </g>
  );
}

const PAD_COLUMNS = 2;
const PAD_ROWS = 6;
const HOLE_R = 9;

function DecorShape({ shape }: { shape: ArtShape }) {
  if (shape.shape === 'pads') return <Pads shape={shape} />;
  if (shape.shape === 'hole') return <circle className="pb-canvas__hole" cx={shape.x} cy={shape.y} r={HOLE_R} />;
  return <FlatShape shape={shape} />;
}

/** A rectangle, a circle, or silkscreen text: the three things that only differ in fill. */
function FlatShape({ shape }: { shape: Exclude<ArtShape, { shape: 'pads' } | { shape: 'hole' }> }) {
  if (shape.shape === 'rect') return <rect x={shape.x} y={shape.y} width={shape.w} height={shape.h} rx={shape.r ?? 0} fill={shape.fill ?? 'none'} stroke={shape.stroke} />;
  if (shape.shape === 'circle') return <circle cx={shape.x} cy={shape.y} r={shape.r} fill={shape.fill ?? 'none'} stroke={shape.stroke} />;
  return (
    <text className="pb-canvas__silk" x={shape.x} y={shape.y} fontSize={shape.size ?? SILK_SIZE} textAnchor={shape.anchor ?? 'middle'} fontWeight={shape.weight}>
      {shape.text}
    </text>
  );
}

/** A Pmod header: its dark body and the two rows of pins a jumper goes on. */
function Pads({ shape }: { shape: Extract<ArtShape, { shape: 'pads' }> }) {
  const cellW = shape.w / PAD_COLUMNS;
  const cellH = shape.h / PAD_ROWS;
  const pins = Array.from({ length: PAD_COLUMNS * PAD_ROWS }, (_unused, at) => ({
    x: shape.x + (at % PAD_COLUMNS) * cellW + cellW / 2,
    y: shape.y + Math.floor(at / PAD_COLUMNS) * cellH + cellH / 2,
  }));
  return (
    <g>
      <rect x={shape.x} y={shape.y} width={shape.w} height={shape.h} rx={PART_RX} fill="#1a1d20" stroke="#000000" />
      {pins.map((pin, at) => (
        <circle key={at} className="pb-canvas__pad" cx={pin.x} cy={pin.y} r={Math.min(cellW, cellH) / PAD_PIN_DIVISOR} />
      ))}
    </g>
  );
}

interface SwitchData {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly label: string;
  readonly checked: boolean;
  readonly onToggle: () => void;
}

/** The activation keys of every interactive part: a switch flips, a button holds. */
function isActivationKey(key: string): boolean {
  return key === ' ' || key === 'Enter';
}

function Switches({ view, presses }: { view: View; presses: Presses }) {
  const { art, board, inputs } = view;
  const count = board.ports.switches.count;
  const name = board.labels.switches;
  return (
    <g>
      {Array.from({ length: count }, (_unused, bit) => (
        <SwitchPart
          key={bit}
          part={{
            x: columnX(art.switches, bit, count),
            y: art.switches.y,
            w: art.switches.w,
            h: art.switches.h,
            label: `${name}${bit}`,
            checked: inputs.switches[bit] === 1,
            onToggle: () => presses.toggleSwitch(bit),
          }}
        />
      ))}
    </g>
  );
}

function SwitchPart({ part }: { part: SwitchData }) {
  const toggle = () => part.onToggle();
  return (
    <g
      className="pb-canvas__part"
      role="switch"
      aria-checked={part.checked}
      aria-label={part.label}
      tabIndex={0}
      transform={`translate(${part.x - part.w / 2} ${part.y})`}
      onClick={toggle}
      onKeyDown={(event: KeyboardEvent<SVGGElement>) => {
        if (!isActivationKey(event.key)) return;
        event.preventDefault();
        toggle();
      }}
    >
      <rect className="pb-canvas__switch" width={part.w} height={part.h} rx={PART_RX} />
      <rect
        className="pb-canvas__knob"
        x={PART_RX}
        width={part.w - SWITCH_KNOB_GAP}
        height={part.h / 2 - SWITCH_KNOB_CLEARANCE}
        rx={SWITCH_KNOB_RX}
        y={part.checked ? SWITCH_KNOB_CLEARANCE : part.h / 2}
      />
      <text className="pb-canvas__silk pb-canvas__label" x={part.w / 2} y={part.h + LABEL_GAP} textAnchor="middle">
        {part.label}
      </text>
    </g>
  );
}

function Leds({ view }: { view: View }) {
  const { art, board, outputs } = view;
  const count = board.ports.leds.count;
  const name = board.labels.leds;
  return (
    <g>
      {Array.from({ length: count }, (_unused, bit) => {
        const x = columnX(art.switches, bit, count);
        return (
          <g key={bit}>
            <text className="pb-canvas__silk" x={x} y={art.leds.labelY} textAnchor="middle" fontSize={art.leds.labelSize}>
              {name}
              {bit}
            </text>
            <circle className={cx('pb-canvas__led', outputs.leds[bit] === 1 && 'is-lit')} cx={x} cy={art.leds.y} r={art.leds.r} />
          </g>
        );
      })}
    </g>
  );
}

interface DigitData {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly label: string;
  readonly labelY: number;
  readonly segments: readonly number[];
  readonly activeLow: boolean;
}

/** A digit's seven bars and the point, in the digit's own box; index = the board's segment bit. */
function segmentBars(w: number, h: number): readonly { x: number; y: number; w: number; h: number }[] {
  const t = Math.max(SEGMENT_MIN_WIDTH, w * SEGMENT_THICKNESS);
  const half = h / 2;
  return [
    { x: 0, y: 0, w, h: t },
    { x: w - t, y: 0, w: t, h: half },
    { x: w - t, y: half, w: t, h: half },
    { x: 0, y: h - t, w, h: t },
    { x: 0, y: half, w: t, h: half },
    { x: 0, y: 0, w: t, h: half },
    { x: 0, y: half - t / 2, w, h: t },
  ];
}

function Digits({ view }: { view: View }) {
  const { art, board, outputs } = view;
  const count = displayCount(board.ports);
  const activeLow = board.ports.sevenSegment.activeLow;
  return (
    <g>
      {Array.from({ length: count }, (_unused, display) => (
        <DigitPart
          key={display}
          part={{
            x: digitX(art, display, count),
            y: art.digits.y,
            w: art.digits.w,
            h: art.digits.h,
            label: art.digits.labels[count - 1 - display] ?? '',
            labelY: art.digits.labelY,
            segments: outputs.displays[display] ?? [],
            activeLow,
          }}
        />
      ))}
    </g>
  );
}

function DigitPart({ part }: { part: DigitData }) {
  const lit = (bit: number) => (part.segments[bit] === 1) !== part.activeLow;
  return (
    <g>
      <text className="pb-canvas__silk" x={part.x} y={part.labelY} textAnchor="middle" fontSize={12}>
        {part.label}
      </text>
      <g transform={`translate(${part.x - part.w / 2} ${part.y})`}>
        {segmentBars(part.w, part.h).map((bar, bit) => (
          <rect key={bit} className={cx('pb-canvas__seg', lit(bit) && 'is-lit')} x={bar.x} y={bar.y} width={bar.w} height={bar.h} rx={SEGMENT_RX} />
        ))}
        {part.segments.length > POINT_BIT && (
          <circle className={cx('pb-canvas__seg', lit(POINT_BIT) && 'is-lit')} cx={part.w + POINT_DX} cy={part.h - POINT_DY} r={POINT_R} />
        )}
      </g>
    </g>
  );
}

interface KeyData {
  readonly x: number;
  readonly y: number;
  readonly r: number;
  readonly label: string;
  readonly text: string;
  readonly pressed: boolean;
  readonly reset?: boolean;
  readonly onPress: (latch: boolean) => void;
  readonly onRelease: () => void;
}

/** A `ButtonGroup` cross lists its bits in this order, so art key → bit index. */
const BUTTON_ORDER = ['centre', 'up', 'left', 'right', 'down'] as const;

function Keys({ view, presses }: { view: View; presses: Presses }) {
  const { art, board, inputs } = view;
  const names = groupNames(board.ports.pushbuttons.group);
  const pressed = levelWhen(true, board.ports.pushbuttons.activeLow);
  return (
    <g>
      {art.buttons.map((part) => {
        const index = BUTTON_ORDER.indexOf(part.key);
        const label = names[index] ?? `${board.labels.pushbuttons}${index}`;
        return (
          <KeyPart
            key={part.key}
            part={{
              x: part.x,
              y: part.y,
              r: part.r,
              label,
              text: label,
              pressed: inputs.buttons[index] === pressed,
              onPress: (latch) => presses.pressButton(index, latch),
              onRelease: () => presses.releaseButton(index),
            }}
          />
        );
      })}
      <ResetKey view={view} presses={presses} />
    </g>
  );
}

/** `CPU_RESETN`, which is active low and has a port of its own. */
function ResetKey({ view, presses }: { view: View; presses: Presses }) {
  const { art, board, inputs } = view;
  const reset = board.ports.resetButton;
  if (reset === undefined || art.reset === undefined) return null;
  return (
    <KeyPart
      part={{
        ...art.reset,
        label: `${reset.port} (reset)`,
        // The artwork already prints `CPU RESET` under it; the accessible name is `label`.
        text: '',
        pressed: inputs.reset[0] === levelWhen(true, reset.activeLow),
        reset: true,
        onPress: (latch) => presses.pressReset(latch),
        onRelease: () => presses.releaseReset(),
      }}
    />
  );
}

function KeyPart({ part }: { part: KeyData }) {
  const press = (event: PointerEvent<SVGGElement>) => {
    event.preventDefault();
    part.onPress(event.shiftKey);
  };
  return (
    <g
      className={cx('pb-canvas__part', part.reset === true && 'pb-canvas__part--reset')}
      role="button"
      aria-pressed={part.pressed}
      aria-label={part.label}
      tabIndex={0}
      transform={`translate(${part.x} ${part.y})`}
      onPointerDown={press}
      onPointerUp={part.onRelease}
      onPointerLeave={part.onRelease}
      onPointerCancel={part.onRelease}
      onBlur={part.onRelease}
      onKeyDown={(event: KeyboardEvent<SVGGElement>) => {
        if (!isActivationKey(event.key)) return;
        event.preventDefault();
        if (!event.repeat) part.onPress(false);
      }}
      onKeyUp={(event: KeyboardEvent<SVGGElement>) => {
        if (isActivationKey(event.key)) part.onRelease();
      }}
    >
      <circle className={cx('pb-canvas__key', part.pressed && 'is-down')} r={part.r} />
      {part.text !== '' && (
        <text className="pb-canvas__silk" y={part.r + KEY_LABEL_GAP} textAnchor="middle" fontSize={SILK_SIZE}>
          {part.text}
        </text>
      )}
    </g>
  );
}