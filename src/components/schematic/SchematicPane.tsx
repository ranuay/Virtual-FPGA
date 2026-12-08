// SPDX-License-Identifier: GPL-2.0-only
/**
 * The RTL schematic view (PRD.md § 3.4, § 7.2: RTL ANALYSIS → Open Elaborated Design →
 * Schematic): the elaborated design drawn the way Vivado draws a cell. Expanded child
 * schematics stay inside the measured canvas, which can be fitted or zoomed without
 * painting over the workbench console.
 */
import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { CloseButton } from '../workbench/CloseButton';
import { ScrollArea } from '../workbench/ScrollArea';
import { Drawing } from './Drawing';
import { layoutSchematic } from './layout';
import type { SchematicWire } from './schematic';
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

type OpenSource = (file: string, line: number) => void;

const MAX_ZOOM = 3;
const MIN_ZOOM = 0.25;
const ZOOM_STEP = 1.25;
const ZOOM_PERCENT = 100;
const TOOLBAR_HEIGHT = 36;
const FIT_PADDING = 24;

function emptyText(busy: boolean): string {
  return busy ? 'Elaborating the design…' : 'Run Open Elaborated Design first: the schematic is of a design that elaborated.';
}

function Counts({ schematic }: { readonly schematic: SchematicWire }) {
  const cells = schematic.nodes.filter((node) => node.kind === 'cell' || node.kind === 'component').length;
  const ports = schematic.nodes.filter((node) => node.kind === 'port').length;
  const nets = new Set(schematic.edges.map((edge) => `${edge.from}/${edge.fromPin}`)).size;
  return (
    <span className="sc-counts">
      {cells} cells · {ports} I/O ports · {nets} nets
    </span>
  );
}

function useFitScale(targetRef: RefObject<HTMLDivElement | null>, bounds: { readonly width: number; readonly height: number }): number {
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

/** The drawing itself: expanding a component lays the whole design out again around it. */
function Canvas({ schematic, onOpenSource }: { readonly schematic: SchematicWire; readonly onOpenSource?: OpenSource }) {
  const canvasRef = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set());
  const [zoom, setZoom] = useState<number | null>(null);
  const layout = useMemo(() => layoutSchematic(schematic, expanded), [schematic, expanded]);
  const fitScale = useFitScale(canvasRef, layout);
  const scale = zoom ?? fitScale;
  const toggle = (path: string) => {
    setExpanded((current) => {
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
        <svg width={Math.round(layout.width * scale)} height={Math.round(layout.height * scale)} viewBox={`0 0 ${layout.width} ${layout.height}`} role="img" aria-label={`RTL schematic of ${schematic.top}`}>
          <Drawing layout={layout} onToggle={toggle} onOpenSource={onOpenSource} />
        </svg>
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
    </section>
  );
}
