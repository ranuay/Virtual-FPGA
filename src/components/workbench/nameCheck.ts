// SPDX-License-Identifier: GPL-2.0-only
/**
 * The names a VHDL file uses and never declares, and a literal index outside the
 * range its vector was declared with, marked while the student types and before
 * any run (docs/editor_diagnostics_implementation_plan.md § 1, D9).
 *
 * GHDL stops at the first error in a design unit, so a run names one mistake at a
 * time: in `s <= a(3) xo b;` the undeclared `t` two lines down stays hidden until
 * `xo` is fixed. This pass names them all at once, from the text alone.
 *
 * It reads names, not types: a word that is neither reserved, nor declared in the
 * project, nor brought in by the packages it knows is marked as undeclared, and a
 * literal index outside a vector's declared bounds is a warning (GHDL's own is
 * `static expression violates bounds`). Every rule skips what it cannot be sure
 * of, and a file that uses a package this pass cannot see - a `work` package that
 * is not in the project, or an IEEE package whose names are not listed below -
 * gives no marks at all. A red line on correct code teaches the wrong lesson, so
 * silence is the safe answer. Pure.
 */

import { groupByLine, type LineDiagnostic } from './diagnosticStore';
import { adviceText } from './diagnosticText';
import { declaredNames } from './declaredNames';
import { nearestInGroups } from './nearestWord';
import { LIBRARY_NAMES, RESERVED_WORDS, SUGGESTED_KEYWORDS } from './vhdlWords';
import { tokenizeVhdlLine, type Token } from './vhdlHighlight';

/** The parts of a file this reads: the shape the editor's own file has. */
export interface CheckedFile {
  readonly id: string;
  readonly name: string;
  readonly content: string;
}

/** The packages whose names STANDARD_NAMES lists in full; a `use` of any other gives up on the file. */
const KNOWN_PACKAGES: ReadonlySet<string> = new Set([
  'std_logic_1164', 'numeric_std', 'numeric_bit', 'numeric_std_unsigned',
  'std_logic_arith', 'std_logic_unsigned', 'std_logic_signed', 'std_logic_textio',
  'standard', 'textio', 'env',
]);

/**
 * The names those packages bring in, lower case: IEEE 1076's predefined types,
 * `std.textio`/`std.env`, IEEE 1164, and the numeric_std / std_logic_arith
 * families the course uses. A name missing here would be marked in correct code,
 * so the list errs towards including a name that rarely appears.
 */
const STANDARD_NAMES: readonly string[] = [
  // std.standard - `severity_level` and its literals are what `report … severity note` names
  'boolean', 'bit', 'bit_vector', 'character', 'string', 'integer', 'natural', 'positive',
  'real', 'time', 'delay_length', 'severity_level', 'note', 'warning', 'error', 'failure',
  'now', 'true', 'false',
  'file_open_kind', 'file_open_status', 'fs', 'ps', 'ns', 'us', 'ms', 'sec', 'min', 'hr',
  'to_string', 'to_hstring', 'to_ostring', 'to_bstring', 'minimum', 'maximum',
  // std.textio and ieee.std_logic_textio
  'line', 'text', 'file_open', 'file_close', 'read', 'readline', 'write', 'writeline',
  'endfile', 'hread', 'hwrite', 'oread', 'owrite', 'bread', 'bwrite',
  // std.env
  'stop', 'finish', 'resolution_limit',
  // ieee.std_logic_1164
  'std_logic', 'std_ulogic', 'std_logic_vector', 'std_ulogic_vector',
  'to_stdulogic', 'to_stdlogicvector', 'to_stdulogicvector', 'to_bit', 'to_bitvector',
  'to_x01', 'to_x01z', 'to_ux01', 'rising_edge', 'falling_edge', 'is_x',
  'x01', 'x01z', 'ux01', 'ux01z', 'std_logic_1164',
  // ieee.numeric_std and ieee.numeric_bit
  'unsigned', 'signed', 'shift_left', 'shift_right', 'rotate_left', 'rotate_right',
  'resize', 'to_integer', 'to_unsigned', 'to_signed', 'to_01', 'std_match',
  'find_leftmost', 'find_rightmost',
  // ieee.std_logic_arith, std_logic_unsigned and std_logic_signed
  'conv_integer', 'conv_unsigned', 'conv_signed', 'conv_std_logic_vector', 'shl', 'shr',
  'ext', 'extu',
  // the libraries and package names themselves
  'ieee', 'std', 'work', 'numeric_bit', 'numeric_std_unsigned',
  'std_logic_arith', 'std_logic_unsigned', 'std_logic_signed', 'std_logic_misc',
];

