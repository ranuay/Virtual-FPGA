// SPDX-License-Identifier: GPL-2.0-only
/**
 * The marks a student sees while typing, before any run: a structural check of the
 * VHDL in the editor, so an unclosed `process`, a stray `)` or an unterminated string
 * is red on its line instead of waiting for GHDL to say so
 * (docs/editor_diagnostics_implementation_plan.md § 1, D8), plus the names and the
 * vector indices of `nameCheck.ts` (D9), which a run would only name one at a time.
 *
 * The compiler's messages still come from a run, and they win: a file that still
 * carries a run's verdict shows that verdict, not this guess. The structural rules are
 * few and certain - a false red line teaches the wrong lesson - so this reads structure
 * only: strings, parentheses, the regions an `end` closes, and a line that stops
 * mid-way. It never renames.
 *
 * Pure: the files go in, the same shape the editor already draws comes out.
 */

import { groupByLine, type DiagnosticsByFile, type LineDiagnostic } from './diagnosticStore';
import { nameContext, nameMarks, type NameContext } from './nameCheck';
import { tokenizeVhdlLine } from './vhdlHighlight';

/** The parts of a file this reads: the editor's own file. */
export interface LiveFile {
  readonly id: string;
  readonly name: string;
  readonly content: string;
}

/** A token of a line with the comments gone; every word lower case. */
interface Code {
  readonly text: string;
  readonly type: 'word' | 'punct' | 'string' | 'number';
}

/** The regions an `end` closes, and the word `end` uses for each. */
const REGION_WORDS: Readonly<Record<string, true>> = {
  entity: true, architecture: true, process: true, component: true, package: true,
  function: true, procedure: true, record: true, generate: true, block: true,
  case: true, if: true, loop: true,
};

/** A region that is a design unit: its keyword opens one only at the start of its line. */
const UNIT_WORDS: Readonly<Record<string, true>> = {
  entity: true, architecture: true, component: true, package: true,
};

/** What the next line can start with when a `<=` that ended the previous one is a mistake. */
const STARTS_A_STATEMENT: Readonly<Record<string, true>> = {
  end: true, begin: true, when: true, else: true, elsif: true, process: true,
  architecture: true, entity: true, component: true, if: true, case: true, loop: true,
};

/**
 * The keywords that can never continue an expression: a line that stops before one of
 * them without its `;` was cut short (`cout <= a and b` then `end rtl;`).
 */
const CANNOT_CONTINUE: Readonly<Record<string, true>> = {
  end: true, begin: true, elsif: true, process: true, architecture: true, entity: true,
  component: true, package: true, library: true, use: true, port: true, signal: true,
  constant: true, variable: true, function: true, procedure: true, if: true, case: true,
  for: true, while: true, loop: true, generate: true, block: true, record: true,
  wait: true, assert: true, report: true, return: true, null: true,
};

/** The tokens a line may legally stop on, so a line ending in one of them is not cut short. */
const ENDS_A_LINE: Readonly<Record<string, true>> = {
  ';': true, ',': true, '(': true, ':': true, '=>': true, '.': true, '|': true, '&': true,
  '=': true, '/=': true, '<': true, '>': true, '<=': true, '>=': true, '+': true,
  '-': true, '*': true, '/': true, then: true, else: true, when: true, is: true,
  begin: true, loop: true, generate: true, record: true, and: true, or: true, xor: true,
  nand: true, nor: true, not: true, mod: true, rem: true, abs: true, sll: true,
  srl: true, sla: true, sra: true, rol: true, ror: true,
};

/** Words a line starts with when its `<=` compares rather than assigns, so the line is no assignment. */
const COMPARES: Readonly<Record<string, true>> = {
  if: true, elsif: true, while: true, assert: true, when: true, for: true,
  return: true, report: true, exit: true, until: true,
};

/** A region still open: what opened it, its label when it has one, and where it began. */
interface Region {
  readonly kind: string;
  readonly name?: string;
  readonly line: number;
}

/** What one pass over a file has learned so far. */
interface Scan {
  /** Open regions, outermost first. */
  readonly regions: Region[];
  /** The line of each `(` still open. */
  readonly open: number[];
  readonly found: LineDiagnostic[];
  /** A `function`/`procedure` header, which is a region only when an `is` follows it. */
  header: Region | undefined;
}

/** The code of one line, comments and whitespace dropped, punctuation one character each. */
function codeOf(text: string): Code[] {
  const code: Code[] = [];
  for (const token of tokenizeVhdlLine(text)) {
    if (token.type === 'comment' || token.type === 'whitespace') continue;
    if (token.type === 'punctuation') for (const char of token.text) code.push({ text: char, type: 'punct' });
    else if (token.type === 'string') code.push({ text: token.text, type: 'string' });
    else if (token.type === 'number') code.push({ text: token.text, type: 'number' });
    else code.push({ text: token.text.toLowerCase(), type: 'word' });
  }
  return code;
}

