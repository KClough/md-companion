// The test report: a small plain-text record of a session that the player can save from the menu
// (Advanced > Test report) and hand to whoever is looking into a problem, in place of describing
// what was seen. Plain logic, tested in Node (test/report.test.ts); player.ts feeds it and saves
// the text.
//
// It is kept in memory only, and nothing is written anywhere until the player saves it. It holds
// no ROM bytes, no save contents and no folder paths (a path in a log line keeps only its file
// name). Its cost: one call a second (`second`), a line per event, nothing per frame.

import { LONG_GAP_MS, perSecond } from "./speed.ts";
import type { Pictures } from "./speed.ts";

/** At most this many events are kept; the oldest go first, and are counted. */
export const MAX_EVENTS = 200;
/** At most this many (game, view, zoom, picture size) buckets; seconds past that are counted under "other". */
export const MAX_BUCKETS = 40;
/** At most this many marks keep their seconds; later ones are only counted (and still listed as events). */
export const MAX_MARKS = 10;
/** Seconds of history a mark copies: a person presses it a second or two after seeing the fault. */
export const MARK_SECONDS = 15;
/** Lines of the page's own log at the end of the report. */
export const LOG_LINES = 100;
/** The whole report, in characters. */
export const MAX_REPORT = 32 * 1024;
/** The renderer is timed on one frame in this many, so timing it costs next to nothing. */
export const RENDER_SAMPLE_EVERY = 30;
/** The GPU is waited for on one frame in this many. Seldom, as the whole wait falls in that one frame. */
export const WAIT_SAMPLE_EVERY = 600;

/** What the player measured over one second of play. */
export interface SecondSample {
  game: string;
  view: string;
  zoom: string;
  /** The picture the renderer made, "W x H" game pixels. */
  size: string;
  /** Frames the game ran in that second. */
  frames: number;
  /** Milliseconds of running the machine (with its renderer) in that second. */
  workMs: number;
  /** Milliseconds of handing pictures to the screen, and how many were handed. */
  drawMs: number;
  draws: number;
  /** Milliseconds the renderer alone took on the frames that were timed, and how many were. */
  renderMs: number;
  renderFrames: number;
  /** The slowest frame of the second, work and drawing (ms). */
  worstMs: number;
  /** The game's frame number at the end of the second. */
  frame: number;
  /** Where the game was, as the page can tell cheaply (scene, scroll values); "" if nothing. */
  place: string;
  /** Pictures shown, held and skipped in that second, and its real length. */
  pictures: Pictures;
  /** The Even scrolling setting: seconds with it and without it go to separate buckets. */
  even: boolean;
  /** True when the game stood still for part of the second (paused, menu, hidden page): not counted as slow. */
  stood: boolean;
}

interface Bucket {
  key: string;
  seconds: number;
  frames: number;
  /** The lowest rate in one counted second, in whole frames. */
  worstFps: number;
  workMs: number;
  drawMs: number;
  draws: number;
  renderMs: number;
  renderFrames: number;
  worstMs: number;
  pictures: Pictures;
}

interface Mark {
  n: number;
  at: number;
  frame: number;
  settings: string;
  seconds: string[];
}

/** One error as one line: its message's first line and the first line of its stack that is not the message. */
export function errorLine(message: string, stack?: string | null): string {
  const first = String(message ?? "")
    .split(/\r?\n/)[0]
    .trim();
  let where = "";
  if (stack) {
    for (const raw of String(stack).split(/\r?\n/)) {
      const line = raw.trim();
      if (line && line !== first && !line.endsWith(first) && /^at |@|:\d+/.test(line)) {
        where = line;
        break;
      }
    }
  }
  return clip(scrubPaths(where ? `${first} | ${where}` : first), 240);
}

/**
 * A line without folder names: a path is cut down to its file name, and to nothing where its end is not
 * plainly a file (a folder may be named after a person). A path may hold spaces, so everything up to the
 * last slash before a `"`, `|`, `<`, `>` or the line's end goes with it: too much rather than too little.
 * Web addresses and this app's own `/save/...` ones stay.
 */
