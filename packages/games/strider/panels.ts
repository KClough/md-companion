// The part of the stage being played as one picture, the counters, and what the pages tell: the
// things lying about, the guardians on the screen, the sword and the robots (parts.ts).
import type { Genesis } from "../../machine/src/genesis.ts";
import type { GameWatch, WatchFeed } from "../../machine/src/game.ts";
import type { PageObserver, PanelStore } from "../../companion-kit/src/pagepanels.ts";
import type { HookEvent } from "../../companion-kit/src/memory/source.ts";
import {
  cramBrightnessSum,
  cramPaletteRgb,
  ART_STORE_KEY,
  ART_SCENE_EVENT,
  artMapWatch,
  artPictureFromEvent,
  bytesToBase64,
  rememberArtPicture,
} from "../shared/artmap.ts";
import { u16 } from "../shared/bytes.ts";
import { gameStyleFromEvent, type GameStyleView } from "../shared/gamestyle.ts";
import { CAMERA_X, CAMERA_Y, playLayout, inPlay, mapEntry } from "./wideview.ts";
import { artWaits, banksReady, belongs, gear, guardians, PARTS, picture, place, type Place, THING, things } from "./parts.ts";

const COUNTERS = "strider_counters";
const PICTURES = "strider_things";

// Read the actual counters. The timer in RAM counts frames and can cross
// a second boundary before the displayed number changes.
export function counters(m: Genesis) {
  const { reg, vram } = m.vdp;
  const row = ((reg[3] & 0x3c) << 10) + 128;
  const tile = (x: number) => u16(vram, row + x * 2) & 0x7ff;
  if (tile(24) !== 0x68b || tile(14) !== 0x698) return null;
  function digits(from: number, to: number) {
    let text = "";
    for (let x = from; x <= to; x++) {
      const t = tile(x);
      if (t === 0x6ff && !text) continue;
      if (t < 0x680 || t > 0x689) return "";
      text += String(t - 0x680);
    }
    return text;
  }
  const score = digits(7, 12),
    minutes = digits(23, 23),
    seconds = digits(25, 26),
    spare = digits(16, 16);
  return score && minutes && seconds.length === 2 && spare ? { score, time: minutes + ":" + seconds, spare } : null;
}
const count = (banks: number) => (banks & 1) + (banks >> 1);
export function watch(m: Genesis, sink: WatchFeed): GameWatch {
  const nowhere: Place = { stage: 0, part: 0, left: 0, top: 0, width: 0, height: 0, key: "" };
  let at = nowhere;
  /** The banks that held the part's land at best: the game fills them with the next part's before this one ends. */
  let banks = 0;
  /** A tile with nothing in it, for what is not the part's. */
  let blank = 0;
  const map = artMapWatch({
    areaSize: () => [at.width, at.height],
    areaKey: (_rom, r) => {
      const next = place(r) ?? nowhere;
      const ready = banksReady(r);
      if (next.key !== at.key || count(ready) > count(banks)) banks = ready;
      at = next;
      return `${at.key}/${banks}`;
    },
    inPlay: (machine) => playLayout(machine) && at.key !== "",
    // On the first roof colours 60 to 62 pulse even while standing still, on the ship of 2-7 two of
    // the third line. The first two lines follow fades without that flicker.
    settleSum: (cram) => cramBrightnessSum(cram) - cramBrightnessSum(cram, 32),
    prepare: (machine) => {
      if (!inPlay(machine) || artWaits(machine.ram) || banksReady(machine.ram) !== banks) return false;
      blank = blankTile(machine.vdp.vram);
      return true;
    },
    cell: (_rom, r, _layer, x, y) =>
      belongs(r, at.left + x * 8, at.top + y * 8, banks) ? mapEntry(m, 0, x + (at.left >> 3), y + (at.top >> 3)) : blank,
  })(m, sink);
  let previous = "";
  let pictured = "";
  let calm = 0;
  return {
    reset() {
      previous = pictured = "";
      at = nowhere;
      banks = calm = 0;
      map.reset();
    },
    afterFrame() {
      map.afterFrame();
      // The pick-ups' pictures, once a part, when its art is in and its colours stand.
      calm = at.key && playLayout(m) && !artWaits(m.ram) ? calm + 1 : 0;
      if (calm > 60 && pictured !== at.key) {
        pictured = at.key;
        sink.push(PICTURES, thingPictures(m));
      }
      const values = playLayout(m) ? counters(m) : null;
      const stamp = values ? values.score + "/" + values.time + "/" + values.spare : "";
      if (stamp !== previous) {
        previous = stamp;
        sink.push(COUNTERS, values ?? {});
      }
    },
  };
}
/** The first tile of 32 empty bytes, or the last tile when there is none. */
function blankTile(vram: Uint8Array): number {
  for (let t = 0; t < 0x7ff; t++) if (vram.subarray(t * 32, t * 32 + 32).every((b) => b === 0)) return t;
  return 0x7ff;
}
/** Each pick-up's picture as "width,height,colours of the dots" (three bytes a dot, black for none). */
function thingPictures(m: Genesis): Record<string, string> {
  const rgb = cramPaletteRgb(m.vdp.cram);
  const out: Record<string, string> = {};
  for (const kind of Object.values(THING)) {
    const p = picture(m.rom, m.vdp.vram, m.ram[0xfc0a]!, kind);
    if (!p) continue;
    const colours = new Uint8Array(p.dots.length * 3);
    for (const [i, c] of p.dots.entries()) if (c) for (let k = 0; k < 3; k++) colours[i * 3 + k] = Math.max(1, rgb[c * 3 + k]!);
    out[kind] = [p.width, p.height, bytesToBase64(colours)].join(",");
  }
  return out;
}
export function player(r: Uint8Array) {
  const at = place(r);
  if (!at) return null;
  const { left, top, key, stage, part: phase, width, height } = at;
  return {
    key,
    stage,
    phase,
    ...gear(r),
    x: u16(r, 0xa008) - left,
    y: u16(r, 0xa00c) - top,
    screenX: u16(r, CAMERA_X[0]) - left,
    screenY: u16(r, CAMERA_Y[0]) - top,
    /** Where the next part begins, on this part's map. */
    ways: PARTS[stage - 1]![phase]!.on.map(([to, x, y]) => ({ to, x: clamp(x - left, width), y: clamp(y - top, height) })),
    // The game keeps those of the part before and after as well: a cell or two over the edge is this one's.
    things: things(r)
      .map((t) => ({ ...t, x: t.x - left, y: t.y - top }))
      .filter((t) => t.x > -24 && t.y > -24 && t.x < width + 24 && t.y < height + 24)
      .map((t) => ({ ...t, x: clamp(t.x, width), y: clamp(t.y, height) })),
  };
}
const clamp = (v: number, size: number) => Math.max(0, Math.min(size, v));
type Status = NonNullable<ReturnType<typeof player>> &
  NonNullable<ReturnType<typeof counters>> & { guardians: ReturnType<typeof guardians> };
