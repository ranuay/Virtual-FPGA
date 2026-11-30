// SPDX-License-Identifier: GPL-2.0-only
// Copyright (C) 2026 Rune Langøy
/**
 * The panel's reading of the backend's FLOW frame (PRD.md § 7.3–§ 7.5): a frame it
 * cannot read changes nothing, a step it leaves out is not_run, and the jump rules
 * agree with the ones the session enforces.
 */
import { describe, expect, test } from 'vitest';
import { canRun, invalidateForNewTop, parseFlow, unmetPrerequisites, FLOW_STEPS, type FlowStep } from './designFlow';

const wire = (statuses: Partial<Record<FlowStep, string>> = {}, extra: Record<string, unknown> = {}) =>
  JSON.stringify({
    steps: FLOW_STEPS.map((step) => ({ step, status: statuses[step] ?? 'not_run' })),
    board: 'unconnected',
    ports: [],
    canProgram: false,
    ...extra,
  });

describe('parseFlow', () => {
  test('a body that is not JSON, or names an unknown board stage, is ignored', () => {
    expect(parseFlow('not json')).toBeUndefined();
    expect(parseFlow('null')).toBeUndefined();
    expect(parseFlow(wire({}, { board: 'on fire' }))).toBeUndefined();
  });

  test('a step the backend leaves out is not_run, so the panel still lists seven', () => {
    const flow = parseFlow(JSON.stringify({ steps: [{ step: 'synthesis', status: 'done' }], board: 'connected', ports: [] }));
    expect(flow?.steps.map((entry) => entry.step)).toEqual([...FLOW_STEPS]);
    expect(flow?.steps.find((entry) => entry.step === 'synthesis')?.status).toBe('done');
    expect(flow?.steps.find((entry) => entry.step === 'bitstream')?.status).toBe('not_run');
  });

  test('a step with an unknown status is not_run rather than rendered as-is', () => {
    const flow = parseFlow(wire({ synthesis: 'mostly' }));
    expect(flow?.steps.find((entry) => entry.step === 'synthesis')?.status).toBe('not_run');
  });

  test('only Implementation and Generate Bitstream are badged simulated (§ 7.1.6)', () => {
    const flow = parseFlow(wire());
    expect(flow?.steps.filter((entry) => entry.educational).map((entry) => entry.step)).toEqual(['implement', 'bitstream']);
  });
});

describe('jumping ahead (§ 7.5)', () => {
  test('the missing prerequisites are named in flow order', () => {
    const flow = parseFlow(wire({ synthesis: 'done' }));
    expect(unmetPrerequisites(flow ?? null, 'program')).toEqual(['bitstream', 'connect']);
  });

  test('an outdated prerequisite is still missing: it has to run again', () => {
    const flow = parseFlow(wire({ synthesis: 'done', ioPlanning: 'done', implement: 'outdated', bitstream: 'outdated' }));
    expect(unmetPrerequisites(flow ?? null, 'bitstream')).toEqual(['implement']);
  });

  test('before the first FLOW frame every prerequisite is missing, so a first click still asks', () => {
    expect(unmetPrerequisites(null, 'bitstream')).toEqual(['implement']);
    expect(unmetPrerequisites(null, 'synthesis')).toEqual([]);
  });

  test('Program Device is locked until the backend says it can program', () => {
    const ready = parseFlow(wire({}, { canProgram: false }));
    expect(ready && canRun(ready, 'program')).toBe(false);
    const programmable = parseFlow(wire({}, { canProgram: true }));
    expect(programmable && canRun(programmable, 'program')).toBe(true);
  });

  test('a running step cannot be started twice', () => {
    const flow = parseFlow(wire({ synthesis: 'running' }));
    expect(flow && canRun(flow, 'synthesis')).toBe(false);
    expect(flow && canRun(flow, 'hardware')).toBe(true);
  });
});

/** `parseFlow` of a wire known to be well formed; throws if the panel would refuse it. */
const mustParse = (statuses: Partial<Record<FlowStep, string>>, extra: Record<string, unknown> = {}) => {
  const body = wire(statuses, extra);
  const flow = parseFlow(body);
  if (flow === undefined) throw new Error(`the wire should parse: ${body}`);
  return flow;
};

describe('a new Top Module (§ 7.4)', () => {
  const finished = () =>
    mustParse(
      { synthesis: 'done', ioPlanning: 'done', implement: 'done', bitstream: 'done', hardware: 'done', connect: 'done', program: 'done' },
      { board: 'programmed' },
    );

  test('moves every finished step to outdated, and a programmed board to stale', () => {
    const after = invalidateForNewTop(finished());
    expect(after.steps.map((row) => row.status)).toEqual(FLOW_STEPS.map(() => 'outdated'));
    expect(after.board).toBe('stale');
  });

  test('leaves steps that never ran or failed alone, and an unprogrammed board unchanged', () => {
    const flow = mustParse({ synthesis: 'done', ioPlanning: 'failed', hardware: 'done' }, { board: 'connected' });
    const after = invalidateForNewTop(flow);
    expect(after.steps.find((row) => row.step === 'synthesis')?.status).toBe('outdated');
    expect(after.steps.find((row) => row.step === 'ioPlanning')?.status).toBe('failed');
    expect(after.steps.find((row) => row.step === 'implement')?.status).toBe('not_run');
    expect(after.board).toBe('connected');
  });

  test('an outdated step is still missing its prerequisite, so the jump dialog runs it again', () => {
    const after = invalidateForNewTop(finished());
    expect(unmetPrerequisites(after, 'implement')).toEqual(['synthesis']);
    expect(unmetPrerequisites(after, 'bitstream')).toEqual(['implement']);
  });

  test('keeps the ports and the pin choices the panel is showing', () => {
    const flow = mustParse({ synthesis: 'done' }, { ports: [{ name: 'a', direction: 'in', width: 3, pin: 'sw[2..0]' }] });
    expect(invalidateForNewTop(flow).ports).toEqual(flow.ports);
  });
});