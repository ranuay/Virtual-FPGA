// SPDX-License-Identifier: GPL-2.0-only
/* eslint-disable complexity, max-params, max-lines-per-function, no-magic-numbers -- parser and geometry code */

// Copyright (C) 2026 Rune Langøy
/**
 * The RTL schematic's data (PRD.md § 3.4: RTL ANALYSIS → Open Elaborated Design →
 * Schematic), read out of `ghdl synth --out=vhdl`.
 *
 * That netlist holds every entity of the hierarchy, with its instances, so the
 * drawing is built from the student's own design and nothing is written by hand.
 * Connections are followed bit by bit through GHDL's renames, slices and
 * concatenations; what is left is cells, instances, ports and the wires between them.
 */
import type { Expr } from './netlistExpr.js';
import { readModules, type Direction, type Driver, type Instance, type Module, type Signal, type Source } from './netlistModules.js';

export interface SchematicNode {
  readonly id: string;
  readonly name: string;
  readonly kind: 'port' | 'cell' | 'component' | 'const';
  /** `AND`, `MUX`, `REG`, …; the entity's name for a component. */
  readonly op: string;
  readonly width: number;
  readonly direction?: Direction;
  readonly inputs: readonly string[];
  readonly outputs: readonly string[];
  readonly file?: string;
  readonly line?: number;
  /** A component's own implementation, drawn inside it when expanded. */
  readonly child?: SchematicWire;
}

export interface SchematicEdge {
  readonly from: string;
  readonly fromPin: string;
  readonly to: string;
  readonly toPin: string;
  /** Bits this wire carries. */
  readonly width: number;
  /** Which bit of the source pin lands on which bit of the target pin. */
  readonly bits: readonly (readonly [number, number])[];
}

export interface SchematicWire {
  readonly top: string;
  readonly nodes: readonly SchematicNode[];
  readonly edges: readonly SchematicEdge[];
}

/** One bit of a value: a cell's output bit, or a constant. */
type Bit = { readonly node: string; readonly pin: string; readonly index: number } | { readonly constant: '0' | '1' };

interface Cell {
  readonly id: string;
  readonly op: string;
  readonly width: number;
  readonly inputs: (readonly [string, readonly Bit[]])[];
  readonly source: Source;
  /** The design signal this cell leads to, and how many cells away: Vivado's naming. */
  target?: string;
  depth: number;
}

const GENERATED = /^(n\d+(_[oq])?|\w+_n\d+(_[oq])?|\w+_c_\w+|wrap_\w+)$/;
const ZERO: Bit = { constant: '0' };

const pinBits = (node: string, pin: string, width: number): Bit[] => Array.from({ length: width }, (_, index) => ({ node, pin, index }));

const constantBits = (text: string): Bit[] => [...text].reverse().map((character) => ({ constant: character === '1' ? '1' : '0' }));

class Builder {
  private readonly cells = new Map<string, Cell>();
  private readonly shared = new Map<string, Cell>();
  private readonly values = new Map<string, Bit[]>();
  private count = 0;

  constructor(private readonly module: Module, private readonly modules: ReadonlyMap<string, Module>) {
    this.seed();
  }

  /** Ports and instance outputs are where values start. */
  private seed(): void {
    for (const port of this.module.ports) {
      if (port.direction !== 'out') this.values.set(port.name.toLowerCase(), pinBits(`port:${port.name}`, port.name, port.width));
    }
    for (const instance of this.module.instances) this.seedInstance(instance);
  }

  /** An instance's ports. GHDL's own primitives have no entity: `q` and `o` are their outputs. */
  private portsFor(instance: Instance): readonly Signal[] {
    return (
      this.modules.get(instance.module.toLowerCase())?.ports ??
      instance.map.map(([formal, actual]) => ({
        name: formal,
        direction: /^(q|o)$/i.test(formal) ? ('out' as const) : ('in' as const),
        width: this.widthOf(actual),
        low: 0,
      }))
    );
  }

  private seedInstance(instance: Instance): void {
    const ports = this.portsFor(instance);
    for (const [formal, actual] of instance.map) {
      const port = ports.find((candidate) => candidate.name.toLowerCase() === formal.toLowerCase());
      if (port?.direction === 'out' && /^\w+$/.test(actual)) this.values.set(actual.toLowerCase(), pinBits(instance.label, port.name, port.width));
    }
  }

  private widthOf(name: string): number {
    return this.module.signals.get(name.toLowerCase())?.width ?? 1;
  }

