// SPDX-License-Identifier: GPL-2.0-only
// Copyright (C) 2026 Rune Langøy

import { useState } from 'react';
import { BUILT_IN_CATALOG, LAB_BOARD_ID, findBoard } from '../../boards/boardCatalog';
import { boardTopName, generateBoardTop, starterTopFileName } from '../../boards/boardTop';
import { WORKBENCH_HREF } from '../../routes';
import { ExternalLink } from '../workbench/ExternalLink';
import { WORDMARK_DATA_URI } from '../workbench/logo';
import { FLOW_STEPS, STEP_LABEL, type FlowStep } from '../workbench/designFlow';
import { APP_NAME, APP_TAGLINE, ISSUES_URL, LAB_URL } from '../workbench/project';
import { tokenizeVhdlLine, type TokenType } from '../workbench/vhdlHighlight';
import './LandingPage.css';

/** How many lines of the starter file the window shows. */
const PREVIEW_LINES = 10;

/** One line of the starter file, with the number it has in the real file. */
interface PreviewLine {
  readonly number: number;
  readonly text: string;
}

interface StarterPreview {
  readonly fileName: string;
  readonly lines: readonly PreviewLine[];
  /** The `LED <= SW` assignment, the line the board under the code is showing. */
  readonly ledLine: number;
  readonly switches: number;
  readonly leds: number;
}

/**
 * The starter file the app itself writes for the lab board, cut to the window's
 * height but numbered as the file is: the page shows the real thing
 * (`boardTop.ts`) rather than a hand-copied snippet that could drift from what
 * a student gets. Comment and blank lines are left out of the view, so the
 * window shows the shape of the design rather than its prose.
 */
function starterPreview(): StarterPreview {
  const { board } = findBoard(BUILT_IN_CATALOG, LAB_BOARD_ID);
  const text = generateBoardTop(board, 'vhdl', boardTopName(board));
  const all = text.split('\n');
  const architecture = all.findIndex((line) => line.startsWith('architecture'));
  const lines: PreviewLine[] = [];
  for (let index = architecture === -1 ? 0 : architecture; index < all.length && lines.length < PREVIEW_LINES; index += 1) {
    const line = all[index];
    if (line.trim() === '' || line.trimStart().startsWith('--')) continue;
    lines.push({ number: index + 1, text: line });
  }
  const led = all.findIndex((line) => /\bLED\s*<=/.test(line));
  return {
    fileName: starterTopFileName(board, 'vhdl'),
    lines,
    ledLine: led + 1,
    switches: board.ports.switches.count,
    leds: board.ports.leds.count,
  };
}

/** The three things a student meets on their first day: the language, the simulator, the board. */
const FEATURES = [
  {
    title: 'VHDL and Verilog',
    body: 'Write a design and its testbench, or paste what the handout gives you. The editor marks a structural mistake and an undeclared name while you type, and Quick Fix adds the use clause you forgot.',
    visual: QuickFixVisual,
  },
  {
    title: 'A real simulator',
    body: 'GHDL compiles and runs the VHDL, Icarus Verilog the Verilog. The console shows the tools\u2019 own messages, and the waveform is recorded from the run rather than drawn from the source.',
    visual: WaveformVisual,
  },
  {
    title: 'The board on screen',
    body: 'The Nexys A7\u2019s switches, LEDs, seven-segment display and buttons follow the simulation, never a click in the app, so a wrong reading is as visible as it is on the bench.',
    visual: SevenSegmentVisual,
  },
];

/**
 * One line per step of the workbench's Flow Navigator, keyed by the step so a
 * step added to `designFlow.ts` fails the build here until this page describes
 * it too.
 */
const STEP_NOTE: Readonly<Record<FlowStep, string>> = {
  synthesis: 'The elaborated design',
  ioPlanning: 'Ports onto pins',
  implement: 'Placed and routed',
  bitstream: 'The configuration file',
  hardware: 'The board on the cable',
  connect: 'Auto Connect finds it',
  program: 'The board comes alive',
};

/** The course the lab hands out (PRD.md § 3.1). */
const CHAPTERS: readonly (readonly [string, string])[] = [
  ['Bab 1', 'Basic VHDL'],
  ['Bab 2', 'Data types and operators'],
  ['Bab 3', 'RTL analysis and arithmetic'],
  ['Bab 4', 'UART, sensor and Pmod'],
  ['Bab 5', 'Seven segment and push button'],
  ['Bab 6', 'Finite state machine'],
  ['Bab 7', 'ALU'],
];

/**
 * The editor's token colours, on the console's dark surface. Comments are not
 * among them: the view leaves the file's comment lines out, so it shows the
 * shape of the design rather than its prose.
 */
const TOKEN_CLASS: Partial<Record<TokenType, string>> = {
  keyword: 'home__tok-keyword',
  type: 'home__tok-type',
  number: 'home__tok-number',
  string: 'home__tok-string',
};

