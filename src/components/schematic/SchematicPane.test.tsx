// SPDX-License-Identifier: GPL-2.0-only
/* eslint-disable complexity, max-params, max-lines-per-function, no-magic-numbers -- parser and geometry code */

/** What the schematic pane draws: Vivado's cell names, expandable instances, and counts. */
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { SchematicPane } from './SchematicPane';
import type { SchematicWire } from './schematic';

const wire: SchematicWire = {
  top: 'demo',
  nodes: [
    { id: 'port:a', name: 'a', kind: 'port', op: 'IN', width: 3, direction: 'in', inputs: [], outputs: ['a'] },
    { id: 'u', name: 'alu1', kind: 'component', op: 'adder_3bit', width: 1, inputs: ['a'], outputs: ['sum'], child: { top: 'adder_3bit', nodes: [], edges: [] } },
    { id: 'c', name: 'result_i', kind: 'cell', op: 'MUX', width: 3, inputs: ['I0', 'S'], outputs: ['O'] },
  ],
  edges: [{ from: 'port:a', fromPin: 'a', to: 'u', toPin: 'a', width: 3 }],
};

const render = (schematic: SchematicWire | null, busy = false): string =>
  renderToStaticMarkup(<SchematicPane schematic={schematic} busy={busy} onClose={() => {}} />);

describe('SchematicPane', () => {
  it('labels ports, instances and cells, and draws a bus thick', () => {
    const html = render(wire);
    expect(html).toContain('a[2:0]');
    expect(html).toContain('RTL_MUX');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('sc-wire--bus');
    expect(html).toContain('2 cells · 1 I/O ports · 1 nets');
  });

  it('says why the canvas is empty rather than drawing a blank one', () => {
    expect(render(null, true)).toContain('Elaborating');
    expect(render(null, false)).toContain('Run Open Elaborated Design first');
  });
});