  /** VHDL ignores case, and GHDL does not keep it consistent: keys are lower case. */
  signal(written: string): Bit[] {
    const name = written.toLowerCase();
    let value = this.values.get(name);
    if (value === undefined) {
      const width = this.widthOf(name);
      // Placeholder first, so a combinational loop ends instead of recursing forever.
      this.values.set(name, Array.from({ length: width }, () => ZERO));
      const driver = this.module.drivers.get(name);
      value = driver === undefined ? Array.from({ length: width }, () => ZERO) : this.driven(name, driver, width);
      this.values.set(name, value);
    }
    if (!GENERATED.test(name)) this.label(value, this.module.signals.get(name)?.name ?? written);
    return value;
  }

  /** The first design signal a cell is read as gives it its name. */
  private label(value: readonly Bit[], name: string): void {
    for (const bit of value) {
      const cell = 'node' in bit ? this.cells.get(bit.node) : undefined;
      if (cell !== undefined && cell.target === undefined) cell.target = name;
    }
  }

  private driven(name: string, driver: Driver, width: number): Bit[] {
    if (driver.t === 'select') return this.select(driver, width);
    if (driver.t === 'register') return this.register(name, driver, width);
    return this.value(driver.expr, width, driver);
  }

  private cell(op: string, width: number, inputs: Cell['inputs'], source: Source): Bit[] {
    // Identical cells are one cell, as Vivado shares `not a` between two terms.
    const key = JSON.stringify([op, width, inputs]);
    let cell = this.shared.get(key);
    if (cell === undefined) {
      this.count += 1;
      cell = { id: `cell${this.count}`, op, width, inputs, source, depth: 0 };
      this.cells.set(cell.id, cell);
      this.shared.set(key, cell);
    }
    return pinBits(cell.id, 'O', width);
  }

  private widthFor(expr: Expr): number {
    if (expr.t === 'ref') return expr.hi === undefined ? this.widthOf(expr.name) : expr.hi - (expr.lo as number) + 1;
    if (expr.t === 'lit') return expr.bits.length;
    if (expr.t === 'concat') return expr.parts.reduce((sum, part) => sum + this.widthFor(part), 0);
    if (expr.t === 'when') return Math.max(this.widthFor(expr.then), this.widthFor(expr.other));
    return Math.max(1, ...expr.args.map((arg) => this.widthFor(arg)));
  }

  value(expr: Expr, width: number, source: Source): Bit[] {
    switch (expr.t) {
      case 'ref': {
        const whole = this.signal(expr.name);
        if (expr.hi === undefined) return whole;
        const low = this.module.signals.get(expr.name.toLowerCase())?.low ?? 0;
        return whole.slice((expr.lo as number) - low, expr.hi - low + 1);
      }
      case 'lit':
        return constantBits(expr.bits);
      case 'concat':
        // Written most significant first; bits are kept least significant first.
        return [...expr.parts].reverse().flatMap((part) => this.value(part, this.widthFor(part), source));
      case 'when':
        return this.choose(expr, width, source);
      case 'op':
        return this.operate(expr, width, source);
    }
  }

  private operate(expr: Extract<Expr, { t: 'op' }>, width: number, source: Source): Bit[] {
    const compares = ['EQ', 'NE', 'LT', 'LE', 'GT', 'GE'].includes(expr.op);
    const inputs = expr.args.map((arg, index) => {
      const bits = this.value(arg, this.widthFor(arg), source);
      return [`I${index}`, bits] as const;
    });
    // `x = '0'` on one bit is an inverter, and `x = '1'` is the wire itself.
    const [left, right] = expr.args;
    if (expr.op === 'EQ' && right?.t === 'lit' && right.bits.length === 1 && inputs[0]?.[1].length === 1 && left !== undefined) {
      const bit = inputs[0][1];
      return right.bits === '1' ? [...bit] : this.cell('INV', 1, [['I0', bit]], source);
    }
    return this.cell(expr.op, compares ? 1 : width, inputs, source);
  }

  /** `x when c = '0' else y` is a two-way mux; `'1' when a > b else '0'` is the comparison. */
  private choose(expr: Extract<Expr, { t: 'when' }>, width: number, source: Source): Bit[] {
    const { cond, then, other } = expr;
    const isBit = (value: Expr, bit: string): boolean => value.t === 'lit' && value.bits === bit;
    if (isBit(then, '1') && isBit(other, '0')) return this.value(cond, 1, source);
    const test = cond.t === 'op' && cond.op === 'EQ' && cond.args[1]?.t === 'lit' && cond.args[1].bits.length === 1 ? cond : undefined;
    const selector = this.value(test?.args[0] ?? cond, 1, source);
    const whenZero = test !== undefined && (test.args[1] as { bits: string }).bits === '0';
    const [zero, one] = whenZero ? [then, other] : [other, then];
    return this.cell('MUX', width, [['I0', this.value(zero, width, source)], ['I1', this.value(one, width, source)], ['S', selector]], source);
  }