/** One line's code, comments and whitespace gone: a word as written, or a symbol. */
interface Sig {
  /** Lower case for a word, so VHDL's own case-insensitivity is free. */
  readonly text: string;
  /** The word as the student wrote it, for the message. */
  readonly word?: string;
  readonly kind: 'word' | 'punct' | 'literal';
}

/** Operators the tokenizer hands over whole; every other punctuation run is one symbol each. */
const OPERATORS: ReadonlySet<string> = new Set(['<=', '>=', ':=', '=>', '/=', '**', '<<', '>>']);

/** One token's pieces: a word, one literal, or one symbol per punctuation character. */
function sigOfToken(token: Token): Sig[] {
  if (token.type === 'string' || token.type === 'number') return [{ text: token.text, kind: 'literal' }];
  if (token.type === 'punctuation') {
    return OPERATORS.has(token.text)
      ? [{ text: token.text, kind: 'punct' }]
      : [...token.text].map((char) => ({ text: char, kind: 'punct' }));
  }
  return [{ text: token.text.toLowerCase(), word: token.text, kind: 'word' }];
}

function signature(line: string): Sig[] {
  return tokenizeVhdlLine(line)
    .filter((token) => token.type !== 'comment' && token.type !== 'whitespace')
    .flatMap(sigOfToken);
}

function linesOf(content: string): string[] {
  return content.split('\n');
}

/** Every following word would be a declaration of the word itself, not a use of it. */
const DECLARING: ReadonlySet<string> = new Set([
  // what declares a name
  'signal', 'constant', 'variable', 'entity', 'architecture', 'component', 'type',
  'subtype', 'function', 'procedure', 'package', 'alias', 'file', 'attribute', 'group',
  'record', 'units', 'generic', 'port', 'label', 'body', 'shared', 'pure', 'impure',
  // what introduces a type mark rather than a value
  'in', 'out', 'inout', 'buffer', 'linkage', 'return',
  // what names a design unit it refers to rather than uses
  'of', 'for', 'end', 'library', 'use',
]);

/** A vector whose declared bounds this pass can compare an index with. */
const VECTOR_TYPES: ReadonlySet<string> = new Set([
  'std_logic_vector', 'std_ulogic_vector', 'bit_vector', 'unsigned', 'signed',
]);

/** The mode keywords between a port's `:` and its type. */
const MODES: ReadonlySet<string> = new Set(['in', 'out', 'inout', 'buffer', 'linkage']);

/** A literal written as bits: `x"41"` is a word `x` and a string, and the `x` names nothing. */
const BIT_STRING_PREFIXES: ReadonlySet<string> = new Set([
  'b', 'o', 'x', 'd', 'ub', 'uo', 'ux', 'sb', 'so', 'sx',
]);

/** A declared vector's bounds, as written: `1 downto 0` or `0 to 7`. */
interface Bounds {
  readonly first: number;
  readonly last: number;
  readonly downto: boolean;
}

function boundsText(bounds: Bounds): string {
  return `${bounds.first} ${bounds.downto ? 'downto' : 'to'} ${bounds.last}`;
}

function within(bounds: Bounds, index: number): boolean {
  return bounds.downto
    ? index <= bounds.first && index >= bounds.last
    : index >= bounds.first && index <= bounds.last;
}

/** What a project's files declare, found once and read by every file's check. */
export interface NameContext {
  /** Every name declared anywhere in the project, lower case, and every standard name. */
  readonly known: ReadonlySet<string>;
  /** The vector bounds a name was declared with; `null` when two files disagree. */
  readonly bounds: ReadonlyMap<string, Bounds | null>;
  /** Every package the project declares: the `work.<package>` a `use` may name. */
  readonly packages: ReadonlySet<string>;
}

const VHDL = /\.(vhdl?|vhd)$/i;

function isVhdl(file: CheckedFile): boolean {
  return VHDL.test(file.name);
}

/** The package name `package <name>` or `package body <name>` declares at `at`. */
function packageNameAt(sig: readonly Sig[], at: number): string | undefined {
  const keyword = sig[at];
  const next = sig[at + 1];
  if (keyword.kind !== 'word' || keyword.text !== 'package' || next?.kind !== 'word') return undefined;
  const name = next.text === 'body' ? sig[at + 2] : next;
  return name?.kind === 'word' ? name.text : undefined;
}

