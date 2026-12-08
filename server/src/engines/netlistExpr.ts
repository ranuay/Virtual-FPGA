// SPDX-License-Identifier: GPL-2.0-only
/* eslint-disable complexity, max-params, max-lines-per-function, no-magic-numbers -- parser and geometry code */

/** A small parser for the expressions GHDL writes in its synthesised VHDL netlist. */

export type Expr =
  | { readonly t: 'ref'; readonly name: string; readonly hi?: number; readonly lo?: number }
  | { readonly t: 'lit'; readonly bits: string }
  | { readonly t: 'concat'; readonly parts: readonly Expr[] }
  | { readonly t: 'op'; readonly op: string; readonly args: readonly Expr[] }
  | { readonly t: 'when'; readonly then: Expr; readonly cond: Expr; readonly other: Expr };

/** Calls that only change a value's type: the wires are the same. */
const CONVERSION = /^(std_logic_vector|std_ulogic_vector|unsigned|signed|to_stdlogicvector|typ_?wrap_\w+)$/i;

const BINARY: Readonly<Record<string, string>> = {
  and: 'AND', or: 'OR', xor: 'XOR', nand: 'NAND', nor: 'NOR', xnor: 'XNOR',
  '=': 'EQ', '/=': 'NE', '<': 'LT', '<=': 'LE', '>': 'GT', '>=': 'GE',
  '+': 'ADD', '-': 'SUB', '*': 'MULT',
};

const TOKEN = /\s*("[^"]*"|'[^']'|[A-Za-z_]\w*'(?=\()|[A-Za-z_]\w*|\d+|\/=|<=|>=|=>|\S)/g;

export function tokenize(text: string): string[] {
  return Array.from(text.matchAll(TOKEN), (match) => match[1] as string);
}

class Reader {
  private at = 0;
  constructor(private readonly tokens: readonly string[]) {}

  get done(): boolean {
    return this.at >= this.tokens.length;
  }

  private peek(): string {
    return (this.tokens[this.at] ?? '').toLowerCase();
  }

  private next(): string {
    const token = this.tokens[this.at];
    if (token === undefined) throw new Error('unexpected end of expression');
    this.at += 1;
    return token;
  }

  private expect(word: string): void {
    if (this.next().toLowerCase() !== word) throw new Error(`expected ${word}`);
  }

  expression(): Expr {
    const then = this.binary();
    if (this.peek() !== 'when') return then;
    this.next();
    const cond = this.binary();
    this.expect('else');
    return { t: 'when', then, cond, other: this.expression() };
  }

  /** GHDL parenthesises mixed operators, so one left-to-right level is enough. */
  private binary(): Expr {
    let left = this.unary();
    for (;;) {
      const word = this.peek();
      if (word === '&') {
        this.next();
        const right = this.unary();
        left = { t: 'concat', parts: left.t === 'concat' ? [...left.parts, right] : [left, right] };
        continue;
      }
      const op = BINARY[word];
      if (op === undefined) return left;
      this.next();
      left = { t: 'op', op, args: [left, this.unary()] };
    }
  }

  private unary(): Expr {
    if (this.peek() === 'not') {
      this.next();
      return { t: 'op', op: 'INV', args: [this.unary()] };
    }
    return this.primary();
  }

  private primary(): Expr {
    const token = this.next();
    if (token.startsWith('"') || /^'.'$/.test(token)) return { t: 'lit', bits: token.slice(1, -1) };
    if (token === '(') return this.closed(this.expression());
    // A qualified literal, `unsigned'("0001")`.
    if (token.endsWith("'")) return this.primary();
    if (!/^[A-Za-z_]/.test(token)) throw new Error(`unexpected ${token}`);
    return this.peek() === '(' ? this.applied(token) : { t: 'ref', name: token };
  }

  private closed(value: Expr): Expr {
    this.expect(')');
    return value;
  }

  /** `name (3)`, `name (7 downto 0)`, a type conversion, or a function call. */
  private applied(name: string): Expr {
    this.next();
    if (/^\d+$/.test(this.peek())) {
      const first = Number(this.next());
      const ranged = this.peek() === 'downto' || this.peek() === 'to';
      if (ranged) this.next();
      const second = ranged ? Number(this.next()) : first;
      return this.closed({ t: 'ref', name, hi: Math.max(first, second), lo: Math.min(first, second) });
    }
    const args = [this.expression()];
    while (this.peek() === ',') {
      this.next();
      args.push(this.expression());
    }
    const value: Expr = CONVERSION.test(name) ? (args[0] as Expr) : { t: 'op', op: name.toUpperCase(), args };
    return this.closed(value);
  }
}

/** The parsed expression; one this reader cannot follow becomes a block reading its names. */
export function parseExpression(text: string): Expr {
  const tokens = tokenize(text);
  try {
    const reader = new Reader(tokens);
    const value = reader.expression();
    if (reader.done) return value;
  } catch {
    // Falls through to the opaque block below.
  }
  const names = tokens.filter((token) => /^[A-Za-z_]\w*$/.test(token));
  return { t: 'op', op: 'LOGIC', args: [...new Set(names)].map((name) => ({ t: 'ref', name })) };
}
