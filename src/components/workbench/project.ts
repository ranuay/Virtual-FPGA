// SPDX-License-Identifier: GPL-2.0-only
// Copyright (C) 2026 Rune Langøy

/**
 * The product name, as it appears in the title bar and every dialog. It does
 * not spell out "ACSL": the header sets the laboratory's wordmark beside it,
 * so repeating the name there would read twice (`WORDMARK_DATA_URI` in
 * `logo.tsx`).
 */
export const APP_NAME = 'Virtual FPGA Lab';

/** The one-liner that follows the name — title bar, README, installer. */
export const APP_TAGLINE = 'VHDL on a virtual Nexys A7, from RTL to a programmed board';

/** The laboratory's own site: the course material, the handbook, and the palette this app is drawn with. */
export const LAB_URL = 'https://fpga.acsl.my.id/';

/** The project's GitHub repository, `owner/name`: its page and its API address (latestRelease.ts) both follow it. */
export const REPO_PATH = 'ranuay/Virtual-FPGA';

/** Where the project lives — shown in the dialogs, opened in the user's browser. */
export const REPO_URL = `https://github.com/${REPO_PATH}`;

/** Where suggestions and bug reports go. */
export const ISSUES_URL = `${REPO_URL}/issues`;

/** GHDL and Icarus Verilog, the simulation engines — credited in the About dialog. */
export const GHDL_URL = 'https://github.com/ghdl/ghdl';
export const ICARUS_URL = 'https://github.com/steveicarus/iverilog';

/** Other components HDLBoard is built with — credited in the About dialog and the README. */
export const REACT_URL = 'https://react.dev/';
export const WS_URL = 'https://github.com/websockets/ws';
export const ELECTRON_URL = 'https://www.electronjs.org/';
export const VITE_URL = 'https://vite.dev/';
export const TYPESCRIPT_URL = 'https://www.typescriptlang.org/';

/**
 * Dispatched on `window` to open the About dialog from outside React. The
 * desktop app's native Help → About menu item (winInstaller/electron/
 * main.js) fires it, so the menu and the header button show the very same
 * dialog. Keep the string in step with that file.
 */
export const ABOUT_EVENT = 'hdl-board:show-about';
