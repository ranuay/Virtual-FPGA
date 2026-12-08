# Virtual FPGA Lab — VHDL on a virtual Nexys A7

[![License: GPL-2.0](https://img.shields.io/badge/License-GPL--2.0-blue.svg)](LICENSE)

**VHDL on a virtual Nexys A7, from RTL to a programmed board.**

The ACSL Virtual FPGA Lab is the laboratory's own copy of [HDLBoard](https://github.com/rlangoy/HDLBoard),
narrowed to one course and one board: the material is VHDL, the board is the Nexys A7, and the
workbench walks the seven steps of Vivado's Flow Navigator before it lets a design run.

**[Open the lab](https://fpga.zyanu.my.id/)** · course material, handouts and the Bab 1–7 modules:
[fpga.acsl.my.id](https://fpga.acsl.my.id/)

No board, no cable, no vendor toolchain. The design is compiled and simulated by
[GHDL](https://github.com/ghdl/ghdl) on the server, and the switches, buttons, LEDs and
seven-segment display of the Nexys A7 on screen follow that simulation — never a click in the app.

## What it is

- **VHDL, simulated for real.** GHDL analyses, elaborates and runs the design; the console shows the
  tool's own messages. (The simulator also runs Verilog through Icarus Verilog, so an older project
  with `.v` files still opens and runs.)
- **The Nexys A7 on screen.** 16 switches, 16 LEDs, 5 buttons plus `CPU_RESETN` (active-low), 8
  multiplexed digits and the 100 MHz clock, drawn as the board rather than a row of boxes
  (`src/boards/builtinBoards.json`).
- **Vivado's flow, a step at a time.** The Flow Navigator runs Synthesis → I/O Planning →
  Implementation → Bitstream → Hardware Manager → Auto Connect → Program Device, with each step's
  prerequisite enforced on the backend. See the table below for which steps are real and which are
  the teaching model.
- **The course that goes with it.** Bab 1–7 of the ACSL module, from the first entity to a
  hierarchical ALU of eight files joined by `component` / `port map`, shipped as read-only examples
  that open into your own project.

## Run a design in five minutes

1. Open <https://fpga.zyanu.my.id/> and press **Open the workbench**.
2. A new project starts with the board's own top level. Its architecture is one assignment:

   ```vhdl
       -- The LEDs follow the switches.
       LED <= SW;
   ```

   plus the display digits held off, so a first design starts from a board that is quiet.
3. In the Flow Navigator, run **Run Synthesis**. GHDL elaborates the design, and I/O Planning then
   offers the ports it found.
4. Bind each port to the board port it drives in **I/O Planning**, then run **Run Implementation**,
   **Generate Bitstream**, **Open Hardware Manager** and **Open Target, Auto Connect**.
5. **Program Device** runs the elaborated design onto the board; after that the **Start** button and
   each pane's play button are enabled. Flip switches and press buttons — the LEDs and digits react
   while the simulation runs.
6. Change the line, for example to `LED <= not SW;` or `LED(0) <= SW(0) and SW(1);`, and run the
   flow again. The board shows *stale* until the design is programmed once more.

The examples pane has the rest: Blink LED, Key Counter to LED, Key Counter to 7-Segment, Up/Down
Counter to 7-Segment, BCD to 7-Segment Decoder, Key to UART Tx with its testbench, the AND gate with
a testbench and a truth-table testbench, and the Bab 7 ALU as one project of eight files. Opening a
card copies it into your Files; the catalogue itself is never edited.

## The Flow Navigator

`server/src/engines/designFlow.ts` holds the state machine, `src/components/workbench/designFlow.ts`
its mirror in the browser. A step whose result only shows progress, a log and an explanation carries
a **Simulated** badge instead of a real tool run — it must never look like one.

| # | Step | What happens | Real or model |
|---|---|---|---|
| 1 | Run Synthesis | GHDL analyses and elaborates the design; the port list and the RTL schematic come from this | real |
| 2 | I/O Planning | each design port is bound to the board port it drives (`SW0`…`LD15`, `CA`…), with that pin's package pin beside it; a Vivado `.xdc` imports and exports | real constraint |
| 3 | Run Implementation | placed and routed, with a log | educational |
| 4 | Generate Bitstream | the pin assignment is checked for completeness, then the configuration file appears | educational |
| 5 | Open Hardware Manager | the hardware pane | UI |
| 6 | Open Target, Auto Connect | the board becomes *connected* | board state |
| 7 | Program Device | the elaborated design is run onto the board | real run |

`RTL ANALYSIS → Open Elaborated Design → Schematic` sits above them, outside the flow proper: it
draws the elaborated design from GHDL's netlist, one block per source assignment, each block naming
its `file:line`.

## What else is in the workbench

- **Editor** — VHDL and Verilog syntax colouring, an undeclared name in red while you type, and a
  Quick Fix for the usual cause (`unsigned` without `use ieee.numeric_std.all;`). Hovering or
  clicking a signal highlights its declaration and every use.
- **Testbenches side by side** — a testbench opens next to the design it drives, each pane with its
  own Play button, and its `report` / `assert` / `$display` output lands in the console live.
- **Waveforms** — every signal of a testbench run, states shown by name, jump to the first failure,
  and a print-ready figure (IEEE-style, 9 pt) for a lab report. VHDL is recorded as GHW, Verilog as
  VCD.
- **Board I/O** — the board's inputs and outputs grouped as the bench has them, so a reading can be
  followed port by port beside the board.
- **Files** — upload, drag and drop, top file chosen from the row's own menu, one file out, or the
  project as a ZIP with the generated `.xdc` beside the sources.
- **Projects** — a `.hdlboard.json` file holds name, board and files; open one from disk, a URL, a
  `?project=` link or a GitHub Gist ([PROJECTS.md](docs/PROJECTS.md), [GITHUB.md](docs/GITHUB.md)).
  Work is not saved automatically.
- **Bab 1–7** — the chapters the handout follows:

  | | Chapter |
  |---|---|
  | Bab 1 | Basic VHDL |
  | Bab 2 | Data types and operators |
  | Bab 3 | RTL analysis and arithmetic |
  | Bab 4 | UART, sensor and Pmod |
  | Bab 5 | Seven segment and push button |
  | Bab 6 | Finite state machine |
  | Bab 7 | ALU |

## Ways to run it

| Option | Best for | How |
|---|---|---|
| **The lab's deployment** | Students and the lab's own PCs, nothing to install | <https://fpga.zyanu.my.id/> |
| **Self-hosted** | A classroom, a lab server, a personal machine (Docker on Linux, macOS or Windows/WSL) | [HOSTING.md](docs/HOSTING.md) |
| **This lab's server** | The LXC container and Cloudflare Tunnel behind the deployment above | [deploy-virtual-fpga-lxc-cloudflare.md](docs/deploy-virtual-fpga-lxc-cloudflare.md) |
| **From source** | Development and contributing | [BUILDING.md](docs/BUILDING.md) |
| **Desktop builds** | Offline use; the Windows installer and the Linux AppImage still carry the upstream `HDLBoard` name | [winInstaller/README.md](winInstaller/README.md), [linuxAppImage/README.md](linuxAppImage/README.md) |

Neither simulator is installed by `npm install`: without GHDL and Icarus Verilog on `PATH` the app
still starts but nothing simulates.

## Build, test, contribute

```
npm run dev                        # browser app (Vite)
npm start --prefix server          # simulation backend, WebSocket on :9010

npm run typecheck                  # frontend
npm test                           # frontend tests (vitest over src/)
npm run lint
npm run typecheck --prefix server  # backend
npm test --prefix server           # backend unit tests (tsc -b first)
npm run build
```

Integration tests need the simulators and run one file at a time:
`npm run test:integration --prefix server`.

`main` is the trunk and is expected green; work happens on a short-lived `acsl/<topic>` branch and
goes in through a pull request, where `verify` must pass. [AGENTS.md](AGENTS.md) has the rules —
branching, worktrees for a second agent, what a change has to have run before it is called done.

A user-visible change gets an entry in [docs/changelog.txt](docs/changelog.txt); the plan it departs
from lives in `docs/`.

## What it is not

- **Not a replacement for Vivado.** There is no synthesis, place-and-route, timing analysis or real
  bitstream. Steps 3 and 4 are the teaching model, labelled as such, and the board is virtual.
- **Not every board.** The workbench offers the Nexys A7 only; an old project on another board keeps
  it and can still be opened. The board's pinout comes from the handouts and has not yet been
  verified against the hardware in the lab (`T4` in [docs/acsl_tickets.md](docs/acsl_tickets.md)).
- **Not all of Vivado's menus.** Only the steps the practicum needs; the rest is left out so the
  workbench stays a workbench.
- **No serial port.** A UART design is watched through the console and the waveform, not a COM port
  or a PuTTY window (a serial terminal pane is `T1` in the ticket list).

## Documentation

- [PRD.md](PRD.md) — the specification and the phase plan
- [docs/acsl_tickets.md](docs/acsl_tickets.md) — what is left, and in what order
- [docs/BUILDING.md](docs/BUILDING.md) — build from source, dev server, packaging
- [docs/HOSTING.md](docs/HOSTING.md) — self-hosting with Docker
- [docs/deploy-virtual-fpga-lxc-cloudflare.md](docs/deploy-virtual-fpga-lxc-cloudflare.md) — the lab's own server
- [docs/BOARDS.md](docs/BOARDS.md) — board definitions and the board editor
- [docs/SETTINGS.md](docs/SETTINGS.md) — start-up defaults for a course or host
- [docs/PROJECTS.md](docs/PROJECTS.md), [docs/GITHUB.md](docs/GITHUB.md) — project files, links, Gist storage
- [docs/Design_Description.md](docs/Design_Description.md) — how the board components are built
- [docs/waveform_viewer_spec.md](docs/waveform_viewer_spec.md) — the waveform viewer
- [docs/ghdl_implementation_plan.md](docs/ghdl_implementation_plan.md), [docs/Verilog_implementation_plan.md](docs/Verilog_implementation_plan.md) — the two backends

## Credits

This is a fork of [HDLBoard](https://github.com/rlangoy/HDLBoard) by Rune Langøy (GPL-2.0), the
simulator and workbench this lab is built on. The fork adds the laboratory's surface: the ACSL
wordmark and palette, the Nexys A7 Board pane, the Flow Navigator and its step rules, I/O Planning
and the RTL schematic, the Bab 1–7 examples, and the landing page.

| Component | Used for | License |
|---|---|---|
| [GHDL](https://github.com/ghdl/ghdl) | Analyses, elaborates and simulates VHDL | GPL-2.0 |
| [Icarus Verilog](https://github.com/steveicarus/iverilog) | Compiles and simulates Verilog | GPL-2.0-or-later |
| [React](https://react.dev/) | The user interface | MIT |
| [ws](https://github.com/websockets/ws) | The WebSocket link between browser and simulator | MIT |
| [Electron](https://www.electronjs.org/), [electron-builder](https://www.electron.build/), [NSIS](https://nsis.sourceforge.io/) | The desktop builds | MIT; zlib/libpng-style |
| [Vite](https://vite.dev/), [TypeScript](https://www.typescriptlang.org/), [Vitest](https://vitest.dev/), [ESLint](https://eslint.org/) | Building and testing | MIT, Apache-2.0 |

Nexys A7 is a product of [Digilent](https://digilent.com/). The Virtual FPGA Lab is an independent
teaching tool and is not affiliated with or endorsed by Digilent or AMD/Xilinx.

## License

[GNU General Public License v2.0](LICENSE), as the project it comes from.
