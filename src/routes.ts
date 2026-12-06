// SPDX-License-Identifier: GPL-2.0-only
// Copyright (C) 2026 Rune Langøy

/**
 * Which page the app is showing, decided by the URL's hash.
 *
 * The app opens on a landing page rather than straight into the workbench
 * (PRD.md § 3: the lab hands the tool to a student, and a page that says what
 * the tool is comes before the one that edits a design). The hash keeps the
 * whole thing one static document - the single-file build (`tools/bundle.mjs`)
 * and the desktop app both load `index.html` and nothing else - so the
 * workbench is a link, `#/lab`, and a bookmark or a checklist can go straight
 * there.
 */
export type AppRoute = 'home' | 'lab' | 'gallery';

/** The workbench: the landing page's one call to action, and where a checklist or a bookmark points. */
export const WORKBENCH_HREF = '#/lab';

/** The per-component gallery (`ComponentGallery`, Design_Description.md § 7), kept reachable at its old address. */
export const GALLERY_HREF = '#/gallery';

/**
 * The route a hash names. Anything unrecognised is the landing page: a
 * mistyped or stale link lands somewhere with a way onward, not on a blank
 * screen, and `#gallery` - which predates the slash form - keeps working.
 */
export function routeOf(hash: string): AppRoute {
  const path = hash.replace(/^#/, '').replace(/^\/+|\/+$/g, '');
  if (path === 'lab') return 'lab';
  if (path === 'gallery') return 'gallery';
  return 'home';
}
