// SPDX-License-Identifier: GPL-2.0-only
// Copyright (C) 2026 Rune Langøy

/**
 * A design file's right-click menu in the Files panel: "Set as Top", on the
 * gesture Vivado's Sources pane puts it on, beside the dot the panel already
 * has. The rules of the item (which rows get one, what is greyed out) are
 * `topChoice` in topFileChoice.ts; this file is the menu itself.
 */

import { useLayoutEffect, useRef, type RefObject } from 'react';
import type { FileRow } from './fileRows';
import { topChoice } from './topFileChoice';

/** How close to the window's edge the menu may come. */
const EDGE_GAP_PX = 8;

export interface FileRowMenuProps {
  readonly file: FileRow;
  /** Where the pointer, or the ContextMenu key, opened it — window coordinates. */
  readonly place: { readonly x: number; readonly y: number };
  /** A simulation is compiling or running: the top file stays put until it stops. */
  readonly locked: boolean;
  readonly onSetTop: () => void;
}

/**
 * One item, so it is focused as it opens and the arrow keys have nothing to do;
 * Escape and the click elsewhere are the explorer's, which keeps the trigger
 * around to hand focus back to.
 */
export function FileRowMenu({ file, place, locked, onSetTop }: FileRowMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);
  const choice = topChoice(file, locked);
  useKeepInsideViewport(menuRef, place);
  useLayoutEffect(() => {
    const menu = menuRef.current;
    const item = menu?.querySelector<HTMLElement>('[role="menuitemradio"]:not(:disabled)');
    (item ?? menu)?.focus();
  }, []);
  if (choice === null) return null;
  return (
    <div
      ref={menuRef}
      className="wb-menu wb-files__menu"
      role="menu"
      aria-label={`${file.name} actions`}
      tabIndex={-1}
      style={{ left: place.x, top: place.y }}
      // The explorer closes the menu on any pointerdown outside it, and this
      // one is inside.
      onPointerDown={(e) => e.stopPropagation()}
    >
      <button
        type="button"
        role="menuitemradio"
        aria-checked={choice.checked}
        className="wb-menu__item"
        disabled={choice.disabled}
        title={choice.title}
        onClick={onSetTop}
      >
        <span className="wb-menu__check" aria-hidden="true">
          {choice.checked ? '●' : ''}
        </span>
        Set as Top
      </button>
    </div>
  );
}

/**
 * A right-click near the window's bottom or right edge would open the menu off
 * screen; move it back inside once it has been measured. The place is the
 * pointer, so only the overflow end of each axis is corrected.
 */
function useKeepInsideViewport(menuRef: RefObject<HTMLDivElement | null>, place: { x: number; y: number }) {
  useLayoutEffect(() => {
    const menu = menuRef.current;
    if (menu === null) return;
    const box = menu.getBoundingClientRect();
    const right = window.innerWidth - EDGE_GAP_PX;
    const bottom = window.innerHeight - EDGE_GAP_PX;
    if (box.right > right) menu.style.left = `${Math.max(EDGE_GAP_PX, right - box.width)}px`;
    if (box.bottom > bottom) menu.style.top = `${Math.max(EDGE_GAP_PX, bottom - box.height)}px`;
  }, [menuRef, place.x, place.y]);
}
