// SPDX-License-Identifier: GPL-2.0-only
/**
 * The RTL schematic view (PRD.md § 3.4, § 7.2: RTL ANALYSIS → Open Elaborated Design →
 * Schematic): the elaborated design drawn the way Vivado draws a cell. Expanded child
 * schematics stay inside the measured canvas, which can be fitted or zoomed without
 * painting over the workbench console.
 */
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react';
import { CloseButton } from '../workbench/CloseButton';
import { ScrollArea } from '../workbench/ScrollArea';
import { layoutSchematic, nodeSummary, outlineOf, shapeOf, sizeOf, type PlacedNode, type SchematicWire, type Shape } from './schematic';
import './SchematicPane.css';

export interface SchematicPaneProps {
  /** The backend's latest `SCHEMATIC` frame; null before one arrives. */
  schematic: SchematicWire | null;
  /** The step is running: the view says so instead of drawing an empty canvas. */
  busy: boolean;
  /** The click on a block with a source line. Absent when the block has none. */
  onOpenSource?: (file: string, line: number) => void;
  onClose: () => void;
}

type SchematicNode = SchematicWire['nodes'][number];
type OpenSource = (file: string, line: number) => void;

const KIND_LABEL: Readonly<Record<SchematicNode['kind'], string>> = {
  port: 'port',
  logic: 'logic',
  reg: 'register',
  component: 'component',
};

/** A labelled block is drawn inset by this much, and its two text lines sit here. */
const INSET = 8;
const NAME_Y = -2;
const OP_Y = 11;
/** A gate's label sits just outside its outline, above and below. */
const GATE_NAME_Y = 8;
const GATE_OP_Y = 14;
const EXPAND_X = 10;
const EXPAND_Y = 14;
const CHILD_OFFSET = 48;
const MAX_ZOOM = 3;
const MIN_ZOOM = 0.25;
const ZOOM_STEP = 1.25;
const ZOOM_PERCENT = 100;
const TOOLBAR_HEIGHT = 36;
const FIT_PADDING = 24;

interface SchematicBounds {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
  readonly width: number;
  readonly height: number;
}

/** A gate's symbol, drawn from the module's pure geometry. */
function Glyph({ shape }: { readonly shape: Exclude<Shape, 'box'> }) {
  const outline = outlineOf(shape);
  if (outline === undefined) return null;
  return (
    <>
      <path className="sc-gate-shape" d={outline.path} />
      {outline.extra !== undefined && <path className="sc-gate-shape" d={outline.extra} />}
    </>
  );
}

function lineOf(node: SchematicNode): { file: string; line: number } | undefined {
  return node.file !== undefined && node.line !== undefined ? { file: node.file, line: node.line } : undefined;
}

function titleOf(node: SchematicNode): string {
  const target = lineOf(node);
  const where = target === undefined ? KIND_LABEL[node.kind] : `${KIND_LABEL[node.kind]}, ${target.file}:${target.line}`;
  return `${node.name}: ${nodeSummary(node)} (${where})`;
}

/** Enter or Space activates a block the way a button does, since an SVG group is not one. */
function keyHandler(open: (() => void) | undefined) {
  return open === undefined
    ? undefined
    : (event: KeyboardEvent<SVGGElement>): void => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        open();
      };
}

function LabelBox({ node, width, height }: { readonly node: SchematicNode; readonly width: number; readonly height: number }) {
  return (
    <>
      <rect x={-width / 2} y={-height / 2} width={width} height={height} rx={4} />
      <text className="sc-node-name" x={-width / 2 + INSET} y={NAME_Y}>{node.name}</text>
      <text className="sc-node-op" x={-width / 2 + INSET} y={OP_Y}>{nodeSummary(node)}</text>
    </>
  );
}

function GateSymbol({ node, shape, height }: { readonly node: SchematicNode; readonly shape: Exclude<Shape, 'box'>; readonly height: number }) {
  return (
    <>
      <Glyph shape={shape} />
      <text className="sc-gate-name" x={0} y={-height / 2 - GATE_NAME_Y}>{node.name}</text>
      <text className="sc-gate-op" x={0} y={height / 2 + GATE_OP_Y}>{nodeSummary(node)}</text>
    </>
  );
}