  /** GHDL lowers `case` to one comparison per choice, concatenated into a one-hot selector. */
  private oneHot(selector: Expr): { subject: Expr; keys: string[] } | undefined {
    const expressionOf = (value: Expr): Expr | undefined => {
      const driver = value.t === 'ref' && value.hi === undefined ? this.module.drivers.get(value.name.toLowerCase()) : undefined;
      return driver?.t === 'assign' ? driver.expr : undefined;
    };
    const joined = expressionOf(selector);
    if (joined?.t !== 'concat') return undefined;
    let subject: Expr | undefined;
    const keys: string[] = [];
    for (const part of joined.parts) {
      const when = expressionOf(part);
      const cond = when?.t === 'when' ? when.cond : undefined;
      if (cond?.t !== 'op' || cond.op !== 'EQ' || cond.args[1]?.t !== 'lit') return undefined;
      if (subject !== undefined && JSON.stringify(subject) !== JSON.stringify(cond.args[0])) return undefined;
      subject = cond.args[0];
      keys.push(cond.args[1].bits);
    }
    return subject === undefined ? undefined : { subject, keys };
  }

  private select(driver: Extract<Driver, { t: 'select' }>, width: number): Bit[] {
    const hot = this.oneHot(driver.selector);
    const subject = hot?.subject ?? driver.selector;
    const keyOf = (choice: string): string => {
      if (hot === undefined || choice === 'others') return choice;
      return hot.keys[choice.indexOf('1')] ?? choice;
    };
    const selectWidth = this.widthFor(subject);
    const arms = driver.arms.map((arm) => ({ value: arm.value, key: keyOf(arm.choice) }));
    const named = arms.filter((arm) => arm.key !== 'others').sort((a, b) => a.key.localeCompare(b.key));
    // `others` is a real input only when the named choices leave values uncovered.
    const rest = named.length === 2 ** selectWidth ? [] : arms.filter((arm) => arm.key === 'others');
    const inputs: Cell['inputs'] = [...named, ...rest].map((arm, index) => [
      arm.key === 'others' ? 'default' : `I${index}`,
      this.value(arm.value, width, driver),
    ]);
    inputs.push(['S', this.value(subject, selectWidth, driver)]);
    return this.cell('MUX', width, inputs, driver);
  }

  /** A register's output exists before its input is read, so feedback resolves. */
  private register(name: string, driver: Extract<Driver, { t: 'register' }>, width: number): Bit[] {
    this.count += 1;
    const cell: Cell = { id: `cell${this.count}`, op: 'REG', width, inputs: [], source: driver, depth: 0 };
    this.cells.set(cell.id, cell);
    const output = pinBits(cell.id, 'Q', width);
    this.values.set(name, output);
    cell.inputs.push(['C', this.signal(driver.clock)], ['D', this.value(driver.data, width, driver)]);
    if (driver.reset !== undefined) cell.inputs.push(['RST', this.value(driver.reset, 1, driver)]);
    return output;
  }

  /** Cells reached through unnamed signals take the name of the signal they lead to. */
  private nameCells(): Map<string, string> {
    const spread = (cell: Cell): void => {
      for (const [, bits] of cell.inputs) {
        for (const bit of bits) {
          const source = 'node' in bit ? this.cells.get(bit.node) : undefined;
          if (source === undefined || source.op === 'REG') continue;
          if (source.target !== undefined && (source.target !== cell.target || source.depth > cell.depth)) continue;
          source.target = cell.target;
          source.depth = cell.depth + 1;
          spread(source);
        }
      }
    };
    for (const cell of this.cells.values()) if (cell.target !== undefined && cell.depth === 0) spread(cell);
    const used = new Map<string, number>();
    const names = new Map<string, string>();
    for (const cell of this.cells.values()) {
      const stem = `${cell.target ?? cell.op.toLowerCase()}${cell.depth === 0 ? '' : cell.depth - 1}_i`;
      const seen = used.get(stem) ?? 0;
      used.set(stem, seen + 1);
      names.set(cell.id, seen === 0 ? stem : `${stem}__${seen - 1}`);
    }
    return names;
  }

