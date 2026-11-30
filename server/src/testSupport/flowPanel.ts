// SPDX-License-Identifier: GPL-2.0-only
// Copyright (C) 2026 Rune Langøy

/**
 * The Flow Navigator as an integration test clicks it: one step per call, waiting until
 * the panel says the step is no longer running, and the `FLOW` body the panel reads.
 */

import assert from 'node:assert/strict';
import type { VhdlFileInput } from '../protocol.js';
import type { WsTestClient } from './WsTestClient.js';

/** The part of a `FLOW` body a test asserts on. */
export interface FlowBody {
  readonly steps: readonly { readonly step: string; readonly status: string }[];
  readonly board: string;
  readonly ports: readonly { readonly name: string }[];
}

/** How each field of a `FLOW` body is told apart from a frame that only looks like one. */
const SHAPE: Readonly<Record<keyof FlowBody, (value: unknown) => boolean>> = {
  steps: Array.isArray,
  ports: Array.isArray,
  board: (value) => typeof value === 'string',
};

/** A `FLOW` body, or `undefined` when the frame is not one — the frame is JSON the server wrote. */
export function flowBody(frame: { readonly verb: string; readonly state?: string }): FlowBody | undefined {
  if (frame.verb !== 'FLOW' || frame.state === undefined) return undefined;
  const parsed: unknown = JSON.parse(frame.state);
  if (typeof parsed !== 'object' || parsed === null) return undefined;
  const fields: Readonly<Record<string, unknown>> = { ...parsed };
  return Object.entries(SHAPE).every(([key, is]) => is(fields[key])) ? (parsed as FlowBody) : undefined;
}

/** The body of the last `FLOW` frame, as the panel reads it. */
export function lastFlow(client: WsTestClient): FlowBody {
  for (let index = client.frames.length - 1; index >= 0; index -= 1) {
    const frame = client.frames[index];
    const body = frame === undefined ? undefined : flowBody(frame);
    if (body !== undefined) return body;
  }
  throw new Error('no FLOW frame arrived');
}

/** The sources one flow step runs, and how long the panel may take to say it finished. */
export interface FlowRun {
  readonly files: VhdlFileInput[];
  readonly topFile: string;
  readonly timeoutMs: number;
}

/**
 * One flow step, clicked the way the panel clicks it: wait until the panel says it
 * finished, and fail naming the reason when § 7.4 refuses to run it.
 */
export async function runFlowStep(client: WsTestClient, step: string, { files, topFile, timeoutMs }: FlowRun): Promise<void> {
  client.sendFrame({ verb: 'FLOW-RUN', step, files, topFile });
  const settled = await client.until((frame) => {
    if (frame.verb === 'LOG' && frame.text.startsWith(`Cannot run ${step}`)) return true;
    const status = flowBody(frame)?.steps.find((row) => row.step === step)?.status;
    return status !== undefined && status !== 'running' && status !== 'not_run';
  }, timeoutMs);
  const status = flowBody(settled)?.steps.find((row) => row.step === step)?.status;
  assert.equal(status, 'done', `${step} did not finish: ${String(status)}`);
}
