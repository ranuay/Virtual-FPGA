<!-- SPDX-License-Identifier: GPL-2.0-only -->
<!-- Copyright (C) 2026 Rune Langøy -->

# Manual check: the compact workbench layout (a phone or a narrow window)

Run after changing `paneLayout.ts`, `usePaneLayout.ts`, `SidePanel.tsx` or the
`.wb--compact` rules in `Workbench.css` / `Header.css` / `SidePanel.css`.

## Prerequisites

- `npm run dev` from the repo root and the backend (`server`, `npm start`, with `GHDL_DIR`
  set); open `http://localhost:5173/#/lab`.
- A browser window narrow enough to be below 820 px — a phone at 376×809, or the
  desktop window dragged to 760 px wide.

## Steps

1. Below 820 px both side panes are shut and only their two activity bars remain; the
   editor keeps the whole row between them and the two vertical dividers are gone.
2. Press `Ctrl+B`: the Explorer opens as a drawer over the editor at the row's full width.
   Press `Ctrl+Alt+B`: Board I/O opens and the Explorer shuts in the same slide — never
   two drawers at once, and the row does not jump when they swap.
3. In the Explorer, click a file: the drawer shuts and the file is in the editor.
4. Open Examples from the Explorer, then Projects: each covers the editor, and no drawer
   is left on top of it.
5. Shut both drawers and open a design file (not a testbench): the board drawer does not
   open by itself. `Ctrl+Alt+B` still shows it.
6. Drag the window wider than 820 px: the row returns, both panes open at the widths they
   were last dragged to, and the dividers are back. Narrow again: both drawers shut.
7. The header shows the title with an ellipsis and no tagline; nothing runs under
   Settings/Help, and the page has no horizontal scrollbar at any of these widths.
8. Landscape phone (740×360): the drawers still open one at a time and the page still
   does not scroll sideways. The editor row keeps its 160 px minimum and the console its
   72 px one, so the board art is clipped by the row exactly as in a short desktop window
   — that vertical policy is not the compact layout's.
