// SPDX-License-Identifier: GPL-2.0-only
/* eslint-disable complexity, max-params, max-lines-per-function, no-magic-numbers -- parser and geometry code */

/** Splits GHDL's synthesised VHDL into its modules: ports, signals, and statements. */
import { parseExpression, type Expr } from './netlistExpr.js';

export type Direction = 'in' | 'out' | 'inout';

export interface Signal {
  readonly name: string;
  readonly width: number;
  /** The lowest index of the declared range. */
  readonly low: number;
  readonly direction?: Direction;
}

export interface Source {
  readonly file?: string;
  readonly line?: number;
}

export type Driver = Source &
  (
    | { readonly t: 'assign'; readonly expr: Expr }
    | { readonly t: 'select'; readonly selector: Expr; readonly arms: readonly { readonly value: Expr; readonly choice: string }[] }
    | { readonly t: 'register'; readonly data: Expr; readonly clock: string; readonly reset?: Expr; readonly resetValue?: Expr }
  );

export interface Instance extends Source {
  readonly label: string;
  readonly module: string;
  readonly map: readonly (readonly [string, string])[];
}

export interface Module {
  readonly name: string;
  readonly ports: Signal[];
  readonly signals: Map<string, Signal>;
  readonly drivers: Map<string, Driver>;
  readonly instances: Instance[];
}

const SOURCE_COMMENT = /^\s*--\s*(\S+\.vhdl?):(\d+)(?::\d+)?\s*$/i;

function rangeOf(type: string, subtypes: ReadonlyMap<string, string>): { width: number; low: number } {
  const resolved = subtypes.get(type.trim().toLowerCase()) ?? type;
  const range = /\(\s*(\d+)\s+(?:downto|to)\s+(\d+)\s*\)/i.exec(resolved);
  if (range === null) return { width: 1, low: 0 };
  const left = Number(range[1]);
  const right = Number(range[2]);
  return { width: Math.abs(left - right) + 1, low: Math.min(left, right) };
}