function NodeBox({
  entry,
  path,
  expandedPaths,
  onToggle,
  onOpenSource,
}: {
  readonly entry: PlacedNode;
  readonly path: string;
  readonly expandedPaths: ReadonlySet<string>;
  readonly onToggle: (path: string) => void;
  readonly onOpenSource?: OpenSource;
}) {
  const { node, x, y } = entry;
  const target = lineOf(node);
  const shape = shapeOf(node);
  const { width, height } = sizeOf(node);
  const child = node.children?.[0];
  const expanded = child !== undefined && expandedPaths.has(path);
  const activate = interactionFor({ child, target, onOpenSource, onToggle: () => onToggle(path) });
  const interactive = activate !== undefined;
  return (
    <g className={nodeClass(node, shape, interactive)} transform={`translate(${x} ${y})`} role={interactive ? 'button' : undefined} tabIndex={interactive ? 0 : undefined} aria-expanded={child === undefined ? undefined : expanded} onClick={activate} onKeyDown={keyHandler(activate)}>
      <title>{nodeTitle(node, child, expanded)}</title>
      {nodeBody({ node, shape, width, height })}
      <NodeExtras node={node} path={path} child={child} expanded={expanded} expandedPaths={expandedPaths} onToggle={onToggle} onOpenSource={onOpenSource} />
    </g>
  );
}

function interactionFor({
  child,
  target,
  onOpenSource,
  onToggle,
}: {
  readonly child: SchematicWire | undefined;
  readonly target: { file: string; line: number } | undefined;
  readonly onOpenSource: OpenSource | undefined;
  readonly onToggle: () => void;
}): (() => void) | undefined {
  if (child !== undefined) return () => onToggle();
  if (target !== undefined && onOpenSource !== undefined) return () => onOpenSource(target.file, target.line);
  return undefined;
}

function nodeClass(node: SchematicNode, shape: Shape, interactive: boolean): string {
  return ['sc-node', `sc-node--${node.kind}`, shape === 'box' ? '' : 'sc-node--gate', interactive ? 'sc-node--linked' : '']
    .filter((name) => name !== '')
    .join(' ');
}

function nodeTitle(node: SchematicNode, child: SchematicWire | undefined, expanded: boolean): string {
  const suffix = child === undefined ? '' : expanded ? ' (expanded)' : ' (click to expand)';
  return `${titleOf(node)}${suffix}`;
}

function nodeBody({ node, shape, width, height }: { readonly node: SchematicNode; readonly shape: Shape; readonly width: number; readonly height: number }): ReactNode {
  return shape === 'box' ? <LabelBox node={node} width={width} height={height} /> : <GateSymbol node={node} shape={shape} height={height} />;
}

function NodeExtras({
  node,
  path,
  child,
  expanded,
  expandedPaths,
  onToggle,
  onOpenSource,
}: {
  readonly node: SchematicNode;
  readonly path: string;
  readonly child: SchematicWire | undefined;
  readonly expanded: boolean;
  readonly expandedPaths: ReadonlySet<string>;
  readonly onToggle: (path: string) => void;
  readonly onOpenSource?: OpenSource;
}) {
  if (child === undefined) return null;
  return (
    <>
      <text className="sc-expand" x={sizeOf(node).width / 2 - EXPAND_X} y={-sizeOf(node).height / 2 + EXPAND_Y}>{expanded ? '−' : '+'}</text>
      {expanded && (
        <NestedCanvas
          schematic={child}
          path={path}
          expandedPaths={expandedPaths}
          onToggle={onToggle}
          onOpenSource={onOpenSource}
          parentHeight={sizeOf(node).height}
        />
      )}
    </>
  );
}

