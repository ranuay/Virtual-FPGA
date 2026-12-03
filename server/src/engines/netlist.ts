// SPDX-License-Identifier: GPL-2.0-only
// Copyright (C) 2026 Rune Langøy
/**
 * The RTL schematic's data, read out of the netlist GHDL's synthesiser writes
 * (`ghdl synth --out=vhdl`, PRD.md § 3.4: RTL ANALYSIS → Open Elaborated Design →
 * Schematic).
 *
 * Why the VHDL netlist and not `--out=dot`: the DOT output is bit-blasted — one
 * gate per bit — so an 8-bit ALU arrives as ~150 nodes, which is the *synthesised*
 * view and unreadable as an RTL block diagram. The VHDL netlist keeps one
 * statement per source assignment, at word level, which is the shape a student
 * can check against their own code. Each statement also carries the `-- file:line`
 * comment GHDL writes above it, so a block can point back at its source line.
 *
 * The netlist is not VHDL a human wrote: GHDL renames ports to `wrap_<port>`,
 * invents `n<number>` signals, and lowers `+`/`and`/`case` onto them. This reader
 * collapses the renames so the ports stay recognisable, and labels each remaining
 * assignment by the operator it came from.
 */

/** One block of the schematic: a design signal and what drives it. */
export interface SchematicNode {
  /** The signal as the netlist names it, after alias collapsing. */
  readonly id: string;
  /** What the block shows: the port's name, or `n<number>` for an invented signal. */
  readonly name: string;
  readonly kind: 'port' | 'logic' | 'reg' | 'component';
  /** The operator the block stands for: `IN`, `OUT`, `ADD`, `MUX`, `REG`, … */
  readonly op: string;
  /** Bits. */
  readonly width: number;
  /** A hierarchical component can reveal the schematic of its implementation. */
  readonly children?: readonly SchematicWire[];
  /** Direction, for the ports only. */
  readonly direction?: 'in' | 'out' | 'inout';
  /** The source line GHDL attributes the assignment to, when it says. */
  readonly file?: string;
  readonly line?: number;
}

/** One wire: `to` reads `from`. */
export interface SchematicEdge {
  readonly from: string;
  readonly to: string;
}

/** The whole drawing. */
export interface SchematicWire {
  readonly top: string;
  readonly nodes: readonly SchematicNode[];
  readonly edges: readonly SchematicEdge[];
}

/** A signal's kind, from its declaration. */
interface Decl {
  readonly width: number;
  readonly direction?: 'in' | 'out' | 'inout';
}

/** `std_logic_vector (7 downto 0)` → 8, `std_logic_vector (0 to 3)` → 4, `std_logic` → 1. */
function widthOf(type: string): number {
  const range = /\(\s*(\d+)\s+(?:downto|to)\s+(\d+)\s*\)/.exec(type);
  if (range === null) return 1;
  const left = Number(range[1]);
  const right = Number(range[2]);
  return Math.abs(left - right) + 1;
}

/**
 * What a right-hand side computes, in the words the block shows. Ordered: the
 * lowering rewrites most operators onto `unsigned(...)`, so the operator itself is
 * matched before the call that wraps it.
 */
const OPERATORS: readonly (readonly [RegExp, string])[] = [
  [/\bwhen\b[\s\S]*\belse\b/, 'MUX'],
  [/^\s*with\b[\s\S]*\bselect\b/, 'MUX'],
  [/\bwhen\s+(?:"|others)/, 'MUX'],
  [/\+/, 'ADD'],
  [/-/, 'SUB'],
  [/&/, 'CONCAT'],
  [/\bnot\b/, 'NOT'],
  [/\band\b/, 'AND'],
  [/\bor\b/, 'OR'],
  [/\bxor\b/, 'XOR'],
  [/=/, 'EQ'],
];

function operatorOf(rhs: string): string {
  for (const [pattern, op] of OPERATORS) {
    if (pattern.test(rhs)) return op;
  }
  return 'LOGIC';
}

/** Every identifier the expression reads, in order of first appearance. */
function identifiersIn(expression: string): readonly string[] {
  const found: string[] = [];
  const pattern = /[A-Za-z_]\w*/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(expression)) !== null) {
    const word = match[0];
    if (!found.includes(word)) found.push(word);
  }
  return found;
}

/** A concurrent statement: its target, its right-hand side, and where it came from. */
interface Statement {
  readonly target: string;
  readonly rhs: string;
  readonly file?: string;
  readonly line?: number;
  readonly clocked: boolean;
}

/** Comments that only wrap another statement are dropped; the ones carrying a line stay. */
const SOURCE_COMMENT = /^\s*--\s*(\S+\.vhd[l]?):(\d+)(?::\d+)?\s*$/i;

