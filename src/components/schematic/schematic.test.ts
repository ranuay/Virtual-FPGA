// SPDX-License-Identifier: GPL-2.0-only
/* eslint-disable complexity, max-params, max-lines-per-function, no-magic-numbers -- parser and geometry code */

/** Reading the backend's body, and the layout rules: nesting, pins, and clear wires. */
import { describe, expect, it } from 'vitest';
import { layoutSchematic, type Layout } from './layout';
import { parseSchematic, type SchematicNode, type SchematicWire } from './schematic';

const port = (name: string, direction: 'in' | 'out'): SchematicNode => ({
  id: `port:${name}`, name, kind: 'port', op: direction.toUpperCase(), width: 1, direction,
  inputs: direction === 'out' ? [name] : [], outputs: direction === 'in' ? [name] : [],
});
const gate = (id: string): SchematicNode => ({ id, name: id, kind: 'cell', op: 'AND', width: 1, inputs: ['I0', 'I1'], outputs: ['O'] });
const edge = (from: string, fromPin: string, to: string, toPin: string) => ({ from, fromPin, to, toPin, width: 1 });

const leaf: SchematicWire = {
  top: 'leaf',
  nodes: [port('a', 'in'), port('y', 'out'), gate('g')],
  edges: [edge('port:a', 'a', 'g', 'I0'), edge('g', 'O', 'port:y', 'y')],
};
const top: SchematicWire = {
  top: 'top',
  nodes: [port('a', 'in'), port('y', 'out'), { id: 'u', name: 'u', kind: 'component', op: 'leaf', width: 1, inputs: ['a'], outputs: ['y'], child: leaf }, gate('g')],
  edges: [edge('port:a', 'a', 'u', 'a'), edge('u', 'y', 'g', 'I0'), edge('port:a', 'a', 'g', 'I1'), edge('g', 'O', 'port:y', 'y')],
};

/** Whether any straight run passes through the inside of a block. */
function crossings(layout: Layout): string[] {
  return layout.wires.flatMap((wire) =>
    wire.points.slice(1).flatMap((b, index) => {
      const a = wire.points[index] ?? b;
      return layout.nodes
        .filter((box) => Math.min(a[0], b[0]) < box.x + box.width && Math.max(a[0], b[0]) > box.x && Math.min(a[1], b[1]) < box.y + box.height && Math.max(a[1], b[1]) > box.y)
        .map((box) => `${wire.key} through ${box.node.id}`);
    }),
  );
}

describe('parseSchematic', () => {
  it('reads a nested body and rejects what is not one', () => {
    expect(parseSchematic(JSON.stringify(top))?.nodes[2]?.child?.top).toBe('leaf');
    expect(parseSchematic('nonsense')).toBeUndefined();
    expect(parseSchematic('{"top":1}')).toBeUndefined();
  });
});

describe('layoutSchematic', () => {
  it('draws an expanded component around its contents, pins level with the inner ports', () => {
    const closed = layoutSchematic(top);
    const open = layoutSchematic(top, new Set(['/u']));
    const box = open.nodes.find((node) => node.node.id === 'u');
    expect(box?.inner?.nodes.map((node) => node.node.id)).toContain('g');
    expect(box?.width).toBe(box?.inner?.width);
    const inner = box?.inner?.nodes.find((node) => node.node.id === 'port:a');
    expect(box?.pins.get('a')?.[0]).toBe(0);
    expect(box?.pins.get('a')?.[1]).toBe(22 + (inner?.y ?? 0) + (inner?.height ?? 0) / 2);
    expect(open.width).toBeGreaterThan(closed.width);
  });

  it('never runs a wire through a block, even one that skips a column', () => {
    expect(crossings(layoutSchematic(top))).toEqual([]);
    expect(crossings(layoutSchematic(top, new Set(['/u'])))).toEqual([]);
  });

  it('dots a fan-out once', () => {
    expect(layoutSchematic(top).junctions).toHaveLength(1);
  });
});
