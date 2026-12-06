// SPDX-License-Identifier: GPL-2.0-only
// Copyright (C) 2026 Rune Langøy

import { BUILT_IN_CATALOG, LAB_BOARD_ID, findBoard } from '../../boards/boardCatalog';
import { boardTopName, generateBoardTop, starterTopFileName } from '../../boards/boardTop';
import { WORKBENCH_HREF } from '../../routes';
import { ExternalLink } from '../workbench/ExternalLink';
import { LOGO_DATA_URI } from '../workbench/logo';
import { APP_NAME, APP_TAGLINE, ISSUES_URL, LAB_URL } from '../workbench/project';
import { tokenizeVhdlLine, type TokenType } from '../workbench/vhdlHighlight';
import './LandingPage.css';

/** How many lines of the starter file the card shows before it fades out. */
const PREVIEW_LINES = 10;

/**
 * The starter file the app itself writes for the lab board, comment lines left
 * out and cut to a card's height: the page shows the real thing (`boardTop.ts`)
 * rather than a hand-copied snippet that could drift from what a student gets.
 */
function starterPreview(): { fileName: string; lines: string[] } {
  const { board } = findBoard(BUILT_IN_CATALOG, LAB_BOARD_ID);
  const text = generateBoardTop(board, 'vhdl', boardTopName(board));
  const lines = text.split('\n').filter((line) => line.trim() !== '' && !line.trimStart().startsWith('--'));
  return { fileName: starterTopFileName(board, 'vhdl'), lines: lines.slice(0, PREVIEW_LINES) };
}

/** The three things a student meets on their first day: the language, the simulator, the board. */
const FEATURES = [
  {
    title: 'VHDL and Verilog',
    body: 'Write a design and its testbench, or paste what the handout gives you. The editor marks a structural mistake and an undeclared name while you type, and Quick Fix adds the use clause you forgot.',
  },
  {
    title: 'A real simulator',
    body: 'GHDL compiles and runs the VHDL, Icarus Verilog the Verilog. The console shows the tools\u2019 own messages, and the waveform is recorded from the run rather than drawn from the source.',
  },
  {
    title: 'The board on screen',
    body: 'The Nexys A7\u2019s switches, LEDs, seven-segment display and buttons follow the simulation, never a click in the app, so a wrong reading is as visible as it is on the bench.',
  },
];

/** The Vivado-style flow the workbench's Flow Navigator walks (PRD.md § 7.2). */
const FLOW = [
  { step: 'RTL Analysis', note: 'The elaborated design' },
  { step: 'Synthesis', note: 'Logic from the source' },
  { step: 'I/O Planning', note: 'Ports onto pins' },
  { step: 'Implementation', note: 'Placed and routed' },
  { step: 'Program Device', note: 'The board comes alive' },
];

/** The course the lab hands out (PRD.md § 3.1). */
const CHAPTERS = [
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
 * among them: the preview leaves the file's comment lines out, so the card
 * shows the shape of the design rather than its prose.
 */
const TOKEN_CLASS: Partial<Record<TokenType, string>> = {
  keyword: 'home__code-keyword',
  type: 'home__code-type',
  number: 'home__code-number',
  string: 'home__code-string',
};

function CodeLine({ line }: { line: string }) {
  return (
    <span className="home__code-line">
      {tokenizeVhdlLine(line).map((token, index) => (
        <span className={TOKEN_CLASS[token.type]} key={index}>
          {token.text}
        </span>
      ))}
    </span>
  );
}

/** The card in the hero: the starter file as the app writes it. */
function StarterCard() {
  const { fileName, lines } = starterPreview();
  return (
    <figure className="home__card">
      <figcaption className="home__card-tab">{fileName}</figcaption>
      <pre className="home__code">
        <code>
          {lines.map((line, index) => (
            <CodeLine line={line} key={index} />
          ))}
        </code>
      </pre>
      <p className="home__card-caption">
        The starter file the app writes for the Nexys A7: every pin of the board, ready for the
        design.
      </p>
    </figure>
  );
}

function BrandBand() {
  return (
    <header className="home__band">
      <img className="home__logo" src={LOGO_DATA_URI} alt="" aria-hidden="true" />
      <span className="home__name">{APP_NAME}</span>
    </header>
  );
}

function Hero() {
  return (
    <section className="home__hero">
      <div className="home__pitch">
        <p className="home__eyebrow">Virtual FPGA Lab &middot; ACSL</p>
        <h1 className="home__headline">{APP_TAGLINE}</h1>
        <p className="home__lead">
          The lab&rsquo;s own workbench in the browser: write the design, watch the errors appear as
          you type, simulate it, and drive the board from the run.
        </p>
        <div className="home__actions">
          <a className="home__cta" href={WORKBENCH_HREF}>
            Open the workbench
          </a>
          <ExternalLink className="home__link" href={LAB_URL}>
            Lab site
          </ExternalLink>
        </div>
        <p className="home__note">
          Simulation runs on this computer&rsquo;s backend (<code>server</code>). Without it the
          editor and the board still open, but nothing simulates.
        </p>
      </div>
      <StarterCard />
    </section>
  );
}

function Flow() {
  return (
    <section className="home__flow" aria-label="The design flow">
      <h2 className="home__section-title">One flow, the way Vivado lays it out</h2>
      <ol className="home__steps">
        {FLOW.map((item, index) => (
          <li className="home__step" key={item.step}>
            <span className="home__step-number" aria-hidden="true">
              {index + 1}
            </span>
            <span className="home__step-name">{item.step}</span>
            <span className="home__step-note">{item.note}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

function Features() {
  return (
    <section className="home__features" aria-label="What the workbench does">
      {FEATURES.map((feature) => (
        <article className="home__feature" key={feature.title}>
          <h3 className="home__feature-title">{feature.title}</h3>
          <p className="home__feature-body">{feature.body}</p>
        </article>
      ))}
    </section>
  );
}

function Chapters() {
  return (
    <section className="home__chapters" aria-label="The course">
      <h2 className="home__section-title">Seven chapters, from the first entity to an ALU</h2>
      <ul className="home__chips">
        {CHAPTERS.map(([label, subject]) => (
          <li className="home__chip" key={label}>
            <span className="home__chip-label">{label}</span>
            <span className="home__chip-subject">{subject}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Footer() {
  return (
    <footer className="home__footer">
      <span>GPL-2.0, a fork of HDLBoard.</span>
      <ExternalLink href={ISSUES_URL}>Report an issue</ExternalLink>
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
    <div className="home">
      <BrandBand />
      <main className="home__main">
        <Hero />
        <Flow />
        <Features />
        <Chapters />
      </main>
      <Footer />
    </div>
  );
}
