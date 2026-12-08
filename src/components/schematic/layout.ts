// SPDX-License-Identifier: GPL-2.0-only
/* eslint-disable complexity, max-params, max-lines-per-function, no-magic-numbers -- parser and geometry code */

/**
 * Places a schematic left to right and routes its wires at right angles. An expanded
 * component is laid out first and then takes part as one large block, so its contents
 * are drawn inside it and its pins sit where the inner ports are.
 */
import type { SchematicEdge, SchematicNode, SchematicWire } from './schematic';

export type Point = readonly [number, number];

export interface PlacedNode {
  readonly node: SchematicNode;
  readonly path: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  /** Where each pin sits, relative to the block's top left corner. */
  readonly pins: ReadonlyMap<string, Point>;
  /** A port of an expanded component, drawn as a stub from its box's border. */
  readonly boundary?: boolean;
  /** The inside of an expanded component. */
  readonly inner?: Layout;
}

export interface PlacedWire {
  readonly key: string;
  readonly points: readonly Point[];
  readonly bus: boolean;
  readonly net: string;
}

export interface Layout {
  readonly nodes: readonly PlacedNode[];
  readonly wires: readonly PlacedWire[];
  readonly junctions: readonly Point[];
  readonly width: number;
  readonly height: number;
}

const PIN_PITCH = 18;
const ROW_GAP = 26;
const MARGIN = 16;
const CHANNEL = 28;
const TRACK = 8;
const BOX_TOP = 22;
const BOX_PADDING = 20;
const PORT = { width: 64, height: 18 };
const GATE = { width: 40, height: 32 };
const MUX_WIDTH = 34;
const CELL_WIDTH = 60;
const COMPONENT_WIDTH = 120;
const CONSTANT = { width: 16, height: 16 };

export const GATES: readonly string[] = ['AND', 'OR', 'XOR', 'NAND', 'NOR', 'XNOR', 'INV'];

type Block = Omit<PlacedNode, 'x' | 'y'>;

/** Pins spread evenly down one side of a block. */
function side(names: readonly string[], x: number, height: number, top = 0): [string, Point][] {
  return names.map((name, index) => [name, [x, Math.round(top + ((height - top) * (index + 1)) / (names.length + 1))]]);
}

function symbolSize(node: SchematicNode): { width: number; height: number } {
  if (node.kind === 'port') return PORT;
  if (node.kind === 'const') return CONSTANT;
  const pins = Math.max(node.inputs.length, node.outputs.length);
  const height = Math.max(GATE.height, pins * PIN_PITCH);
  if (node.kind === 'component') return { width: COMPONENT_WIDTH, height: height + BOX_TOP };
  if (node.op === 'MUX') return { width: MUX_WIDTH, height };
  return { width: GATES.includes(node.op) ? GATE.width : CELL_WIDTH, height };
}

function symbol(node: SchematicNode, path: string): Block {
  const { width, height } = symbolSize(node);
  const top = node.kind === 'component' ? BOX_TOP : 0;
  const pins = new Map([...side(node.inputs, 0, height, top), ...side(node.outputs, width, height, top)]);
  return { node, path, width, height, pins };
}

/** An expanded component: its inner layout, with the pins level with the inner ports. */
function opened(node: SchematicNode, path: string, child: SchematicWire, expanded: ReadonlySet<string>): Block {
  const inner = layoutSchematic(child, expanded, path, true);
  const width = inner.width;
  const pins = new Map<string, Point>();
  for (const placed of inner.nodes) {
    if (placed.node.kind !== 'port') continue;
    const out = placed.node.direction === 'out';
    pins.set(placed.node.name, [out ? width : 0, BOX_TOP + placed.y + placed.height / 2]);
  }
  return { node, path, width, height: inner.height + BOX_TOP, pins, inner };
}

