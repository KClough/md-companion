// Light Crusader's companion logic, shared by the Node host beside the game on the PC (host.ts)
// and the page host (companion/pagepanels.ts): work RAM in, jump, status and compare views out, with the
// look the watcher sends (gamestyle.ts) carried for the Game theme. Pure.

import type { PanelLogic, PanelSetup } from "../../companion-kit/src/pagepanels.ts";
import { u16, u32 } from "../shared/bytes.ts";
import { gameStyleFromEvent } from "../shared/gamestyle.ts";
import type { GameStyleView } from "../shared/gamestyle.ts";
import {
  GAME_STATE,
  HERO_X,
  HERO_Y,
  MAX_HP_TENS,
  OFF,
  QUIET,
  ROOM,
  roomMap,
  openingGoal,
  inPlay,
  readJump,
  readNames,
  readStatus,
} from "./panels.ts";
import type { Guide, LcViews } from "./panels.ts";
import { CastWatch, GainWatch, compareView, magicView, readCompareFacts } from "./compare.ts";
import { marksIn, readDungeon, visited } from "./dungeon.ts";
import { floorMap, placeOnFloor, readFloors } from "./floormap.ts";
import type { FloorMapView } from "./floormap.ts";
import { readStory, roomHelp } from "./story.ts";
import type { StoryView } from "./story.ts";
import { boxLook } from "./gamestyle.ts";
import { LANGUAGE, shownNames } from "./names.ts";

/** Kept between sessions: what the taps have opened, and the mixes cast so far, a bit each. */
const GUIDE_FILE = "guide.json";
const MIXES_FILE = "mixes.json";
const guideOf = (kept: unknown): Guide => {
  const from = (kept && typeof kept === "object" ? kept : {}) as Partial<Guide>;
  return { how: from.how === true, answer: from.answer === true, marks: from.marks === true, spells: from.spells === true };
};

export function openCompanion(setup: PanelSetup): PanelLogic<LcViews> {
  let guide = guideOf(setup.kept[GUIDE_FILE] ?? QUIET);
  let tried = typeof setup.kept[MIXES_FILE] === "number" ? setup.kept[MIXES_FILE] : 0;
  const castWatch = new CastWatch();
  const dungeon = readDungeon(setup.rom);
  // The story as it was last worked out, and all it hangs on: the room, the flags, the things carried.
  let story: StoryView | null = null;
  let storyKey = "";
  const storyNow = (ram: Uint8Array): StoryView | null => {
    if (!dungeon || !setup.rom) return null;
    const room = u16(ram, ROOM);
    const key = [
      room,
      language,
      ram[0xf040],
      ram.subarray(0xf100, 0xf140),
      ram.subarray(0xf180, 0xf1c0),
      ram.subarray(0xf200, 0xf220),
    ].join(" ");
    if (key !== storyKey) {
      storyKey = key;
      story = readStory(dungeon, setup.rom, ram, names);
    }
    // A puzzle's answer changes while it runs.
    return story && { ...story, help: roomHelp(dungeon, setup.rom, ram, room, names) };
  };
  /** The map with what the taps add: marks in the rooms seen, and the way to the goal. */
  const markedMap = (ram: Uint8Array, at: StoryView | null): FloorMapView | null => {
    const room = u16(ram, ROOM);
    const map = floorMap(floors, ram, room, u16(ram, HERO_X), u16(ram, HERO_Y));
    if (!map || !dungeon) return map;
    const place = (r: number, x: number, y: number) => placeOnFloor(floors, r, x, y);
    if (guide.marks)
      map.things = [...dungeon.things.keys()]
        .filter((r) => r >> 8 === room >> 8 && visited(ram, r))
        .flatMap((r) =>
          marksIn(dungeon, ram, r).flatMap((t) => {
            const p = place(r, t.x, t.y);
            return p ? [{ kind: t.kind, x: p[0], y: p[1] }] : [];
          }),
        );
    if (guide.how && at && map.here) {
      const doors = at.path.flatMap((s) => {
        const p = place(s.room, s.x, s.y);
        return p ? [p] : [];
      });
      map.path = at.path.length > 1 ? [[map.here.x, map.here.y], ...doors] : doors;
    }
    return map;
  };
  let names = readNames(setup.rom);
  const floors = readFloors(setup.rom);
  const facts = readCompareFacts(setup.rom);
  const gains = new GainWatch();
  let language = 0;
  // Keep the last views across a brief room-transition fade, but clear them on title/reset ($0004).
  let last: LcViews | null = null;
  let gameStyle: GameStyleView | null = null;
  // The shops' and traders' own black window, worn while a deal is on; the strip's look comes back after it.
  let shopStyle: GameStyleView | null = null;
  const styled = (views: LcViews): LcViews => (gameStyle ? { ...views, gameStyle } : views);
  return {
    event(ev) {
      // A rewind or a loaded position: what was seen before is not play that led here.
      if (ev.kind === "jump") {
        gains.clear();
        castWatch.clear();
      }
      const look = gameStyleFromEvent(ev);
      if (look && boxLook(look)) shopStyle = look;
      else gameStyle = look ?? gameStyle;
    },
    act(action) {
      const asked = action as { gain?: unknown; guide?: Partial<Guide> } | null;
      if (asked?.gain === "away") gains.putAway();
      if (asked?.guide) {
        guide = guideOf({ ...guide, ...asked.guide });
        setup.keep(GUIDE_FILE, guide);
      }
    },
    observe(ram, frame) {
      if (!inPlay(ram)) {
        const state = ram.length >= GAME_STATE + 2 ? (ram[GAME_STATE] << 8) | ram[GAME_STATE + 1] : 0;
        if (last && state !== 0x0004 && ram[MAX_HP_TENS] > 0) return styled(last);
        last = null;
        gains.clear();
        castWatch.clear();
        return styled(OFF);
      }
      // The game's own names again when its language changes.
      if (setup.rom && u32(ram, LANGUAGE) !== language) {
        language = u32(ram, LANGUAGE);
        names = shownNames(setup.rom, ram) ?? readNames(setup.rom);
      }
      // Looked at whatever else shows, so that the gear before a gain is always known.
      const gain = gains.look(frame, ram, facts, names);
      const compare = compareView(ram, facts, names) ?? gain;
      const deal = compare && ["buy", "near", "shelf", "sell"].includes(compare.kind);
      const cast = castWatch.look(ram);
      if (cast && !(tried & (1 << cast))) {
        tried |= 1 << cast;
        setup.keep(MIXES_FILE, tried);
      }
      const next = storyNow(ram);
      last = {
        on: true,
        guide,
        story: next,
        magic: magicView(ram, facts, names, tried),
        map: roomMap(ram),
        floorMap: markedMap(ram, next),
        goal: openingGoal(ram),
        jump: readJump(ram),
        status: readStatus(ram, names),
      };
      return styled(compare ? { ...last, compare, ...(deal && shopStyle ? { passingStyle: shopStyle } : {}) } : last);
    },
  };
}