function CodeLine({ line, live }: { line: PreviewLine; live: boolean }) {
  return (
    <span className={live ? 'home__code-line is-live' : 'home__code-line'}>
      <span className="home__code-num" aria-hidden="true">
        {line.number}
      </span>
      <span className="home__code-text">
        {tokenizeVhdlLine(line.text).map((token, index) => (
          <span className={TOKEN_CLASS[token.type]} key={index}>
            {token.text}
          </span>
        ))}
      </span>
    </span>
  );
}

/**
 * The board the starter file drives, at the size the catalogue gives it: 16
 * switches, 16 LEDs, and the wiring the file above declares (`LED <= SW`). It is
 * an illustration of that one assignment, not the simulator - nothing here
 * compiles, and the workbench is where a design actually runs.
 */
function BoardDemo({ bits, leds, ledLine }: { bits: number; leds: number; ledLine: number }) {
  const all = 2 ** bits - 1;
  const [switches, setSwitches] = useState(0x00a5 & all);
  const columns = Array.from({ length: bits }, (_, index) => bits - 1 - index);
  const ledOn = (bit: number) => bit < leds && (switches & (1 << bit)) !== 0;
  return (
    <div className="home__board">
      <div className="home__board-head">
        <span className="home__board-name">Nexys A7 &middot; virtual board</span>
        <span className="home__board-readout">
          SW = LED = 0x{switches.toString(16).toUpperCase().padStart(Math.ceil(bits / 4), '0')}
        </span>
      </div>
      <div className="home__board-cols">
        {columns.map((bit) => (
          <div className="home__board-col" key={bit}>
            <span className={ledOn(bit) ? 'home__led is-on' : 'home__led'} />
            <button
              type="button"
              className="home__sw"
              aria-label={`SW${bit}`}
              aria-pressed={(switches & (1 << bit)) !== 0}
              onClick={() => setSwitches((value) => value ^ (1 << bit))}
            />
            <span className="home__board-bit">{bit}</span>
          </div>
        ))}
      </div>
      <p className="home__board-hint">
        Flip a switch: line {ledLine}, LED &lt;= SW, is the whole of this strip. The workbench
        runs it for real.
      </p>
    </div>
  );
}

/** The window in the hero: the starter file, then the board it drives. */
function StarterWindow() {
  const { fileName, lines, ledLine, switches, leds } = starterPreview();
  return (
    <div className="home__window">
      <div className="home__window-bar">
        <span className="home__window-file">{fileName}</span>
        <span className="home__window-meta">VHDL &middot; Nexys A7</span>
      </div>
      <div className="home__code" role="img" aria-label="The starter VHDL design">
        {lines.map((line) => (
          <CodeLine line={line} live={line.number === ledLine} key={line.number} />
        ))}
      </div>
      <BoardDemo bits={switches} leds={leds} ledLine={ledLine} />
    </div>
  );
}

function TopBar() {
  return (
    <header className="home__top">
      <div className="home__wrap home__top-inner">
        <a className="home__brand" href="#top">
          <img className="home__logo" src={WORDMARK_DATA_URI} alt="" aria-hidden="true" />
          <span className="home__name">{APP_NAME}</span>
        </a>
        <nav className="home__nav" aria-label="Sections">
          <a href="#flow">Flow</a>
          <a href="#bab">Bab</a>
          <ExternalLink href={LAB_URL}>Lab site</ExternalLink>
        </nav>
      </div>
    </header>
  );
}

function Hero() {
  return (
    <section className="home__hero">
      <div className="home__wrap home__hero-inner">
        <div className="home__pitch">
          <p className="home__eyebrow">Virtual FPGA Lab &middot; ACSL</p>
          <h1 className="home__headline">{APP_TAGLINE}</h1>
          <p className="home__lead">
            The lab&rsquo;s own workbench in the browser: write the design, watch the errors appear
            as you type, simulate it, and drive the board from the run.
          </p>
          <div className="home__actions">
            <a className="home__btn home__btn--primary" href={WORKBENCH_HREF}>
              Open the workbench
            </a>
            <a className="home__btn" href="#bab">
              Browse the {CHAPTERS.length} chapters
            </a>
          </div>
          <p className="home__note">
            Simulation runs on this computer&rsquo;s backend (<code>server</code>). Without it the
            editor and the board still open, but nothing simulates.
          </p>
        </div>
        <StarterWindow />
      </div>
    </section>
  );
}

/** The editor marking `unsigned` as undeclared, and the fix it offers. */
function QuickFixVisual() {
  return (
    <div className="home__viz" aria-hidden="true">
      <div>
        <span className="home__tok-keyword">library</span> ieee;
      </div>
      <div>
        <span className="home__tok-keyword">use</span> ieee.std_logic_1164.<span className="home__tok-keyword">all</span>;
      </div>
      <div>
        <span className="home__tok-keyword">signal</span> cnt : <span className="home__viz-error">unsigned</span>(
        <span className="home__tok-number">3</span> <span className="home__tok-keyword">downto</span>{' '}
        <span className="home__tok-number">0</span>);
      </div>
      <div className="home__viz-fix">
        <em>Quick Fix</em>add use ieee.numeric_std.all;
      </div>
    </div>
  );
}