  private portNodes(): SchematicNode[] {
    return this.module.ports.map((port) => {
      const out = port.direction === 'out';
      return {
        id: `port:${port.name}`,
        name: port.name,
        kind: 'port',
        op: out ? 'OUT' : 'IN',
        width: port.width,
        direction: port.direction,
        inputs: out ? [port.name] : [],
        outputs: out ? [] : [port.name],
      };
    });
  }

  build(child: (name: string) => SchematicWire | undefined): SchematicWire {
    const sinks: (readonly [string, string, readonly Bit[]])[] = [];
    const instances = this.module.instances.map((instance): SchematicNode => {
      const module = this.modules.get(instance.module.toLowerCase());
      const inputs = this.portsFor(instance).filter((port) => port.direction !== 'out');
      const outputs = this.portsFor(instance).filter((port) => port.direction === 'out');
      for (const port of inputs) {
        const actual = instance.map.find(([formal]) => formal.toLowerCase() === port.name.toLowerCase())?.[1];
        if (actual === undefined || actual.toLowerCase() === 'open') continue;
        const bits = /^\w+$/.test(actual) ? this.signal(actual) : constantBits(actual.replace(/["']/g, ''));
        sinks.push([instance.label, port.name, bits]);
      }
      const implementation = child(instance.module);
      return {
        id: instance.label,
        name: instance.label,
        kind: 'component',
        op: module?.name ?? instance.module,
        width: 1,
        inputs: inputs.map((port) => port.name),
        outputs: outputs.map((port) => port.name),
        ...(instance.file === undefined ? {} : { file: instance.file, line: instance.line }),
        ...(implementation === undefined ? {} : { child: implementation }),
      };
    });
    for (const port of this.module.ports) {
      if (port.direction === 'out') sinks.push([`port:${port.name}`, port.name, this.signal(port.name)]);
    }
    return this.assemble(instances, sinks);
  }

  private assemble(instances: SchematicNode[], sinks: (readonly [string, string, readonly Bit[]])[]): SchematicWire {
    const names = this.nameCells();
    const cells = [...this.cells.values()].map((cell): SchematicNode => ({
      id: cell.id,
      name: names.get(cell.id) as string,
      kind: 'cell',
      op: cell.op,
      width: cell.width,
      inputs: cell.inputs.map(([pin]) => pin),
      outputs: [cell.op === 'REG' ? 'Q' : 'O'],
      ...(cell.source.file === undefined ? {} : { file: cell.source.file, line: cell.source.line }),
    }));
    for (const cell of this.cells.values()) for (const [pin, bits] of cell.inputs) sinks.push([cell.id, pin, bits]);
    const edges = new Map<string, SchematicEdge>();
    for (const [to, toPin, bits] of sinks) {
      for (const [position, bit] of bits.entries()) {
        const from = 'node' in bit ? bit.node : `const:${bit.constant}`;
        const fromPin = 'node' in bit ? bit.pin : 'O';
        const key = `${from} ${fromPin} ${to} ${toPin}`;
        const carried = [...(edges.get(key)?.bits ?? []), ['node' in bit ? bit.index : 0, position] as const];
        edges.set(key, { from, fromPin, to, toPin, width: carried.length, bits: carried });
      }
    }
    const constants = ['0', '1']
      .filter((value) => [...edges.values()].some((edge) => edge.from === `const:${value}`))
      .map((value): SchematicNode => ({ id: `const:${value}`, name: value, kind: 'const', op: value === '0' ? 'GND' : 'VCC', width: 1, inputs: [], outputs: ['O'] }));
    return { top: this.module.name, nodes: [...this.portNodes(), ...instances, ...cells, ...constants], edges: [...edges.values()] };
  }
}

/**
 * Reads a synthesised netlist into the hierarchy under `top`. Pure: the caller supplies
 * the netlist text, so the rules are pinned by tests rather than by one GHDL run.
 */
export function parseNetlist(vhdl: string, top: string): SchematicWire {
  const modules = readModules(vhdl);
  const done = new Map<string, SchematicWire>();
  const open = new Set<string>();
  const wireOf = (name: string): SchematicWire | undefined => {
    const key = name.toLowerCase();
    const module = modules.get(key);
    if (module === undefined || open.has(key)) return undefined;
    let wire = done.get(key);
    if (wire === undefined) {
      open.add(key);
      wire = new Builder(module, modules).build(wireOf);
      open.delete(key);
      done.set(key, wire);
    }
    return wire;
  };
  return wireOf(top) ?? { top, nodes: [], edges: [] };
}