/**
 * The line with its comment dropped and every string literal blanked, plus whether a
 * quote was left open. Blanking matters: the tokenizer glues a quote to the punctuation
 * before it (`x<="if";` is one punctuation run and then a word), and a keyword inside a
 * string must never open a region.
 */
function stripped(line: string): { readonly text: string; readonly open: boolean } {
  let text = '';
  for (let at = 0; at < line.length; at += 1) {
    if (line[at] === '-' && line[at + 1] === '-') break;
    if (line[at] !== '"') {
      text += line[at];
      continue;
    }
    // Inside a string `""` is an escaped quote, so the pair is skipped, not closed on.
    let closed = false;
    for (at += 1; at < line.length; at += 1) {
      if (line[at] !== '"') continue;
      if (line[at + 1] === '"') at += 1;
      else {
        closed = true;
        break;
      }
    }
    if (!closed) return { text, open: true };
    text += "''";
  }
  return { text, open: false };
}

/** One error on one line, in the shape the store and the editor already read. */
function errorOn(line: number, message: string): LineDiagnostic {
  return { line, severity: 'error', messages: [{ severity: 'error', message, details: [] }] };
}

/** The word that labels a region: after its keyword, or before `process` when it has a label. */
function nameOf(code: readonly Code[], at: number): string | undefined {
  if (code[at]?.text === 'process') {
    const colon = code[at - 1];
    const label = code[at - 2];
    return colon?.text === ':' && label?.type === 'word' ? label.text : undefined;
  }
  const next = code[at + 1];
  return next?.type === 'word' && next.text !== 'is' ? next.text : undefined;
}

/** Where the region an `end` names is, or why there is none. */
function closingIndex(regions: readonly Region[], kind: string | undefined, name: string | undefined): number {
  if (kind !== undefined) return regions.map((region) => region.kind).lastIndexOf(kind);
  if (name !== undefined) return regions.map((region) => region.name).lastIndexOf(name);
  return regions.length - 1;
}

/** What to say when `end <kind>` finds no such region open. */
function closeRefusal(inner: Region | undefined, kind: string | undefined, name: string | undefined): string {
  if (kind === undefined) return `'end ${name};' closes nothing: nothing open here is called '${name}'`;
  if (inner === undefined) return `'end ${kind};' closes nothing: no '${kind}' is open`;
  return `'end ${kind};' does not close the '${inner.kind}' opened on line ${inner.line}`;
}

/** Close the region an `end` names, and the ones it left open inside. */
function closeRegion(scan: Scan, kind: string | undefined, name: string | undefined, line: number): void {
  const at = closingIndex(scan.regions, kind, name);
  const inner = scan.regions[scan.regions.length - 1];
  if (at === -1) {
    scan.found.push(errorOn(line, closeRefusal(inner, kind, name)));
    return;
  }
  // A region closed while something inside it was still open: that inner one is the mistake.
  if (inner !== undefined && at < scan.regions.length - 1) {
    scan.found.push(errorOn(inner.line, `this '${inner.kind}' is never closed: no 'end ${inner.kind};' below it`));
  }
  scan.regions.length = at;
}

/** Read the word after `end`, close what it names, and answer the index to continue from. */
function scanEnd(scan: Scan, code: readonly Code[], at: number, line: number): number {
  const next = code[at + 1];
  const named = next?.type === 'word';
  const kind = named && REGION_WORDS[next.text] === true ? next.text : undefined;
  closeRegion(scan, kind, named ? next.text : undefined, line);
  scan.header = undefined;
  return named ? at + 1 : at;
}

/** Open the region a keyword starts, if the keyword starts one at all. */
function scanOpener(scan: Scan, code: readonly Code[], at: number, line: number, first: string | undefined): void {
  const word = code[at]?.text ?? '';
  if (REGION_WORDS[word] !== true) return;
  // `u : entity work.x port map (...)` is an instance, not a design unit.
  if (UNIT_WORDS[word] === true && first !== word) return;
  const top = scan.regions[scan.regions.length - 1];
  if (word === 'generate' && top?.kind === 'if') {
    // `gen : if cond generate` is ended by `end generate;`, not by `end if;`.
    scan.regions.pop();
    scan.regions.push({ kind: 'generate', name: nameOf(code, at), line });
  } else if (word === 'function' || word === 'procedure') {
    scan.header = { kind: word, name: nameOf(code, at), line };
  } else {
    scan.regions.push({ kind: word, name: nameOf(code, at), line });
  }
}

/** One token's effect on the scan; answers the index to continue from. */
function scanToken(scan: Scan, code: readonly Code[], at: number, line: number, first: string | undefined): number {
  const token = code[at] as Code;
  if (token.type === 'punct') {
    if (token.text === '(') scan.open.push(line);
    else if (token.text === ')' && scan.open.pop() === undefined) scan.found.push(errorOn(line, `this ')' closes nothing: no '(' is open here`));
    else if (token.text === ';') scan.header = undefined;
    return at;
  }
  if (token.type !== 'word') return at;
  if (token.text === 'end') return scanEnd(scan, code, at, line);
  if (token.text === 'is' && scan.header !== undefined) {
    scan.regions.push(scan.header);
    scan.header = undefined;
    return at;
  }
  scanOpener(scan, code, at, line, first);
  return at;
}