/** What the pages show only after a tap, each choice kept. */
export interface Shown {
  /** The way on, the pick-ups and the hidden ones on the map. */
  marks: boolean;
  /** How a guardian is beaten. */
  how: boolean;
}
const SHOWN_KEY = "strider-shown.bin";
export type StriderView = {
  status: Status | null;
  art: string;
  stored: boolean;
  gameStyle: GameStyleView | null;
  shown: Shown;
  pictures: Record<string, string>;
};

export async function observer(store: PanelStore, rom: Uint8Array): Promise<PageObserver<StriderView>> {
  let scene = "",
    built = "",
    art = "",
    stored = "";
  let stats: ReturnType<typeof counters> = null;
  let pos: ReturnType<typeof player> = null;
  let foes: ReturnType<typeof guardians> = [];
  let gameStyle: GameStyleView | null = null;
  let pictures: Record<string, string> = {};
  const kept = await store.get(SHOWN_KEY).catch(() => null);
  let shown: Shown = { marks: !!kept?.[0], how: !!kept?.[1] };
  // The picture's key ends with the banks it was made from; any of a part's pictures is that part's.
  const partOf = (key: string) => key.slice(0, key.lastIndexOf("/"));
  return {
    act(action) {
      const asked = action as Partial<Shown> | null;
      if (typeof asked?.marks !== "boolean" && typeof asked?.how !== "boolean") return;
      shown = { marks: asked.marks ?? shown.marks, how: asked.how ?? shown.how };
      void store.set(SHOWN_KEY, Uint8Array.of(Number(shown.marks), Number(shown.how))).catch(() => {});
    },
    take(_frame: number, ram: Uint8Array | null, events: HookEvent[]) {
      if (ram) {
        pos = player(ram);
        foes = pos ? guardians(ram, rom) : [];
      }
      for (const e of events) {
        gameStyle = gameStyleFromEvent(e) ?? gameStyle;
        if (e.kind === ART_SCENE_EVENT) scene = e.fields.on === "1" ? partOf(e.fields.key) : "";
        if (e.kind === PICTURES) pictures = { ...e.fields };
        if (e.kind === COUNTERS) {
          const { score, time, spare } = e.fields;
          stats = time ? { score, time, spare } : null;
        }
        const picture = artPictureFromEvent(e);
        if (!picture) continue;
        built = partOf(e.fields.areaKey);
        art = picture.key;
        rememberArtPicture(art, picture.bytes);
        void store
          .set(ART_STORE_KEY, picture.bytes)
          .then(() => {
            if (art === picture.key) stored = picture.key;
          })
          .catch(() => {});
      }
    },
    views() {
      const status = pos && stats && pos.key === scene && pos.max >= 1 && pos.max <= 5 ? { ...pos, ...stats, guardians: foes } : null;
      const key = status && scene === built ? art : "";
      return { status, art: key, stored: !!key && stored === key, gameStyle, shown, pictures };
    },
  };
}