/** The lower-case name a `package` or `package body` declares on this line, if any. */
function packageNamesOf(content: string): string[] {
  return linesOf(content).flatMap((line) => {
    const sig = signature(line);
    return sig.map((_, at) => packageNameAt(sig, at)).filter((name): name is string => name !== undefined);
  });
}

/** The number a literal writes, digit separators and all; nothing when it is not an integer. */
function literalNumber(text: string): number | undefined {
  const value = Number(text.replace(/_/g, ''));
  return Number.isSafeInteger(value) ? value : undefined;
}

/** `(`, `first`, `downto`/`to`, `last`. */
const BOUNDS_TOKENS = 4;

/** Whether this token is the direction of a range: `downto` or `to`. */
function isDirection(token: Sig | undefined): boolean {
  return token?.text === 'downto' || token?.text === 'to';
}

/** A literal token's number, when the token is one. */
function literalAt(token: Sig | undefined): number | undefined {
  return token?.kind === 'literal' ? literalNumber(token.text) : undefined;
}

/** The bounds in `std_logic_vector (1 downto 0)` starting at `at`, if that is what this is. */
function boundsAt(sig: readonly Sig[], at: number): Bounds | undefined {
  const [open, first, arrow, last] = sig.slice(at, at + BOUNDS_TOKENS);
  if (open?.text !== '(') return undefined;
  if (!isDirection(arrow)) return undefined;
  const from = literalAt(first);
  if (from === undefined) return undefined;
  const to = literalAt(last);
  if (to === undefined) return undefined;
  return { first: from, last: to, downto: arrow.text === 'downto' };
}

/** The names declared on the left of the `:` at `at`, back through `a, b, c : type`. */
function namesBeforeColon(sig: readonly Sig[], at: number): string[] {
  const names: string[] = [];
  for (let j = at - 1; sig[j]?.kind === 'word'; j -= 2) {
    names.push(sig[j].text);
    if (sig[j - 1]?.text !== ',') break;
  }
  return names;
}

/**
 * A vector's bounds from `name : [mode] std_logic_vector (1 downto 0)` at `at`
 * (the `:`), or nothing when the declaration is not one of those.
 */
function boundsAfter(sig: readonly Sig[], at: number): Bounds | undefined {
  let type = at + 1;
  while (sig[type]?.kind === 'word' && MODES.has(sig[type].text)) type += 1;
  if (sig[type]?.kind !== 'word' || !VECTOR_TYPES.has(sig[type].text)) return undefined;
  return boundsAt(sig, type + 1);
}

/** Whether a name already recorded with `seen` may also take `declared`: only when they agree. */
function sameBounds(seen: Bounds | null | undefined, declared: Bounds): boolean {
  if (seen === undefined) return true;
  if (seen === null) return false;
  return seen.first === declared.first && seen.last === declared.last && seen.downto === declared.downto;
}

/** `a, b : std_logic_vector (1 downto 0)` at the `:` records each name's range. */
function recordBounds(sig: readonly Sig[], at: number, bounds: Map<string, Bounds | null>): void {
  const declared = boundsAfter(sig, at);
  if (declared === undefined) return;
  for (const name of namesBeforeColon(sig, at)) {
    bounds.set(name, sameBounds(bounds.get(name), declared) ? declared : null);
  }
}

function boundsInFile(file: CheckedFile, bounds: Map<string, Bounds | null>): void {
  if (!isVhdl(file)) return;
  for (const line of linesOf(file.content)) {
    const sig = signature(line);
    for (let at = 0; at < sig.length; at += 1) {
      if (sig[at].kind === 'punct' && sig[at].text === ':') recordBounds(sig, at, bounds);
    }
  }
}

/**
 * The bounds every vector in the project was declared with. A name declared twice
 * with two different ranges is dropped: the index cannot be judged.
 */
function boundsOf(files: readonly CheckedFile[]): Map<string, Bounds | null> {
  const bounds = new Map<string, Bounds | null>();
  for (const file of files) boundsInFile(file, bounds);
  return bounds;
}

