// SPDX-License-Identifier: GPL-2.0-only
/* eslint-disable complexity, max-params, max-lines-per-function, no-magic-numbers -- parser and geometry code */

/**
 * The RTL schematic as the pane receives it (`server/src/engines/netlist.ts`), and the
 * check that a frame really is one.
 */
export interface SchematicNode {
  readonly id: string;
  readonly name: string;
  readonly kind: 'port' | 'cell' | 'component' | 'const';
  readonly op: string;
  readonly width: number;
  readonly direction?: 'in' | 'out' | 'inout';
  readonly inputs: readonly string[];
  readonly outputs: readonly string[];
  readonly file?: string;
  readonly line?: number;
  readonly child?: SchematicWire;
}

export interface SchematicEdge {
  readonly from: string;
  readonly fromPin: string;
  readonly to: string;
  readonly toPin: string;
  readonly width: number;
}

export interface SchematicWire {
  readonly top: string;
  readonly nodes: readonly SchematicNode[];
  readonly edges: readonly SchematicEdge[];
}

const KINDS: readonly string[] = ['port', 'cell', 'component', 'const'];

function isNode(value: unknown): value is SchematicNode {
  const node = value as SchematicNode | null;
  return (
    typeof node === 'object' &&
    node !== null &&
    typeof node.id === 'string' &&
    typeof node.name === 'string' &&
    typeof node.op === 'string' &&
    KINDS.includes(node.kind) &&
    Array.isArray(node.inputs) &&
    Array.isArray(node.outputs)
  );
}

function wireOf(value: unknown): SchematicWire | undefined {
  const wire = value as SchematicWire | null;
  if (typeof wire !== 'object' || wire === null || typeof wire.top !== 'string' || !Array.isArray(wire.nodes)) return undefined;
  const nodes = wire.nodes.filter(isNode).map((node) => {
    const child = node.child === undefined ? undefined : wireOf(node.child);
    return child === undefined ? { ...node, child: undefined } : { ...node, child };
  });
  const ids = new Set(nodes.map((node) => node.id));
  const edges = Array.isArray(wire.edges) ? wire.edges.filter((edge) => ids.has(edge?.from) && ids.has(edge?.to)) : [];
  return { top: wire.top, nodes, edges };
}

export function parseSchematic(text: string): SchematicWire | undefined {
  try {
    return wireOf(JSON.parse(text));
  } catch {
    return undefined;
  }
}
