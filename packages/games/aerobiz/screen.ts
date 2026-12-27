// Aerobiz's screen as plain text, read from the video chip's memory while the game runs: no pictures.
// The game writes on plane A with two fonts at fixed tile numbers (measured on the running game): the
// small one is one tile a letter, tile = character code + $478; the tall one is two tiles a letter, the
// top tile = 2 x character code + $4B9 and the one below it that plus one. Pure.

import type { Genesis } from "../../machine/src/genesis.ts";
import type { GameWatch, WatchFeed } from "../../machine/src/game.ts";
import type { HookEvent } from "../../companion-kit/src/memory/source.ts";

/** The parts of the video chip this reads (the machine's `vdp`). */
export interface VideoMemory {
  reg: ArrayLike<number>;
  vram: ArrayLike<number>;
}
export interface ScreenText {
  /** The 28 rows of small letters and of tall ones (a tall letter stands on its upper row). */
  small: string[];
  tall: string[];
}

const PLANE_CELLS = [32, 64, 32, 128];
const SMALL = 0x478;
const TALL = 0x4b9;
const printable = (c: number) => c > 0x20 && c < 0x7f;

export function readScreen(v: VideoMemory): ScreenText {
  const width = PLANE_CELLS[v.reg[16]! & 3]!;
  const base = (v.reg[2]! & 0x38) << 10;
  const tile = (x: number, y: number) => {
    const a = (base + (y * width + x) * 2) & 0xffff;
    return ((v.vram[a]! << 8) | v.vram[a + 1]!) & 0x7ff;
  };
  const small: string[] = [];
  const tall: string[] = [];
  for (let y = 0; y < 28; y++) {
    let s = "";
    let t = "";
    for (let x = 0; x < 32; x++) {
      const n = tile(x, y);
      s += printable(n - SMALL) ? String.fromCharCode(n - SMALL) : " ";
      const c = (n - TALL) / 2;
      t += y < 27 && Number.isInteger(c) && printable(c) && tile(x, y + 1) === n + 1 ? String.fromCharCode(c) : " ";
    }
    small.push(s.trimEnd());
    tall.push(t.trimEnd());
  }
  return { small, tall };
}

export const SCREEN_EVENT = "aerobiz_screen";
/** Frames between looks. */
const EVERY = 10;

/** The rows of the message window, where the game types its lines letter by letter. */
const TYPED: [number, number] = [19, 24];

/**
 * What can be read of a screen seen at two looks: null while a figure or a page is changing; a line
 * the game is still typing is left empty, so that the rest need not wait for the end of a message.
 */
export function settled(before: ScreenText, now: ScreenText): ScreenText | null {
  if (now.tall.some((s, y) => s !== before.tall[y])) return null;
  const small: string[] = [];
  for (const [y, s] of now.small.entries()) {
    const old = before.small[y] ?? "";
    if (s === old) small.push(s);
    else if (y >= TYPED[0] && y <= TYPED[1] && s.startsWith(old)) small.push("");
    else return null;
  }
  return { small, tall: now.tall };
}

/** `GameModule.watch` part: sends the words on the screen once they have held still for two looks. */
export function screenWatch(machine: Genesis, sink: WatchFeed): GameWatch {
  let frames = 0;
  let last: ScreenText | null = null;
  let sent = "";
  return {
    afterFrame() {
      if (++frames % EVERY) return;
      const now = readScreen(machine.vdp);
      const seen = last && settled(last, now);
      last = now;
      if (!seen) return;
      const fields = { small: seen.small.join("\n"), tall: seen.tall.join("\n") };
      const key = `${fields.small}\f${fields.tall}`;
      if (key === sent) return;
      sent = key;
      sink.push(SCREEN_EVENT, fields);
    },
    reset() {
      last = null;
      sent = "";
    },
  };
}

export function screenFromEvent(ev: HookEvent): ScreenText | null {
  if (ev.kind !== SCREEN_EVENT) return null;
  return { small: (ev.fields.small ?? "").split("\n"), tall: (ev.fields.tall ?? "").split("\n") };
}