/** Each node's column: one past its furthest driver, with feedback edges ignored. */
function columnsOf(wire: SchematicWire): Map<string, number> {
  const drivers = new Map<string, string[]>(wire.nodes.map((node) => [node.id, []]));
  for (const edge of wire.edges) drivers.get(edge.to)?.push(edge.from);
  const column = new Map<string, number>();
  const visiting = new Set<string>();
  const measure = (id: string): number => {
    const known = column.get(id);
    if (known !== undefined) return known;
    if (visiting.has(id)) return 0;
    visiting.add(id);
    const value = Math.max(0, ...(drivers.get(id) ?? []).map((driver) => measure(driver) + 1));
    visiting.delete(id);
    column.set(id, value);
    return value;
  };
  for (const node of wire.nodes) measure(node.id);
  const isOutput = (node: SchematicNode): boolean => node.kind === 'port' && node.direction === 'out';
  const last = Math.max(1, ...wire.nodes.map((node) => (column.get(node.id) ?? 0) + (isOutput(node) ? 0 : 1)));
  for (const node of wire.nodes) {
    if (isOutput(node)) column.set(node.id, last);
    if (node.kind === 'port' && !isOutput(node)) column.set(node.id, 0);
    // A constant sits just before the block that reads it.
    if (node.kind === 'const') {
      const readers = wire.edges.filter((edge) => edge.from === node.id).map((edge) => column.get(edge.to) ?? 1);
      column.set(node.id, Math.max(0, Math.min(...readers) - 1));
    }
  }
  return column;
}

/** Columns top to bottom, each block near the average row of what drives it. */
function orderColumns(wire: SchematicWire, blocks: readonly Block[]): Block[][] {
  const column = columnsOf(wire);
  const columns: Block[][] = [];
  for (const block of blocks) (columns[column.get(block.node.id) ?? 0] ??= []).push(block);
  const rank = new Map<string, number>();
  return Array.from(columns, (entries = []) => {
    const weight = (block: Block): number => {
      const drivers = wire.edges.filter((edge) => edge.to === block.node.id).flatMap((edge) => rank.get(edge.from) ?? []);
      return drivers.length === 0 ? Number.MAX_SAFE_INTEGER : drivers.reduce((sum, value) => sum + value, 0) / drivers.length;
    };
    const sorted = entries.map((block) => [weight(block), block] as const).sort((a, b) => a[0] - b[0]).map(([, block]) => block);
    sorted.forEach((block, index) => rank.set(block.node.id, index));
    return sorted;
  });
}

const netOf = (edge: SchematicEdge): string => `${edge.from}/${edge.fromPin}`;

/** The vertical track each net uses in each gap between columns. */
interface Tracks {
  readonly gaps: Map<string, number>[];
  readonly lanes: Map<string, number>;
}

function tracksOf(wire: SchematicWire, column: ReadonlyMap<string, number>, count: number): Tracks {
  const gaps = Array.from({ length: count }, () => new Map<string, number>());
  const lanes = new Map<string, number>();
  const use = (gap: number, net: string): void => {
    const tracks = gaps[gap];
    if (tracks !== undefined && !tracks.has(net)) tracks.set(net, tracks.size);
  };
  for (const edge of wire.edges) {
    const from = column.get(edge.from) ?? 0;
    const to = column.get(edge.to) ?? 0;
    use(from, netOf(edge));
    if (to === from + 1) continue;
    use(Math.max(0, to - 1), netOf(edge));
    if (!lanes.has(netOf(edge))) lanes.set(netOf(edge), lanes.size);
  }
  return { gaps, lanes };
}

interface Placement {
  readonly nodes: PlacedNode[];
  readonly column: Map<string, number>;
  readonly gapStart: number[];
  readonly width: number;
  readonly bottom: number;
  readonly wire: SchematicWire;
}