/** What every file of the project declares, and what a `use` may refer to. */
export function nameContext(files: readonly CheckedFile[]): NameContext {
  const known = new Set<string>(STANDARD_NAMES.map((name) => name.toLowerCase()));
  const packages = new Set<string>();
  for (const file of files) {
    if (!isVhdl(file)) continue;
    for (const name of declaredNames(file.content)) known.add(name.toLowerCase());
    for (const name of packageNamesOf(file.content)) packages.add(name.toLowerCase());
  }
  return { known, bounds: boundsOf(files), packages };
}

/** One `use` clause: `use ieee.std_logic_1164.all;` is library `ieee`, package `std_logic_1164`. */
interface Clause {
  readonly library: string;
  readonly packageName: string;
}

/** The words between `at` and the clause's `;`. */
function wordsUntilSemicolon(sig: readonly Sig[], at: number): string[] {
  const words: string[] = [];
  for (let j = at; j < sig.length && sig[j].text !== ';'; j += 1) {
    if (sig[j].kind === 'word') words.push(sig[j].text);
  }
  return words;
}

/** The clause a `use` at `at` writes, if this word is a `use`. */
function clauseAt(sig: readonly Sig[], at: number): Clause | undefined {
  if (sig[at]?.kind !== 'word' || sig[at].text !== 'use') return undefined;
  const [library, packageName] = wordsUntilSemicolon(sig, at + 1);
  return library === undefined || packageName === undefined ? undefined : { library, packageName };
}

function clausesOf(content: string): Clause[] {
  const clauses: Clause[] = [];
  for (const line of linesOf(content)) {
    const sig = signature(line);
    for (let at = 0; at < sig.length; at += 1) {
      const clause = clauseAt(sig, at);
      if (clause !== undefined) clauses.push(clause);
    }
  }
  return clauses;
}

/**
 * Whether this file's names can be judged: every package it uses must be one whose
 * names STANDARD_NAMES lists, or one the project declares itself. A file that uses
 * a package this pass cannot see would have every name from it marked, so it gets
 * no marks from this pass at all.
 */
function checkable(file: CheckedFile, context: NameContext): boolean {
  return clausesOf(file.content).every(({ library, packageName }) => {
    if (library === 'work') return context.packages.has(packageName);
    if (library === 'ieee' || library === 'std') return KNOWN_PACKAGES.has(packageName);
    return false;
  });
}

/** `rec.field`, `clk'event`: the word is a member of something else. */
function isMember(sig: readonly Sig[], at: number): boolean {
  const previous = sig[at - 1]?.text;
  const next = sig[at + 1]?.text;
  return previous === '.' || previous === "'" || next === "'" || (next === '(' && previous === "'");
}

/** `a => a` names a formal; `blink : process` and `a : std_logic` declare. */
function isLabelOrFormal(sig: readonly Sig[], at: number): boolean {
  const next = sig[at + 1]?.text;
  return next === '=>' || next === ':';
}

/** `x"41"` is one literal, not a name and a string. */
function isBitStringPrefix(sig: readonly Sig[], at: number): boolean {
  return sig[at].word !== undefined && sig[at + 1]?.kind === 'literal' && BIT_STRING_PREFIXES.has(sig[at].text);
}

/** `entity work.and_gate(rtl)`: the `.` before the entity is three words back from the architecture's name. */
const BINDING_DOTS_AWAY = 3;

/** Inside `work.and_gate(rtl)`'s parentheses is the architecture's name, a binding rather than a use. */
function isArchitectureBinding(sig: readonly Sig[], at: number): boolean {
  return sig[at - 1]?.text === '(' && sig[at - 2]?.kind === 'word' && sig[at - BINDING_DOTS_AWAY]?.text === '.';
}

/** After `signal`, `type`, `in`, `of`, `end`, `use` … the next word is not a use of a name. */
function isDeclaredHere(sig: readonly Sig[], at: number): boolean {
  const previous = sig[at - 1];
  return previous?.kind === 'word' && DECLARING.has(previous.text);
}

/** `end process CharacterSelector;` names what it closes, two words after `end`. */
function namesClosedRegion(sig: readonly Sig[], at: number): boolean {
  return sig[at - 2]?.text === 'end' && sig[at - 2]?.kind === 'word';
}

const NOT_A_NAME: readonly ((sig: readonly Sig[], at: number) => boolean)[] = [
  isMember, isLabelOrFormal, isBitStringPrefix, isArchitectureBinding, isDeclaredHere, namesClosedRegion,
];

/** Why a word at `at` is not a use of a name: a field, an attribute, a formal, a declaration. */
function notAName(sig: readonly Sig[], at: number): boolean {
  return NOT_A_NAME.some((rule) => rule(sig, at));
}

