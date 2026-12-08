// SPDX-License-Identifier: GPL-2.0-only
// Copyright (C) 2026 Rune Langøy

import wordmarkPng from '../../Images/acsl_wordmark.png';
import emblemPng from '../../Images/acsl_logo.png';

/**
 * The laboratory's mark, in the two forms the app needs.
 *
 * `WORDMARK_DATA_URI` is the logo as the lab draws it — "ACSL" with
 * "Advanced Computer System Laboratory" under it — cut from the lab's own
 * artwork (`docs/logo_main.png`) and kept white on transparent, because its
 * two homes are the dark green bands: the workbench header and the landing
 * page's top strip. The cut is 164x60 for a 30 px-tall slot, i.e. 2x, so the
 * letters stay clean on a high-density screen; the subtitle is 5 px tall at
 * that size and reads as a fine line, which is all the artwork asks of it.
 *
 * `EMBLEM_DATA_URI` is the square emblem, for the places the wordmark cannot
 * serve: the favicon (16 px, where a word is a smudge), the About dialog's
 * white badge, and the board editor's name field.
 *
 * Both files stay under Vite's `build.assetsInlineLimit` (4 KB), so both
 * arrive as data URIs and `tools/bundle.mjs` (`npm run demo`) can still inline
 * the app into one self-contained .html. `logo.test.ts` pins that on the files
 * themselves.
 */
export const WORDMARK_DATA_URI = wordmarkPng;
export const EMBLEM_DATA_URI = emblemPng;
/** Backward-compatible name for existing consumers that need the emblem. */
export const LOGO_DATA_URI = EMBLEM_DATA_URI;

/**
 * The header's rendering of the wordmark. It is a raster, so this is the same
 * image rather than retraced path data: tracing it would be a second, slightly
 * different copy of the laboratory's logo to keep in step by hand.
 */
export function HeaderLogo() {
  return <img className="wb-header__logo" src={WORDMARK_DATA_URI} alt="" aria-hidden="true" />;
}