/** Draws a component's implementation below its parent block without replacing the parent view. */
function NestedCanvas({
  schematic,
  path,
  expandedPaths,
  onToggle,
  onOpenSource,
  parentHeight,
}: {
  readonly schematic: SchematicWire;
  readonly path: string;
  readonly expandedPaths: ReadonlySet<string>;
  readonly onToggle: (path: string) => void;
  readonly onOpenSource?: OpenSource;
  readonly parentHeight: number;
}) {
  const layout = layoutSchematic(schematic);
  const bounds = boundsOf(schematic, expandedPaths, path);
  const top = parentHeight / 2 + CHILD_OFFSET;
  return (
    <g className="sc-child" transform={`translate(${-bounds.width / 2 - bounds.minX} ${top - bounds.minY})`}>
      <rect className="sc-child__background" x={0} y={0} width={layout.width} height={layout.height} rx={6} />
      <text className="sc-child__title" x={8} y={16}>{schematic.top}</text>
      <g className="sc-edges">
        {layout.edges.map((edge) => <path key={`${edge.from}->${edge.to}`} d={edge.d} />)}
      </g>
      {layout.nodes.map((entry) => (
        <NodeBox
          key={entry.node.id}
          entry={entry}
          path={`${path}/${entry.node.id}`}
          expandedPaths={expandedPaths}
          onToggle={onToggle}
          onOpenSource={onOpenSource}
        />
      ))}
    </g>
  );
}

function emptyText(busy: boolean): string {
  return busy ? 'Elaborating the design…' : 'Run Open Elaborated Design first: the schematic is of a design that elaborated.';
}

function Counts({ schematic }: { readonly schematic: SchematicWire }) {
  const inputs = schematic.nodes.filter((node) => node.direction === 'in').length;
  const outputs = schematic.nodes.filter((node) => node.direction === 'out').length;
  return (
    <span className="sc-counts">
      {schematic.nodes.length - inputs - outputs} cells · {inputs + outputs} I/O ports · {schematic.edges.length} nets
    </span>
  );
}

/** Returns the full visible bounds, including every currently expanded child schematic. */
function boundsOf(schematic: SchematicWire, expandedPaths: ReadonlySet<string>, prefix: string): SchematicBounds {
  const layout = layoutSchematic(schematic);
  let minX = 0;
  let minY = 0;
  let maxX = layout.width;
  let maxY = layout.height;
  for (const entry of layout.nodes) {
    const child = entry.node.children?.[0];
    const key = `${prefix}/${entry.node.id}`;
    if (child === undefined || !expandedPaths.has(key)) continue;
    const childBounds = boundsOf(child, expandedPaths, key);
    const originX = entry.x - childBounds.width / 2 - childBounds.minX;
    const originY = entry.y + sizeOf(entry.node).height / 2 + CHILD_OFFSET - childBounds.minY;
    minX = Math.min(minX, originX + childBounds.minX);
    minY = Math.min(minY, originY + childBounds.minY);
    maxX = Math.max(maxX, originX + childBounds.maxX);
    maxY = Math.max(maxY, originY + childBounds.maxY);
  }
  return { minX, minY, maxX, maxY, width: Math.max(1, maxX - minX), height: Math.max(1, maxY - minY) };
}

function useFitScale(targetRef: RefObject<HTMLDivElement | null>, bounds: SchematicBounds): number {
  const [size, setSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const target = targetRef.current;
    if (target === null) return undefined;
    const update = () => setSize({ width: target.clientWidth, height: target.clientHeight });
    update();
    const observer = new ResizeObserver(update);
    observer.observe(target);
    return () => observer.disconnect();
  }, [targetRef, bounds.width, bounds.height]);
  const availableHeight = Math.max(1, size.height - TOOLBAR_HEIGHT);
  return size.width > 0 && size.height > 0 ? Math.min(1, (size.width - FIT_PADDING) / bounds.width, availableHeight / bounds.height) : 1;
}

