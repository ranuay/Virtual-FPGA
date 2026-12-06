// SPDX-License-Identifier: GPL-2.0-only
// Copyright (C) 2026 Rune Langøy

/** Which page a hash opens (src/routes.ts), pinned because a wrong answer shows the student a blank or the wrong page. */

import { describe, expect, test } from 'vitest';
import { GALLERY_HREF, WORKBENCH_HREF, routeOf } from './routes';

describe('routeOf', () => {
  test('a bare address is the landing page', () => {
    expect(routeOf('')).toBe('home');
    expect(routeOf('#')).toBe('home');
    expect(routeOf('#/')).toBe('home');
  });

  test('the workbench answers its own link, with or without the slash', () => {
    expect(routeOf(WORKBENCH_HREF)).toBe('lab');
    expect(routeOf('#lab')).toBe('lab');
    expect(routeOf('#/lab/')).toBe('lab');
  });

  test('the gallery keeps the address it had before the landing page', () => {
    expect(routeOf(GALLERY_HREF)).toBe('gallery');
    expect(routeOf('#gallery')).toBe('gallery');
    expect(routeOf('#/gallery')).toBe('gallery');
  });

  test('an unknown hash is the landing page, not an empty screen', () => {
    expect(routeOf('#/nope')).toBe('home');
  });
});