/** The shortest a word may be and still get a "did you mean". */
const MIN_SUGGESTED_LENGTH = 3;

/** The nearest declared or keyword candidate for a word the project never declared. */
function suggestionFor(word: string, known: NameContext): string | undefined {
  if (word.length < MIN_SUGGESTED_LENGTH) return undefined;
  const declared = [...known.known];
  return nearestInGroups(word, [declared, LIBRARY_NAMES, SUGGESTED_KEYWORDS]);
}

function errorOn(line: number, message: string): LineDiagnostic {
  return { line, severity: 'error', messages: [{ severity: 'error', message, details: [] }] };
}

function warningOn(line: number, message: string): LineDiagnostic {
  return { line, severity: 'warning', messages: [{ severity: 'warning', message, details: [] }] };
}

/** `(`, index, `)`. */
const INDEX_TOKENS = 3;

/** The literal index in `name (3)` at `at`, if that is what this is. */
function indexAt(sig: readonly Sig[], at: number): { readonly value: number; readonly text: string } | undefined {
  const [open, index, close] = sig.slice(at + 1, at + 1 + INDEX_TOKENS);
  if (open?.text !== '(' || index?.kind !== 'literal' || close?.text !== ')') return undefined;
  const value = literalNumber(index.text);
  return value === undefined ? undefined : { value, text: index.text };
}

/** A literal index in `name (3)` whose vector was declared without that index. */
function outOfRange(sig: readonly Sig[], at: number, context: NameContext): LineDiagnostic | undefined {
  const bounds = context.bounds.get(sig[at].text);
  if (bounds === undefined || bounds === null) return undefined;
  const index = indexAt(sig, at);
  if (index === undefined || within(bounds, index.value)) return undefined;
  return warningOn(0, adviceText.indexOutOfRange(sig[at].word ?? sig[at].text, index.text, boundsText(bounds)));
}

/** One line's tokens, its number, and what the project declares. */
interface LineScan {
  readonly sig: readonly Sig[];
  readonly line: number;
  readonly context: NameContext;
}

/** A word this pass judges: not reserved, not a member, not a declaration. */
function markableAt(scan: LineScan, at: number): boolean {
  const token = scan.sig[at];
  return token.kind === 'word' && !RESERVED_WORDS.has(token.text) && !notAName(scan.sig, at);
}

/** A known name's mark: its literal index, when it is out of range. */
function knownMark(scan: LineScan, at: number): LineDiagnostic | undefined {
  const range = outOfRange(scan.sig, at, scan.context);
  return range === undefined ? undefined : { ...range, line: scan.line };
}

/** An undeclared word's mark, with the nearest name the project does declare. */
function undeclaredMark(scan: LineScan, at: number): LineDiagnostic {
  const word = scan.sig[at].word ?? scan.sig[at].text;
  const suggestion = suggestionFor(scan.sig[at].text, scan.context);
  return errorOn(scan.line, suggestion === undefined
    ? adviceText.undeclaredAlone(word)
    : adviceText.undeclared(word, suggestion));
}

/** The marks one line of a checkable file earns. */
function marksOfLine(sig: readonly Sig[], line: number, context: NameContext): LineDiagnostic[] {
  // A VHDL-2008 external name (`<<signal .tb.uut.State : StateType>>`) is a path
  // through the hierarchy, not a name this scope can declare.
  if (sig.some((token) => token.text === '<<' || token.text === '>>')) return [];
  const scan: LineScan = { sig, line, context };
  const marks: LineDiagnostic[] = [];
  for (let at = 0; at < sig.length; at += 1) {
    if (!markableAt(scan, at)) continue;
    const mark = context.known.has(sig[at].text) ? knownMark(scan, at) : undeclaredMark(scan, at);
    if (mark !== undefined) marks.push(mark);
  }
  return marks;
}

/** The names a file uses and nothing declares, and the literal indices its vectors lack. */
export function nameMarks(file: CheckedFile, context: NameContext): readonly LineDiagnostic[] {
  if (!isVhdl(file) || !checkable(file, context)) return [];
  const marks: LineDiagnostic[] = [];
  file.content.split('\n').forEach((text, index) => {
    marks.push(...marksOfLine(signature(text), index + 1, context));
  });
  // One entry per line: a line can carry both a warning and an error, and the editor draws marks per line.
  return groupByLine(marks);
}