/** The index of the `<=` or `:=` that assigns on this line, or -1 when the line assigns nothing. */
function assignmentAt(code: readonly Code[]): number {
  const head = code[0];
  if (head?.type === 'word' && COMPARES[head.text] === true) return -1;
  let depth = 0;
  for (let at = 0; at < code.length; at += 1) {
    const text = code[at]?.text;
    if (text === '(') depth += 1;
    else if (text === ')') depth -= 1;
    // The tokenizer splits each punctuation run, so `<=` and `:=` arrive as two tokens.
    else if (depth === 0 && (text === '<' || text === ':') && code[at + 1]?.text === '=') return at;
  }
  return -1;
}

/** A statement the file stops in the middle of: `cout <= a and b` with no `;` before the next keyword. */
function checkAssignmentEnding(scan: Scan, code: readonly Code[], line: number, following: string | undefined): void {
  const last = code[code.length - 1];
  if (last === undefined || ENDS_A_LINE[last.text] === true) return;
  if (assignmentAt(code) < 0) return;
  if (following !== undefined && CANNOT_CONTINUE[following] !== true) return;
  const then = following === undefined ? 'the file ends here' : `'${following}' cannot continue it`;
  scan.found.push(errorOn(line, `this assignment has no ';': ${then}`));
}

/** A line that stops before its statement does: `x <=` with nothing after it, `end if` without `;`, `x <= a` then `end`. */
function checkTail(scan: Scan, code: readonly Code[], line: number, following: string | undefined): void {
  const last = code[code.length - 1];
  if (last?.text === '=' && code[code.length - 2]?.text === '<') {
    if (following === undefined || STARTS_A_STATEMENT[following] === true) {
      scan.found.push(errorOn(line, "this '<=' has nothing after it: the assignment has no right-hand side"));
    }
  }
  if (code[0]?.text === 'end' && last?.text !== ';') scan.found.push(errorOn(line, `this 'end' needs its ';'`));
  checkAssignmentEnding(scan, code, line, following);
}

/** The first word of the next line that has any code, for `checkTail`. */
function followingWord(lines: readonly string[], from: number): string | undefined {
  for (const text of lines.slice(from)) {
    const code = codeOf(stripped(text).text);
    if (code.length > 0) return code[0]?.text;
  }
  return undefined;
}

/** Everything one line contributes: its literals, its parentheses, its regions, its ending. */
function scanLine(scan: Scan, text: string, line: number, following: string | undefined): void {
  const { text: code, open } = stripped(text);
  const tokens = codeOf(code);
  if (open) scan.found.push(errorOn(line, 'this string literal is never closed: add the closing `"`'));
  const first = tokens.find((token) => token.type === 'word')?.text;
  for (let at = 0; at < tokens.length; at += 1) at = scanToken(scan, tokens, at, line, first);
  checkTail(scan, tokens, line, following);
}

/** What the file leaves open at its end: the innermost region, and the first `(`. */
function reportOpen(scan: Scan): void {
  const deepest = scan.regions[scan.regions.length - 1];
  if (deepest !== undefined) scan.found.push(errorOn(deepest.line, `this '${deepest.kind}' is never closed: no 'end ${deepest.kind};' below it`));
  const unclosed = scan.open[0];
  if (unclosed !== undefined) scan.found.push(errorOn(unclosed, `this '(' is never closed`));
}

/** Where the file's quotes, parentheses and regions stop balancing, in line order. */
export function structureMarks(file: LiveFile): LineDiagnostic[] {
  const scan: Scan = { regions: [], open: [], found: [], header: undefined };
  const lines = file.content.split('\n');
  lines.forEach((text, index) => scanLine(scan, text, index + 1, followingWord(lines, index + 1)));
  reportOpen(scan);
  return scan.found.sort((left, right) => left.line - right.line);
}

/**
 * The marks a file earns from its own text: what its structure says (`structureMarks`),
 * plus the names it uses and never declares, judged against the rest of the project.
 * A file that is not VHDL gets none.
 */
export function liveMarks(
  file: LiveFile,
  context: NameContext = nameContext([file]),
): readonly LineDiagnostic[] {
  if (!/\.(vhdl?|vhd)$/i.test(file.name)) return [];
  return groupByLine([...structureMarks(file), ...nameMarks(file, context)]);
}

/**
 * The editor's marks: what a run said about each file, and for a file the run said
 * nothing about (or that has been edited since), what its text says now.
 */
export function withLiveMarks(byFile: DiagnosticsByFile, files: readonly LiveFile[]): DiagnosticsByFile {
  const marks: Record<string, readonly LineDiagnostic[]> = { ...byFile };
  // What every file declares is read once, not once per file: this runs on each keystroke.
  const context = nameContext(files);
  for (const file of files) {
    if (marks[file.id] !== undefined) continue;
    const live = liveMarks(file, context);
    if (live.length > 0) marks[file.id] = live;
  }
  return marks;
}