function SchematicToolbar({ scale, onFit, onZoom }: { readonly scale: number; readonly onFit: () => void; readonly onZoom: (factor: number) => void }) {
  return (
    <div className="sc-toolbar" role="toolbar" aria-label="Schematic view controls">
      <button type="button" onClick={onFit} aria-label="Fit schematic to view">Fit</button>
      <button type="button" onClick={() => onZoom(1 / ZOOM_STEP)} aria-label="Zoom out">−</button>
      <span aria-live="polite">{Math.round(scale * ZOOM_PERCENT)}%</span>
      <button type="button" onClick={() => onZoom(ZOOM_STEP)} aria-label="Zoom in">+</button>
    </div>
  );
}

function SchematicSvg({
  schematic,
  bounds,
  scale,
  expandedPaths,
  onToggle,
  onOpenSource,
}: {
  readonly schematic: SchematicWire;
  readonly bounds: SchematicBounds;
  readonly scale: number;
  readonly expandedPaths: ReadonlySet<string>;
  readonly onToggle: (path: string) => void;
  readonly onOpenSource?: OpenSource;
}) {
  const layout = layoutSchematic(schematic);
  return (
    <svg width={Math.max(1, Math.round(bounds.width * scale))} height={Math.max(1, Math.round(bounds.height * scale))} viewBox={`${bounds.minX} ${bounds.minY} ${bounds.width} ${bounds.height}`} role="img" aria-label={`RTL schematic of ${schematic.top}`}>
      <g className="sc-edges">
        {layout.edges.map((edge) => <path key={`${edge.from}->${edge.to}`} d={edge.d} />)}
        {layout.edges.map((edge) => edge.junction === undefined ? undefined : <circle key={`junction-${edge.from}->${edge.to}`} className="sc-junction" cx={edge.junction[0]} cy={edge.junction[1]} r={2.5} />)}
      </g>
      {layout.nodes.map((entry) => <NodeBox key={entry.node.id} entry={entry} path={`/${entry.node.id}`} expandedPaths={expandedPaths} onToggle={onToggle} onOpenSource={onOpenSource} />)}
    </svg>
  );
}

/** The drawing itself: expanded content is included in the SVG's measured viewBox. */
function Canvas({ schematic, onOpenSource }: { readonly schematic: SchematicWire; readonly onOpenSource?: OpenSource }) {
  const canvasRef = useRef<HTMLDivElement>(null);
  const [expandedPaths, setExpandedPaths] = useState<ReadonlySet<string>>(() => new Set());
  const [zoom, setZoom] = useState<number | null>(null);
  const bounds = useMemo(() => boundsOf(schematic, expandedPaths, ''), [schematic, expandedPaths]);
  const fitScale = useFitScale(canvasRef, bounds);
  const scale = zoom ?? fitScale;
  const toggle = (path: string) => {
    setExpandedPaths((current) => {
      const next = new Set(current);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  };
  const changeZoom = (factor: number) => setZoom((current) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, (current ?? fitScale) * factor)));
  return (
    <div className="sc-canvas" ref={canvasRef}>
      <SchematicToolbar scale={scale} onFit={() => setZoom(null)} onZoom={changeZoom} />
      <ScrollArea className="sc-scroll">
        <SchematicSvg schematic={schematic} bounds={bounds} scale={scale} expandedPaths={expandedPaths} onToggle={toggle} onOpenSource={onOpenSource} />
      </ScrollArea>
    </div>
  );
}

export function SchematicPane({ schematic, busy, onOpenSource, onClose }: SchematicPaneProps) {
  return (
    <section className="sc-pane" aria-label="RTL schematic">
      <header className="sc-head">
        <span className="sc-title">{schematic === null ? 'Open Elaborated Design' : schematic.top}</span>
        <span className="sc-subtitle">Schematic</span>
        {schematic !== null && <Counts schematic={schematic} />}
        <CloseButton label="Close the schematic" hint="Back to the code (Esc)" onClick={onClose} />
      </header>
      {schematic === null ? <p className="sc-note">{emptyText(busy)}</p> : <Canvas schematic={schematic} onOpenSource={onOpenSource} />}
      {schematic?.omitted !== undefined && <p className="sc-note">{schematic.omitted} more blocks are not drawn: the netlist is too large for one view.</p>}
    </section>
  );
}