/** Drops a trailing `--` comment, leaving a `--` inside a quoted literal alone. */
function stripComment(line: string): string {
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const character = line[index];
    if (character === '"') quoted = !quoted;
    else if (!quoted && character === '-' && line[index + 1] === '-') return line.slice(0, index);
  }
  return line;
}

/** How many parentheses a line opens, net: a statement may span several lines. */
function bracketDelta(text: string): number {
  let delta = 0;
  for (const character of text) {
    if (character === '(') delta += 1;
    if (character === ')') delta -= 1;
  }
  return delta;
}

/** A statement while it is still being assembled, line by line. */
interface Walk {
  source: { file: string; line: number } | undefined;
  clocked: boolean;
  buffer: string;
  depth: number;
}

/**
 * Reads a line that carries no assignment of its own - blank, or one of the words
 * that only open and close a region (`process`, `if rising_edge`, `begin`, `end if`)
 * - and says whether it was one, so the caller can skip it.
 */
function skipLine(trimmed: string, walk: Walk): boolean {
  if (trimmed === '') return true;
  if (trimmed.startsWith('process')) {
    walk.clocked = false;
    return true;
  }
  if (/^if\s+rising_edge\s*\(/i.test(trimmed)) {
    walk.clocked = true;
    return true;
  }
  return /^(begin|end\s+if|else|elsif|end\s+process)\b/i.test(trimmed);
}

/** The statement a finished buffer holds, when it assigns at all. */
function statementFrom(walk: Walk): Statement | undefined {
  const text = walk.buffer.slice(0, -1).trim();
  walk.buffer = '';
  walk.depth = 0;
  const arrow = text.indexOf('<=');
  if (arrow === -1) return undefined;
  const target = text.slice(0, arrow).trim();
  if (!/^[A-Za-z_]\w*$/.test(target)) return undefined;
  const statement: Statement = { target, rhs: text.slice(arrow + 2).trim(), ...walk.source, clocked: walk.clocked };
  if (!walk.clocked) walk.source = undefined;
  return statement;
}

/**
 * Splits the architecture body into statements. A statement ends at a `;` that is
 * not inside parentheses, so the `with … select` and `when … else` forms that GHDL
 * spreads over several lines arrive whole.
 */
function statements(body: string): readonly Statement[] {
  const result: Statement[] = [];
  const walk: Walk = { source: undefined, clocked: false, buffer: '', depth: 0 };
  for (const raw of body.split('\n')) {
    const line = raw.replace(/\r$/, '');
    // The provenance comment is read before the line is stripped: it *is* a comment.
    const comment = SOURCE_COMMENT.exec(line);
    if (comment !== null) {
      walk.source = { file: comment[1] as string, line: Number(comment[2]) };
      continue;
    }
    const trimmed = stripComment(line).trim();
    if (skipLine(trimmed, walk)) continue;
    walk.buffer += (walk.buffer === '' ? '' : ' ') + trimmed;
    walk.depth += bracketDelta(trimmed);
    if (walk.depth > 0 || !walk.buffer.endsWith(';')) continue;
    const statement = statementFrom(walk);
    if (statement !== undefined) result.push(statement);
  }
  return result;
}

/** The identifiers a declaration introduces, from `a, b : std_logic`. */
function declaredNames(list: string | undefined): readonly string[] {
  return (list ?? '')
    .split(',')
    .map((name) => name.trim())
    .filter((name) => /^[A-Za-z_]\w*$/.test(name));
}

/** Records the names one declaration line introduces, all at the same type. */
function declare(declarations: Map<string, Decl>, names: readonly string[], decl: Decl): void {
  for (const name of names) declarations.set(name, decl);
}

/** A `subtype` line names a type, not a signal: there is nothing to draw for it. */
function isBareSubtype(subtypeBody: string | undefined, signalNames: string | undefined): boolean {
  return subtypeBody !== undefined && signalNames === undefined;
}

/** The declarations the netlist makes: subtypes, signals, and the entity's ports. */
function declarationsOf(vhdl: string): Map<string, Decl> {
  const declarations = new Map<string, Decl>();
  const pattern = /^\s*(?:subtype\s+(\w+)\s+is\s+(.+?);|signal\s+([\w, ]+?)\s*:\s*(.+?);|(\w+(?:\s*,\s*\w+)*)\s*:\s*(in|out|inout)\s+(.+?)(?:;|$))/gim;
  let declared: RegExpExecArray | null;
  while ((declared = pattern.exec(vhdl)) !== null) {
    const [, , subtypeBody, signalNames, signalType, portNames, direction, portType] = declared;
    if (isBareSubtype(subtypeBody, signalNames)) continue;
    const type = (signalType ?? portType ?? '').trim();
    if (type === '') continue;
    const decl: Decl = { width: widthOf(type), ...(direction === undefined ? {} : { direction: direction as Decl['direction'] }) };
    declare(declarations, declaredNames(signalNames ?? portNames), decl);
  }
  return declarations;
}

// GHDL's renames: every port gets a working copy named `wrap_<port>`, and the port is
// handed to it (`wrap_a <= typ_wrap_a(a)`) and back (`y <= std_logic_vector(wrap_y)`).
// Those are not logic, they are the same signal; collapsing them leaves the port's own
// name on every block that touches it.
function aliasesOf(declarations: Map<string, Decl>): Map<string, string> {
  const alias = new Map<string, string>();
  for (const name of declarations.keys()) {
    if (!name.startsWith('wrap_')) continue;
    const port = name.slice('wrap_'.length);
    if (declarations.get(port)?.direction !== undefined) alias.set(name, port);
  }
  return alias;
}

/** The word a port's block shows for its direction. */
function directionOp(direction: Decl['direction']): string {
  if (direction === 'out') return 'OUT';
  if (direction === 'in') return 'IN';
  return 'INOUT';
}

/** The block each declared signal starts as: a port, or plain logic. */
function nodesOf(declarations: Map<string, Decl>): Map<string, SchematicNode> {
  const nodes = new Map<string, SchematicNode>();
  for (const [name, declaration] of declarations) {
    const port = declaration.direction !== undefined;
    nodes.set(name, {
      id: name,
      name,
      kind: port ? 'port' : 'logic',
      op: port ? directionOp(declaration.direction) : 'LOGIC',
      width: declaration.width,
      ...(declaration.direction === undefined ? {} : { direction: declaration.direction }),
    });
  }
  return nodes;
}

/** The block a driven signal becomes: its operator, kind, and source line. */
function drivenNode(current: SchematicNode, statement: Statement): SchematicNode {
  const op = statement.clocked ? 'REG' : operatorOf(statement.rhs);
  return {
    ...current,
    ...(current.direction === 'out' ? { op: 'OUT' } : { op }),
    ...(current.kind === 'port' ? {} : { kind: statement.clocked ? 'reg' : 'logic' }),
    ...(statement.file === undefined ? {} : { file: statement.file }),
    ...(statement.line === undefined ? {} : { line: statement.line }),
  };
}

/** Adds one wire, unless it is a self-loop or already drawn. */
function addEdge(edges: SchematicEdge[], from: string, to: string): void {
  if (from === to) return;
  if (edges.some((edge) => edge.from === from && edge.to === to)) return;
  edges.push({ from, to });
}

/** The drawing being built: its blocks, GHDL's aliases, and its wires. */
interface Drawing {
  readonly nodes: Map<string, SchematicNode>;
  readonly alias: Map<string, string>;
  readonly edges: SchematicEdge[];
}

/** Turns one assignment into a block and its incoming wires, in place. */
function applyStatement(statement: Statement, drawing: Drawing): void {
  const resolve = (name: string): string => drawing.alias.get(name) ?? name;
  const target = resolve(statement.target);
  const reads = identifiersIn(statement.rhs)
    .map(resolve)
    .filter((name) => drawing.nodes.has(name) && name !== target);
  if (reads.length === 0) return;
  const current = drawing.nodes.get(target);
  if (current === undefined) return;
  // A port's block already exists; an assignment into it is the output's driver.
  if (current.kind === 'port' && current.direction !== 'out') return;
  drawing.nodes.set(target, drivenNode(current, statement));
  for (const from of reads) addEdge(drawing.edges, from, target);
}

/**
 * Reads a synthesised netlist into the schematic's nodes and edges. Pure: the
 * caller supplies the netlist text, so the rules above are pinned by a unit test
 * rather than by whatever GHDL happened to print.
 */
export function parseNetlist(vhdl: string, top: string): SchematicWire {
  const declarations = declarationsOf(vhdl);
  const drawing: Drawing = { nodes: nodesOf(declarations), alias: aliasesOf(declarations), edges: [] };
  const architecture = vhdl.slice(vhdl.search(/^\s*architecture\b/im));
  for (const statement of statements(architecture)) applyStatement(statement, drawing);
  const drawn = new Set<string>();
  for (const edge of drawing.edges) {
    drawn.add(edge.from);
    drawn.add(edge.to);
  }
  return {
    top,
    nodes: [...drawing.nodes.values()].filter((node) => node.kind === 'port' || drawn.has(node.id)),
    edges: drawing.edges,
  };
}
