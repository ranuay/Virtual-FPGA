// SPDX-License-Identifier: GPL-2.0-only
/* eslint-disable complexity, max-params, max-lines-per-function, no-magic-numbers -- parser and geometry code */

/** The SVG of a laid-out schematic, with Vivado's symbols and cell names. */
import type { KeyboardEvent, MouseEvent } from 'react';
import { GATES, type Layout, type PlacedNode } from './layout';
import type { SchematicNode } from './schematic';

export interface DrawingProps {
  readonly layout: Layout;
  readonly onToggle: (path: string) => void;
  readonly onOpenSource?: (file: string, line: number) => void;
}

function gatePath(op: string, w: number, h: number): string {
  if (op === 'INV') return `M0,0 L${w - 8},${h / 2} L0,${h} Z M${w - 8},${h / 2} a4,4 0 1 0 8,0 a4,4 0 1 0 -8,0`;
  if (op.endsWith('AND')) return `M0,0 H${w / 2} A${w / 2},${h / 2} 0 0 1 ${w / 2},${h} H0 Z`;
  const body = `M0,0 Q${w * 0.7},0 ${w},${h / 2} Q${w * 0.7},${h} 0,${h} Q${w * 0.25},${h / 2} 0,0 Z`;
  return op.startsWith('X') ? `${body} M-5,0 Q${w * 0.25 - 5},${h / 2} -5,${h}` : body;
}

function Symbol({ placed }: { readonly placed: PlacedNode }) {
  const { node, width: w, height: h } = placed;
  if (node.kind === 'const') {
    return <path className="sc-shape" d={node.op === 'GND' ? `M${w},${h / 2} H${w / 2} V${h} M2,${h} H${w - 2} M5,${h + 3} H${w - 5}` : `M${w},${h / 2} H${w / 2} V0 M2,0 H${w - 2}`} />;
  }
  if (node.kind === 'port' && placed.boundary === true) {
    const out = node.direction === 'out';
    return (
      <>
        <path className={node.width > 1 ? 'sc-wire sc-wire--bus' : 'sc-wire'} d={`M0,${h / 2} H${w}`} />
        <text className="sc-pin" x={out ? w - 3 : 3} y={h / 2 - 3} textAnchor={out ? 'end' : 'start'}>{node.width > 1 ? `${node.name}[${node.width - 1}:0]` : node.name}</text>
      </>
    );
  }
  if (node.kind === 'port') {
    const x = node.direction === 'out' ? 0 : w - 16;
    return (
      <>
        <path className="sc-shape" d={`M${x},3 h10 l6,6 l-6,6 h-10 Z`} />
        <text className="sc-port-name" x={node.direction === 'out' ? 20 : x - 4} y={13} textAnchor={node.direction === 'out' ? 'start' : 'end'}>
          {node.width > 1 ? `${node.name}[${node.width - 1}:0]` : node.name}
        </text>
      </>
    );
  }
  if (node.op === 'MUX') return <path className="sc-shape" d={`M0,0 L${w},8 V${h - 8} L0,${h} Z`} />;
  return GATES.includes(node.op) ? <path className="sc-shape" d={gatePath(node.op, w, h)} /> : <rect className="sc-box" width={w} height={h} />;
}

/** Pin names on boxes and muxes; a gate's shape already says which side is which. */
function PinNames({ placed }: { readonly placed: PlacedNode }) {
  const { node, pins, width } = placed;
  if (node.kind === 'port' || node.kind === 'const' || GATES.includes(node.op)) return null;
  return (
    <>
      {[...pins].map(([name, [x, y]]) => (
        <text key={name} className="sc-pin" x={x === width ? x - 3 : x + 3} y={y + 3} textAnchor={x === width ? 'end' : 'start'}>{name}</text>
      ))}
    </>
  );
}

function Labels({ placed }: { readonly placed: PlacedNode }) {
  const { node, width, height } = placed;
  if (node.kind === 'port' || node.kind === 'const') return null;
  return (
    <>
      <text className="sc-name" x={width / 2} y={-4}>{node.name}</text>
      <text className="sc-op" x={width / 2} y={height + 11}>{node.kind === 'component' ? node.op : `RTL_${node.op}`}</text>
    </>
  );
}

function actionOf(node: SchematicNode, path: string, { onToggle, onOpenSource }: DrawingProps): (() => void) | undefined {
  if (node.child !== undefined) return () => onToggle(path);
  const { file, line } = node;
  return file !== undefined && line !== undefined && onOpenSource !== undefined ? () => onOpenSource(file, line) : undefined;
}

function Node(props: DrawingProps & { readonly placed: PlacedNode }) {
  const { placed } = props;
  const { node, x, y, inner } = placed;
  const activate = actionOf(node, placed.path, props);
  const events =
    activate === undefined
      ? {}
      : {
          role: 'button',
          tabIndex: 0,
          onClick: (event: MouseEvent) => {
            event.stopPropagation();
            activate();
          },
          onKeyDown: (event: KeyboardEvent) => {
            if (event.key !== 'Enter' && event.key !== ' ') return;
            event.preventDefault();
            event.stopPropagation();
            activate();
          },
        };
  const expandable = node.child !== undefined;
  return (
    <g className={`sc-node sc-node--${node.kind}${activate === undefined ? '' : ' sc-node--linked'}`} transform={`translate(${x} ${y})`} aria-expanded={expandable ? inner !== undefined : undefined} {...events}>
      <title>{`${node.name} (${node.op})`}</title>
      {inner === undefined ? <Symbol placed={placed} /> : <rect className="sc-box sc-box--open" width={placed.width} height={placed.height} />}
      {inner === undefined && <PinNames placed={placed} />}
      <Labels placed={placed} />
      {expandable && (
        <>
          <rect className="sc-expand-box" x={3} y={3} width={13} height={13} rx={2} />
          <text className="sc-expand" x={9.5} y={10}>{inner === undefined ? '+' : '−'}</text>
        </>
      )}
      {inner !== undefined && (
        <g transform="translate(0 22)">
          <Drawing {...props} layout={inner} />
        </g>
      )}
    </g>
  );
}

export function Drawing(props: DrawingProps) {
  const { layout } = props;
  return (
    <>
      <g className="sc-wires">
        {layout.wires.map((wire) => (
          <path key={wire.key} className={wire.bus ? 'sc-wire sc-wire--bus' : 'sc-wire'} d={`M${wire.points.map((point) => point.join(' ')).join(' L')}`} />
        ))}
        {layout.junctions.map(([x, y]) => <circle key={`${x},${y}`} className="sc-junction" cx={x} cy={y} r={2.5} />)}
      </g>
      {layout.nodes.map((placed) => <Node key={placed.path} {...props} placed={placed} />)}
    </>
  );
}