export function scrubPaths(line: string): string {
  return line.replace(FOLDER_PATH, (all, lead: string, path: string) => {
    if (APP_ADDRESS.test(path)) return all;
    const [, name = "", rest] =
      /^.*[\\/]([^\s\\/'()]+\.(?:[cm]?js|ts|json|html|css|png|bin|cfg|txt|log|md|gen|smd|sgd|68k|zip|7z|exe)(?![A-Za-z0-9]))?(.*)$/i.exec(
        path,
      )!;
    return `${lead}…${name ? `/${name}${scrubPaths(rest)}` : /\s*$/.exec(path)![0]}`;
  });
}

// A drive letter, a network share, file://, or a slash that starts a word.
const FOLDER_PATH = /(^|[^A-Za-z0-9/\\.…])((?:file:\/\/|[A-Za-z]:[\\/]|\\\\[^\s\\]|\/[^\s/])[^"|<>\r\n]*)/g;
const APP_ADDRESS = /^\/(?:log|rom|save(?:\/[a-z]+\d*)?|companion\/[a-z]+)(?:[\s,)][^\\/]*)?$/;
const clip = (text: string, most: number): string => (text.length > most ? `${text.slice(0, most - 1)}…` : text);
const fixed = (n: number, places = 2): string => (Number.isFinite(n) ? n.toFixed(places) : "-");

/** "+12.3s" from the report's start. */
function offset(ms: number): string {
  return `+${(Math.max(0, ms) / 1000).toFixed(1)}s`;
}

/** A file name for the saved report: md-companion-report-YYYYMMDD-HHMM.txt, in local time. */
export function reportFileName(when: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `md-companion-report-${when.getFullYear()}${p(when.getMonth() + 1)}${p(when.getDate())}-${p(when.getHours())}${p(when.getMinutes())}.txt`;
}

export class TestReport {
  private readonly started: number;
  private readonly now: () => number;
  private header: [string, string][] = [];
  private events: string[] = [];
  private eventsDropped = 0;
  private buckets = new Map<string, Bucket>();
  private other: Bucket | null = null;
  private marks: Mark[] = [];
  private marksDropped = 0;
  private markCount = 0;
  // The last MARK_SECONDS seconds, a fixed ring: one line of text each (made once a second).
  private ring: string[] = new Array(MARK_SECONDS).fill("");
  private ringAt = 0;
  private ringFilled = 0;

  /** `now` is a clock in milliseconds (performance.now in the page). */
  constructor(now: () => number = () => Date.now()) {
    this.now = now;
    this.started = now();
  }

  /** Sets one line of the header (kept in the order first set). */
  set(key: string, value: string): void {
    const at = this.header.findIndex((h) => h[0] === key);
    const text = clip(scrubPaths(String(value)), 300);
    if (at >= 0) this.header[at][1] = text;
    else this.header.push([key, text]);
  }

  /** One line in the events, with its time from the start. */
  event(text: string): void {
    this.events.push(`${offset(this.now() - this.started)} ${clip(scrubPaths(text.replace(/\s*\r?\n\s*/g, " ")), 300)}`);
    if (this.events.length > MAX_EVENTS) {
      this.events.shift();
      this.eventsDropped++;
    }
  }

  /** An uncaught error or a rejected promise: message and first stack line. */
  error(kind: string, message: string, stack?: string | null): void {
    this.event(`${kind}: ${errorLine(message, stack)}`);
  }

  /** One second of play: added to its bucket, and to the ring that marks copy. */
  second(s: SecondSample): void {
    const perFrame = s.frames ? (s.workMs + s.drawMs) / s.frames : 0;
    const p = s.pictures;
    // Around a pause the count covers only part of the second, so the number of frames is given as it is.
    const fps = s.stood ? s.frames : Math.round(perSecond(s.frames, p.lengthMs));
    const line = `f${s.frame} ${fps} fps, held ${p.held}, skipped ${p.skipped} + ${p.skippedLong}, longest gap ${fixed(p.longestGap, 0)} ms, mean ${fixed(perFrame)} ms, worst ${fixed(s.worstMs)} ms${s.stood ? " (stood still part of it)" : ""} | ${s.view} ${s.zoom} ${s.size}${s.place ? ` | ${s.place}` : ""}`;
    this.ring[this.ringAt] = line;
    this.ringAt = (this.ringAt + 1) % MARK_SECONDS;
    if (this.ringFilled < MARK_SECONDS) this.ringFilled++;
    if (s.stood || s.frames === 0) return; // a paused or hidden second says nothing of speed
    const key = `${s.game} | ${s.view} | zoom ${s.zoom} | ${s.size}${s.even ? " | even scrolling" : ""}`;
    let b = this.buckets.get(key);
    if (!b) {
      if (this.buckets.size >= MAX_BUCKETS) b = this.other ??= TestReport.bucket("(other buckets)");
      else {
        b = TestReport.bucket(key);
        this.buckets.set(key, b);
      }
    }
    b.seconds++;
    b.frames += s.frames;
    b.worstFps = Math.min(b.worstFps, fps);
    b.workMs += s.workMs;
    b.drawMs += s.drawMs;
    b.draws += s.draws;
    b.renderMs += s.renderMs;
    b.renderFrames += s.renderFrames;
    b.worstMs = Math.max(b.worstMs, s.worstMs);
    b.pictures.lengthMs += p.lengthMs;
    b.pictures.ticks += p.ticks;
    b.pictures.shown += p.shown;
    b.pictures.held += p.held;
    b.pictures.skipped += p.skipped;
    b.pictures.skippedLong += p.skippedLong;
    b.pictures.longestGap = Math.max(b.pictures.longestGap, p.longestGap);
  }

  private static bucket(key: string): Bucket {
    const pictures = { lengthMs: 0, ticks: 0, game: 0, shown: 0, held: 0, skipped: 0, skippedLong: 0, longestGap: 0 };
    return {
      key,
      seconds: 0,
      frames: 0,
      worstFps: Infinity,
      workMs: 0,
      drawMs: 0,
      draws: 0,
      renderMs: 0,
      renderFrames: 0,
      worstMs: 0,
      pictures,
    };
  }

  /**
   * "Mark this moment": an event, and (for the first MAX_MARKS) a copy of the last MARK_SECONDS
   * seconds with the settings in force. Returns the mark's number.
   */
  mark(frame: number, settings: string): number {
    const n = ++this.markCount;
    if (this.marks.length < MAX_MARKS) {
      const seconds: string[] = [];
      for (let i = 0; i < this.ringFilled; i++) seconds.push(this.ring[(this.ringAt - this.ringFilled + i + MARK_SECONDS) % MARK_SECONDS]);
      this.marks.push({ n, at: this.now() - this.started, frame, settings: clip(settings, 600), seconds });
      this.event(`MARK ${n} at frame ${frame}`);
    } else {
      this.marksDropped++;
      this.event(`MARK ${n} at frame ${frame} (its seconds not kept: ${MAX_MARKS} marks already)`);
    }
    return n;
  }

  get marksMade(): number {
    return this.markCount;
  }

  /** The report as text, sections in a fixed order, at most MAX_REPORT characters. */
  text(log: readonly string[], when: Date = new Date()): string {
    let logCount = Math.min(LOG_LINES, log.length);
    let eventCount = this.events.length;
    for (;;) {
      const out = this.compose(log.slice(log.length - logCount), eventCount, when);
      if (out.length <= MAX_REPORT) return out;
      if (logCount > 0) logCount = Math.max(0, logCount - 20);
      else if (eventCount > 0) eventCount = Math.max(0, eventCount - 20);
      else return `${out.slice(0, MAX_REPORT - 40)}\n[report cut at ${MAX_REPORT} characters]\n`;
    }
  }

  private compose(log: readonly string[], eventCount: number, when: Date): string {
    const lines: string[] = [];
    lines.push(
      "MD COMPANION TEST REPORT",
      // The clock's time without its zone, which would tell where the player lives.
      `Saved: ${new Date(when.getTime() - when.getTimezoneOffset() * 60_000).toISOString().slice(0, 19).replace("T", " ")}`,
      `Covers: ${fixed((this.now() - this.started) / 1000, 0)} s since the page started`,
      "",
    );
    lines.push("== Setup");
    for (const [k, v] of this.header) lines.push(`${k}: ${v}`);
    lines.push("");
    lines.push("== Speed by setting (counted seconds only: not paused, not in the menu, page visible)");
    lines.push(
      "seconds | fps mean / worst second | ms per frame: machine+renderer, presenting, renderer alone (sampled) | slowest frame ms | game | view | zoom | picture",
    );
    const all = [...this.buckets.values(), ...(this.other ? [this.other] : [])];
    if (!all.length) lines.push("(no counted seconds yet)");
    for (const b of all) {
      const fps = perSecond(b.frames, b.pictures.lengthMs);
      const work = b.frames ? b.workMs / b.frames : 0;
      const draw = b.draws ? b.drawMs / b.draws : 0;
      const rend = b.renderFrames ? fixed(b.renderMs / b.renderFrames) : "-";
      lines.push(
        `${b.seconds} | ${fixed(fps, 1)} / ${b.worstFps === Infinity ? "-" : b.worstFps} | ${fixed(work)}, ${fixed(draw)}, ${rend} | ${fixed(b.worstMs, 1)} | ${b.key}`,
      );
    }
    lines.push("");
    lines.push("== Pictures by setting (a row for each row above, in the same order)");
    lines.push("Held and skipped are normal for a 50 Hz game or a screen above 60 Hz.");
    lines.push(
      `refreshes a second | shown a second | held | skipped: at an ordinary refresh, after a gap of ${LONG_GAP_MS} ms or more | longest gap ms`,
    );
    if (!all.length) lines.push("(no counted seconds yet)");
    for (const { pictures: p } of all) {
      lines.push(
        `${fixed(perSecond(p.ticks, p.lengthMs), 1)} | ${fixed(perSecond(p.shown, p.lengthMs), 1)} | ${p.held} | ${p.skipped}, ${p.skippedLong} | ${fixed(p.longestGap, 0)}`,
      );
    }
    lines.push("");
    lines.push(`== Marks (${this.markCount} made${this.marksDropped ? `, ${this.marksDropped} without their seconds` : ""})`);
    if (!this.marks.length) lines.push("(none)");
    for (const m of this.marks) {
      lines.push(
        `MARK ${m.n} ${offset(m.at)} frame ${m.frame}`,
        `  settings: ${m.settings}`,
        `  the ${m.seconds.length} seconds before it, oldest first:`,
      );
      for (const s of m.seconds) lines.push(`  ${s}`);
    }
    lines.push("");
    const shownEvents = this.events.slice(this.events.length - eventCount);
    const droppedEvents = this.eventsDropped + (this.events.length - eventCount);
    lines.push(`== Events (${shownEvents.length}${droppedEvents ? `, ${droppedEvents} older dropped` : ""})`);
    lines.push(...shownEvents);
    lines.push("");
    lines.push(`== Page log (last ${log.length} lines)`);
    for (const line of log) lines.push(clip(scrubPaths(line), 300));
    lines.push("");
    return lines.join("\n");
  }
}

/** What the Android app's bridge may offer for the report ; every part optional. */
export interface ReportBridge {
  saveTextFile?(name: string, text: string): void;
  appVersion?(): string;
  secondScreenStatus?(): string;
}

/** The app's bridge on this page, if any (packages/standalone/android.ts names it). */
export function reportBridge(scope: object = globalThis, name = "megadriveApp"): ReportBridge | null {
  const app = (scope as Record<string, unknown>)[name];
  return app && typeof app === "object" ? (app as ReportBridge) : null;
}