function place(wire: SchematicWire, columns: Block[][], boxed: boolean): Placement & { tracks: Tracks } {
  const column = new Map(columns.flatMap((entries, index) => entries.map((block) => [block.node.id, index] as const)));
  const tracks = tracksOf(wire, column, columns.length);
  const nodes: PlacedNode[] = [];
  const gapStart: number[] = [];
  let x = boxed ? 0 : MARGIN;
  let bottom = 0;
  columns.forEach((entries, index) => {
    const width = Math.max(0, ...entries.map((block) => block.width));
    let y = BOX_PADDING;
    for (const block of entries) {
      // Inputs hug the left edge and outputs the right, so a box's pins are on its border.
      const out = block.node.kind === 'port' && block.node.direction === 'out';
      const input = block.node.kind === 'port' && !out;
      const offset = input ? 0 : out ? width - block.width : Math.round((width - block.width) / 2);
      nodes.push({ ...block, x: x + offset, y, boundary: boxed && block.node.kind === 'port' });
      y += block.height + ROW_GAP;
    }
    bottom = Math.max(bottom, y);
    x += width;
    gapStart[index] = x;
    if (index < columns.length - 1) x += CHANNEL + (tracks.gaps[index]?.size ?? 0) * TRACK;
  });
  return { nodes, column, gapStart, width: x + (boxed ? 0 : MARGIN), bottom, wire, tracks };
}

/** One wire: straight to the next column, otherwise along a lane under every block. */
function route(edge: SchematicEdge, placement: Placement & { tracks: Tracks }, byId: ReadonlyMap<string, PlacedNode>): PlacedWire | undefined {
  const from = byId.get(edge.from);
  const to = byId.get(edge.to);
  const start = from?.pins.get(edge.fromPin);
  const end = to?.pins.get(edge.toPin);
  if (from === undefined || to === undefined || start === undefined || end === undefined) return undefined;
  const net = netOf(edge);
  const { column, gapStart, tracks, bottom } = placement;
  const first = column.get(edge.from) ?? 0;
  const second = column.get(edge.to) ?? 0;
  const trackX = (gap: number): number => (gapStart[gap] ?? 0) + CHANNEL / 2 + (tracks.gaps[gap]?.get(net) ?? 0) * TRACK;
  const a: Point = [from.x + start[0], from.y + start[1]];
  const b: Point = [to.x + end[0], to.y + end[1]];
  const out = trackX(first);
  let points: Point[];
  if (second === first + 1) {
    points = [a, [out, a[1]], [out, b[1]], b];
  } else {
    const lane = bottom + (tracks.lanes.get(net) ?? 0) * TRACK;
    const back = trackX(Math.max(0, second - 1));
    points = [a, [out, a[1]], [out, lane], [back, lane], [back, b[1]], b];
  }
  return { key: `${net}>${edge.to}/${edge.toPin}`, points, bus: edge.width > 1, net };
}

/** A dot goes where one net's wires leave a point in three or more directions. */
function junctionsOf(wires: readonly PlacedWire[]): Point[] {
  const found = new Map<string, Point>();
  for (const wire of wires) {
    const siblings = wires.filter((other) => other.net === wire.net);
    for (const point of wire.points.slice(1, -1)) {
      const directions = new Set<string>();
      for (const other of siblings) {
        other.points.slice(1).forEach((b, index) => {
          const a = other.points[index] as Point;
          const within = (axis: 0 | 1): boolean => point[axis] >= Math.min(a[axis], b[axis]) && point[axis] <= Math.max(a[axis], b[axis]);
          if (!within(0) || !within(1)) return;
          for (const end of [a, b]) {
            if (end[0] !== point[0] || end[1] !== point[1]) directions.add(`${Math.sign(end[0] - point[0])},${Math.sign(end[1] - point[1])}`);
          }
        });
      }
      if (directions.size > 2) found.set(point.join(), point);
    }
  }
  return [...found.values()];
}

export function layoutSchematic(wire: SchematicWire, expanded: ReadonlySet<string> = new Set(), prefix = '', boxed = false): Layout {
  const blocks = wire.nodes.map((node) => {
    const path = `${prefix}/${node.id}`;
    return node.child !== undefined && expanded.has(path) ? opened(node, path, node.child, expanded) : symbol(node, path);
  });
  const placement = place(wire, orderColumns(wire, blocks), boxed);
  const byId = new Map(placement.nodes.map((placed) => [placed.node.id, placed]));
  const wires = wire.edges.flatMap((edge) => route(edge, placement, byId) ?? []);
  const height = placement.bottom + placement.tracks.lanes.size * TRACK + MARGIN;
  return { nodes: placement.nodes, wires, junctions: junctionsOf(wires), width: Math.max(1, placement.width), height };
}