/** Three signals from a run: a clock, a switch, and the LED that follows it. */
function WaveformVisual() {
  return (
    <div className="home__viz home__viz--center" aria-hidden="true">
      <svg className="home__wave" viewBox="0 0 330 150" focusable="false">
        <g className="home__wave-names" fontSize="11">
          <text x="0" y="33">
            CLK
          </text>
          <text x="0" y="81">
            SW(0)
          </text>
          <text x="0" y="129">
            LED(0)
          </text>
        </g>
        <g transform="translate(54,0)" fill="none" strokeWidth="1.8">
          <path className="home__wave-cursor" strokeDasharray="3 4" d="M70 4v142M200 4v142" />
          <path
            className="home__wave-clock"
            d="M0 38 h15 v-20 h15 v20 h15 v-20 h15 v20 h15 v-20 h15 v20 h15 v-20 h15 v20 h15 v-20 h15 v20 h15 v-20 h15 v20 h15 v-20 h15 v20 h15 v-20 h15 v20"
          />
          <path className="home__wave-switch" d="M0 86 h70 v-20 h130 v20 h70" />
          <path className="home__wave-led" d="M0 134 h70 v-20 h130 v20 h70" />
        </g>
      </svg>
    </div>
  );
}

/** The seven-segment display, showing the `A5` the multiplexed digits drive. */
function SevenSegmentVisual() {
  // a..g of one digit, at its own place in the viewBox; `true` where the digit lights it.
  const segments: readonly (readonly [number, number, number, number, boolean])[] = [
    [10, 2, 40, 8, true],
    [50, 12, 8, 36, true],
    [50, 56, 8, 36, true],
    [10, 94, 40, 8, false],
    [2, 56, 8, 36, true],
    [2, 12, 8, 36, true],
    [10, 48, 40, 8, true],
  ];
  const digit = (x: number, on: readonly boolean[]) => (
    <g transform={`translate(${x},8)`}>
      {segments.map(([sx, sy, sw, sh], index) => (
        <rect
          className={on[index] ? 'home__seg is-on' : 'home__seg'}
          x={sx}
          y={sy}
          width={sw}
          height={sh}
          rx="3"
          key={index}
        />
      ))}
    </g>
  );
  return (
    <div className="home__viz home__viz--center" aria-hidden="true">
      <svg viewBox="0 0 220 120" height="100%">
        {digit(32, [true, true, true, false, true, true, true])}
        {digit(126, [true, false, true, true, false, true, true])}
      </svg>
    </div>
  );
}

function Features() {
  return (
    <section className="home__features" aria-label="What the workbench does">
      <div className="home__wrap">
        <h2 className="home__h2">What the workbench does</h2>
        <div className="home__feat-grid">
          {FEATURES.map((feature) => {
            const Visual = feature.visual;
            return (
              <article className="home__feat" key={feature.title}>
                <Visual />
                <h3 className="home__feat-title">{feature.title}</h3>
                <p className="home__feat-body">{feature.body}</p>
              </article>
            );
          })}
        </div>
      </div>
    </section>
  );
}

function Flow() {
  return (
    <section className="home__flow" id="flow">
      <div className="home__wrap">
        <div className="home__section-head">
          <h2 className="home__h2">The Flow Navigator, in the order the workbench runs it</h2>
          <span className="home__count">{FLOW_STEPS.length} steps</span>
        </div>
        <ol className="home__steps">
          {FLOW_STEPS.map((step, index) => (
            <li className="home__step" key={step}>
              <span className="home__step-num">{String(index + 1).padStart(2, '0')}</span>
              <span className="home__step-name">{STEP_LABEL[step]}</span>
              <span className="home__step-note">{STEP_NOTE[step]}</span>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

function Course() {
  return (
    <section className="home__course" id="bab">
      <div className="home__wrap home__course-inner">
        <div className="home__course-lead">
          <h2 className="home__h2 home__h2--large">Seven chapters, from the first entity to an ALU</h2>
          <span className="home__count">Bab 1&ndash;{CHAPTERS.length}</span>
        </div>
        <ol className="home__chapters">
          {CHAPTERS.map(([label, subject]) => (
            <li className="home__chapter" key={label}>
              <span className="home__chapter-num">{label}</span>
              <span className="home__chapter-name">{subject}</span>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

function Footer() {
  return (
    <footer className="home__footer">
      <div className="home__wrap home__footer-inner">
        <span>GPL-2.0, a fork of HDLBoard.</span>
        <ExternalLink href={ISSUES_URL}>Report an issue</ExternalLink>
      </div>
    </footer>
  );
}

/**
 * The page the app opens on: what the lab is, and the one way in. It is
 * deliberately a page and not a dialog over the workbench - a modal would
 * still build the editor, the socket and the board behind it before the
 * student has asked for any of that.
 */
export function LandingPage() {
  return (
    <div className="home" id="top">
      <TopBar />
      <main className="home__main">
        <Hero />
        <Flow />
        <Features />
        <Course />
      </main>
      <Footer />
    </div>
  );
}