function stripComments(text: string): string {
  return text.replace(/--(?=(?:[^"\n]*"[^"\n]*")*[^"\n]*$).*$/gm, '');
}

function subtypesOf(text: string): Map<string, string> {
  const subtypes = new Map<string, string>();
  for (const [, name, type] of text.matchAll(/\bsubtype\s+(\w+)\s+is\s+([^;]+);/gi)) {
    subtypes.set((name as string).toLowerCase(), type as string);
  }
  return subtypes;
}

function portsOf(body: string, subtypes: ReadonlyMap<string, string>): Signal[] {
  const ports: Signal[] = [];
  const pattern = /(\w+(?:\s*,\s*\w+)*)\s*:\s*(inout|in|out)\s+(\w+(?:\s*\([^)]*\))?)/gi;
  for (const [, names, direction, type] of body.matchAll(pattern)) {
    for (const name of (names as string).split(',')) {
      ports.push({ name: name.trim(), direction: (direction as string).toLowerCase() as Direction, ...rangeOf(type as string, subtypes) });
    }
  }
  return ports;
}

/** Statements end at a `;` outside parentheses; each keeps the source comment above it. */
function statementsOf(body: string): { text: string; source: Source }[] {
  const result: { text: string; source: Source }[] = [];
  let source: Source = {};
  let buffer = '';
  let depth = 0;
  let inProcess = false;
  for (const raw of body.split('\n')) {
    const comment = SOURCE_COMMENT.exec(raw);
    if (comment !== null) {
      source = { file: comment[1] as string, line: Number(comment[2]) };
      continue;
    }
    const line = stripComments(raw).trim();
    if (line === '') continue;
    buffer += `${buffer === '' ? '' : ' '}${line}`;
    depth += line.split('(').length - line.split(')').length;
    inProcess ||= /^process\b/i.test(buffer);
    const complete = inProcess ? /\bend\s+process\s*;$/i.test(buffer) : depth <= 0 && buffer.endsWith(';');
    if (!complete) continue;
    result.push({ text: buffer.slice(0, -1).trim(), source });
    buffer = '';
    depth = 0;
    inProcess = false;
    source = {};
  }
  return result;
}

function readInstance(module: Module, text: string, source: Source): boolean {
  const match = /^(\w+)\s*:\s*(?:entity\s+)?(?:\w+\.)?(\w+)(?:\s*\(\w+\))?\s+(?:generic\s+map\s*\([\s\S]*?\)\s*)?port\s+map\s*\(([\s\S]*)\)$/i.exec(text);
  if (match === null) return false;
  const map = (match[3] as string)
    .split(/,(?![^()]*\))/)
    .map((entry) => entry.split('=>').map((part) => part.trim()))
    .filter((entry) => entry.length === 2)
    .map((entry) => [entry[0] as string, entry[1] as string] as const);
  module.instances.push({ label: match[1] as string, module: match[2] as string, map, ...source });
  return true;
}

function readSelect(module: Module, text: string, source: Source): boolean {
  const match = /^with\s+([\s\S]+?)\s+select\s+(\w+)\s*<=\s*([\s\S]+)$/i.exec(text);
  if (match === null) return false;
  const arms = (match[3] as string).split(',').flatMap((arm) => {
    const parts = /^\s*([\s\S]+?)\s+when\s+("[^"]*"|'.'|others)\s*$/i.exec(arm);
    return parts === null ? [] : [{ value: parseExpression(parts[1] as string), choice: (parts[2] as string).replace(/["']/g, '') }];
  });
  module.drivers.set((match[2] as string).toLowerCase(), { t: 'select', selector: parseExpression(match[1] as string), arms, ...source });
  return true;
}

/** `process (clk) … if rising_edge (clk) then q <= d;`, with or without an asynchronous reset. */
function readProcess(module: Module, text: string, source: Source): boolean {
  if (!/^process\b/i.test(text)) return false;
  const clock = /\b(?:rising|falling)_edge\s*\(\s*(\w+)\s*\)/i.exec(text);
  if (clock === null) return true;
  const reset = /\bbegin\s+if\s+(?!(?:rising|falling)_edge)([\s\S]+?)\s+then\b([\s\S]*?)\belsif\b/i.exec(text);
  const resetValues = new Map<string, Expr>();
  for (const [, target, value] of (reset?.[2] ?? '').matchAll(/(\w+)\s*<=\s*([^;]+);/g)) {
    resetValues.set(target as string, parseExpression(value as string));
  }
  const clocked = text.slice(clock.index + clock[0].length);
  for (const [, target, value] of clocked.matchAll(/(\w+)\s*<=\s*([^;]+);/g)) {
    const resetValue = resetValues.get(target as string);
    module.drivers.set((target as string).toLowerCase(), {
      t: 'register',
      data: parseExpression(value as string),
      clock: clock[1] as string,
      ...(reset === null || resetValue === undefined ? {} : { reset: parseExpression(reset[1] as string), resetValue }),
      ...source,
    });
  }
  return true;
}

function readStatement(module: Module, text: string, source: Source): void {
  if (readProcess(module, text, source) || readInstance(module, text, source) || readSelect(module, text, source)) return;
  const assign = /^(\w+)\s*<=\s*([\s\S]+)$/.exec(text);
  if (assign === null) return;
  module.drivers.set((assign[1] as string).toLowerCase(), { t: 'assign', expr: parseExpression(assign[2] as string), ...source });
}

function readArchitecture(module: Module, text: string, subtypes: ReadonlyMap<string, string>): void {
  const begin = /^\s*begin\b/im.exec(text);
  if (begin === null) return;
  for (const [, names, type] of stripComments(text.slice(0, begin.index)).matchAll(/\bsignal\s+([\w\s,]+?)\s*:\s*([^;:]+)(?::=[^;]*)?;/gi)) {
    for (const name of (names as string).split(',')) {
      module.signals.set(name.trim().toLowerCase(), { name: name.trim(), ...rangeOf(type as string, subtypes) });
    }
  }
  // GHDL declares a value that never changes as a constant.
  for (const [, name, type, value] of text.slice(0, begin.index).matchAll(/\bconstant\s+(\w+)\s*:\s*([^;:]+):=\s*([^;]+);/gi)) {
    const key = (name as string).toLowerCase();
    module.signals.set(key, { name: name as string, ...rangeOf(type as string, subtypes) });
    module.drivers.set(key, { t: 'assign', expr: parseExpression(value as string) });
  }
  for (const { text: statement, source } of statementsOf(text.slice(begin.index + begin[0].length))) {
    readStatement(module, statement, source);
  }
}

/** Every module in the netlist, by lower-cased name: VHDL does not tell cases apart. */
export function readModules(vhdl: string): Map<string, Module> {
  const modules = new Map<string, Module>();
  const subtypes = subtypesOf(vhdl);
  for (const [, name, body] of vhdl.matchAll(/^\s*entity\s+(\w+)\s+is\b([\s\S]*?)^\s*end\b[^;]*;/gim)) {
    const ports = portsOf(stripComments(body as string), subtypes);
    modules.set((name as string).toLowerCase(), {
      name: name as string,
      ports,
      signals: new Map(ports.map((port) => [port.name.toLowerCase(), port])),
      drivers: new Map(),
      instances: [],
    });
  }
  for (const [, name, body] of vhdl.matchAll(/^\s*architecture\s+\w+\s+of\s+(\w+)\s+is\b([\s\S]*?)^\s*end\s+(?:architecture\b[^;]*|rtl\s*);/gim)) {
    const module = modules.get((name as string).toLowerCase());
    if (module !== undefined) readArchitecture(module, body as string, subtypes);
  }
  return modules;
}
