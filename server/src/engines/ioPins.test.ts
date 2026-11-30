// SPDX-License-Identifier: GPL-2.0-only
/**
 * What a pin names (PRD.md § 7.6). A handout's `.xdc` pins individual bits — `a[0]` on
 * `SW[0]` and, in Bab 7, `sel[0]` on `SW[15]` — which no single board port names, so the
 * pin is a list of bit keys in the design port's own bit order. These pin the two things
 * that order decides: which wires are made, and what a pin that names nothing is refused
 * with.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolvePin, boardBits, pinChoices } from './ioPins.js';
import { NEXYS_A7_BOARD_IO } from '../testSupport/boards.js';

test('a board port resolves to its own bits, in board order', () => {
  const resolved = resolvePin('sw', NEXYS_A7_BOARD_IO);
  assert.equal(resolved.ok, true);
  if (!resolved.ok) return;
  assert.equal(resolved.kind, 'port');
  assert.equal(resolved.width, 16);
});

test('a bit list resolves bit by bit, keeping the order the pin wrote', () => {
  // `bab7_alu.xdc` pins `sel[0]` on `SW[15]` and `sel[1]` on `SW[14]`: descending, which is
  // the design's order and not the board's. The wires follow the pin, never the board table.
  const resolved = resolvePin('sw[15],sw[14]', NEXYS_A7_BOARD_IO);
  assert.equal(resolved.ok, true);
  if (!resolved.ok) return;
  assert.equal(resolved.kind, 'bits');
  assert.deepEqual(resolved.bits.map((bit) => bit.index), [15, 14]);
  assert.equal(resolved.width, 2);
});

test('a display word pins its own bits: seg is CA…CG as the design spells them', () => {
  const resolved = resolvePin('ca…cg', NEXYS_A7_BOARD_IO);
  assert.equal(resolved.ok, true);
  if (!resolved.ok) return;
  assert.equal(resolved.width, 7);
});

test('a bit range resolves low bit first, so a[0] lands on SW[0]', () => {
  const resolved = resolvePin('sw[7:0]', NEXYS_A7_BOARD_IO);
  assert.equal(resolved.ok, true);
  if (!resolved.ok) return;
  assert.deepEqual(resolved.bits.map((bit) => bit.index), [0, 1, 2, 3, 4, 5, 6, 7]);
  // The label is the board's own spelling, so the panel's choice and the row's pin agree.
  assert.equal(resolved.label, 'SW[7:0]');
  assert.equal(resolved.width, 8);
});

test('a bit range counts down: sw[0:7] is refused and the way to write it is named', () => {
  const resolved = resolvePin('sw[0:7]', NEXYS_A7_BOARD_IO);
  assert.equal(resolved.ok, false);
  if (resolved.ok) return;
  assert.match(resolved.reason, /sw\[7:0\]/);
});

test('a bit range past the board port names the bit it cannot find', () => {
  const resolved = resolvePin('sw[17:16]', NEXYS_A7_BOARD_IO);
  assert.equal(resolved.ok, false);
  if (resolved.ok) return;
  assert.match(resolved.reason, /sw\[16\]/);
});

test('the choices offer the windows of a wider vector, after the whole board ports', () => {
  const labels = pinChoices({ name: 'a', direction: 'in', width: 8 }, NEXYS_A7_BOARD_IO).map((choice) => choice.label);
  assert.ok(labels.includes('SW[7:0]'), labels.join(', '));
  assert.ok(labels.includes('SW[15:8]'), labels.join(', '));
  // A window is as wide as the port, so `SW[8:1]` is the last one: nine in all.
  assert.equal(labels.filter((label) => label.startsWith('SW[')).length, 9);
  // An output never lands on switches, so the eight-bit `sum` gets the LED windows only.
  const outputs = pinChoices({ name: 'sum', direction: 'out', width: 8 }, NEXYS_A7_BOARD_IO).map((choice) => choice.label);
  assert.ok(outputs.includes('LED[7:0]'), outputs.join(', '));
  assert.ok(!outputs.some((label) => label.startsWith('SW[')), outputs.join(', '));
});

test('a port as wide as every vector has no window to offer', () => {
  const labels = pinChoices({ name: 'sw', direction: 'in', width: 16 }, NEXYS_A7_BOARD_IO).map((choice) => choice.label);
  assert.ok(labels.includes('SW'));
  assert.ok(!labels.some((label) => label.startsWith('SW[')), labels.join(', '));
});

test('a one-bit port gets the bits themselves, spelled as the board spells them', () => {
  const labels = pinChoices({ name: 'cout', direction: 'out', width: 1 }, NEXYS_A7_BOARD_IO).map((choice) => choice.label);
  assert.ok(labels.includes('LED[8]'), labels.join(', '));
  assert.ok(!labels.includes('LED[8:8]'), labels.join(', '));
  // A row's pin reads the same way, so the panel's select shows the bit it is pinned to.
  const resolved = resolvePin('led[8]', NEXYS_A7_BOARD_IO);
  assert.equal(resolved.ok, true);
  if (!resolved.ok) return;
  assert.equal(resolved.label, 'LED[8]');
});

test('a bit list reads as the board spells it, not as the pin typed it', () => {
  const resolved = resolvePin('sw[15],sw[14]', NEXYS_A7_BOARD_IO);
  assert.equal(resolved.ok, true);
  if (!resolved.ok) return;
  assert.equal(resolved.label, 'SW[15],SW[14]');
});

test('a choice label resolves as it is spelled, so the select\'s own value is a legal pin', () => {
  const word = resolvePin('CA…DP', NEXYS_A7_BOARD_IO);
  assert.equal(word.ok, true);
  if (!word.ok) return;
  assert.equal(word.label, 'CA…DP');
  assert.equal(word.width, 8);
  const bits = resolvePin('SW[0],SW[1]', NEXYS_A7_BOARD_IO);
  assert.equal(bits.ok, true);
  if (!bits.ok) return;
  assert.equal(bits.label, 'SW[0],SW[1]');
});

test('a pin naming a bit the board does not have is refused, naming the bit', () => {
  const resolved = resolvePin('sw[0],sw[99]', NEXYS_A7_BOARD_IO);
  assert.equal(resolved.ok, false);
  if (resolved.ok) return;
  assert.match(resolved.reason, /sw\[99\]/);
});

test('a pin naming the same bit twice is refused rather than wiring it twice', () => {
  const resolved = resolvePin('sw[0],sw[0]', NEXYS_A7_BOARD_IO);
  assert.equal(resolved.ok, false);
  if (resolved.ok) return;
  assert.match(resolved.reason, /more than one bit/);
});

test('every board bit is listed once, a scalar port under its own name', () => {
  const keys = boardBits(NEXYS_A7_BOARD_IO).map((bit) => bit.key);
  assert.equal(new Set(keys).size, keys.length);
  assert.ok(keys.includes('sw[3]'));
  assert.ok(keys.includes('ca'));
  assert.ok(!keys.includes('sw'));
});