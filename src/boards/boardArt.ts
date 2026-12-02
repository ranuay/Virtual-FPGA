// SPDX-License-Identifier: GPL-2.0-only
// Copyright (C) 2026 Ziddan Yanuar

/**
 * The board drawing (PRD.md § 4.7): where each part sits on the real PCB, in the
 * SVG's own units. Data, not literals in a component — the canvas renders it and
 * knows nothing about a particular board. Coordinates are measured off the board's
 * photos and its reference manual; `boardArt.json` holds them, one entry per board.
 */

import artFile from './boardArt.json';

/** The five pushbuttons of a cross, in the order `ButtonGroup` lists them. */
export type ButtonKey = 'centre' | 'up' | 'left' | 'right' | 'down';

export type ArtShape =
  | { readonly shape: 'rect'; readonly x: number; readonly y: number; readonly w: number; readonly h: number; readonly r?: number; readonly fill?: string; readonly stroke?: string }
  | { readonly shape: 'circle'; readonly x: number; readonly y: number; readonly r: number; readonly fill?: string; readonly stroke?: string }
  | { readonly shape: 'hole'; readonly x: number; readonly y: number }
  | { readonly shape: 'pads'; readonly x: number; readonly y: number; readonly w: number; readonly h: number }
  | { readonly shape: 'text'; readonly x: number; readonly y: number; readonly text: string; readonly size?: number; readonly anchor?: 'start' | 'middle' | 'end'; readonly weight?: string };

/** A row of parts: the leftmost is the highest-numbered one, as on the silkscreen. */
export interface ArtColumn {
  readonly x: number;
  readonly y: number;
  readonly pitch: number;
  readonly w: number;
  readonly h: number;
  readonly labelY: number;
  readonly labelSize: number;
}

export interface BoardArt {
  readonly width: number;
  readonly height: number;
  readonly pcb: { readonly top: string; readonly bottom: string; readonly edge: string; readonly silk: string };
  readonly switches: ArtColumn;
  readonly leds: { readonly y: number; readonly r: number; readonly labelY: number; readonly labelSize: number };
  readonly digits: {
    readonly x: readonly number[];
    readonly y: number;
    readonly w: number;
    readonly h: number;
    readonly labels: readonly string[];
    readonly labelY: number;
  };
  readonly buttons: readonly { readonly key: ButtonKey; readonly x: number; readonly y: number; readonly r: number }[];
  readonly reset?: { readonly x: number; readonly y: number; readonly r: number };
  readonly decor: readonly ArtShape[];
}

const ART = artFile as unknown as Readonly<Record<string, BoardArt>>;

/** The drawing of a board, or undefined: the pane falls back to the panel view. */
export function boardArtFor(id: string): BoardArt | undefined {
  return Object.prototype.hasOwnProperty.call(ART, id) ? ART[id] : undefined;
}

/** The x of a part: bit 0 is the rightmost, the way the silkscreen numbers them. */
export function columnX(column: ArtColumn, bit: number, count: number): number {
  return column.x + (count - 1 - bit) * column.pitch;
}

/** The x of a display: `displays[0]` is the rightmost, as on the board. */
export function digitX(art: BoardArt, display: number, count: number): number {
  const index = count - 1 - display;
  return art.digits.x[index] ?? art.digits.x[art.digits.x.length - 1];
}
