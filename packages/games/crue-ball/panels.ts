// What the Table page is given: the picture's key, what to hit next, and where the ball and the creatures are.
import type { PageObserver, PanelStore } from "../../companion-kit/src/pagepanels.ts";
import { ART_STORE_KEY, artPictureFromEvent, rememberArtPicture } from "../shared/artmap.ts";
import { mission, type Mission } from "./mission.ts";
import { family, looksOf } from "./picture.ts";
import { AWAY, ball, HEIGHT, sameCode, things, WIDTH } from "./table.ts";

export interface View {
  mission: Mission | null;
  /** Another picture is up on the console: a bonus stage. */
  away: boolean;
  key: string;
  /** The picture is in the store, for a second window. */
  stored: boolean;
  /** Which creature each look beside the table is. */
  looks: number[];
  ball: { x: number; y: number } | null;
  creatures: { is: number; x: number; y: number }[];
}

/** Frames without a ball after which the game is taken to be over; between two balls it is far less. */
const OVER = 600;

export function observer(rom: Uint8Array, store: PanelStore): PageObserver<View> {
  const known = sameCode(rom);
  const view: View = { mission: null, away: false, key: "", stored: false, looks: [], ball: null, creatures: [] };
  let seen = 0;
  return {
    take(frame, ram, events) {
      if (!known) return;
      for (const event of events) {
        const picture = artPictureFromEvent(event);
        if (!picture) continue;
        view.key = picture.key;
        view.stored = false;
        view.looks = looksOf(event);
        rememberArtPicture(picture.key, picture.bytes);
        store
          .set(ART_STORE_KEY, picture.bytes)
          .then(() => {
            if (view.key === picture.key) view.stored = true;
          })
          .catch(() => {});
      }
      if (!ram) return;
      view.away = ram[AWAY] !== 0;
      const now = mission(ram, rom);
      if (now || view.away) seen = frame;
      // Between two balls the last words stay.
      if (now) view.mission = now;
      else if (frame < seen || frame - seen > OVER) view.mission = null;
      view.ball = view.away ? null : ball(ram);
      view.creatures = [];
      if (now)
        for (const { kind, x, y } of things(ram)) {
          const is = family(kind);
          if (is !== undefined && is !== 1 && x > 0 && x < WIDTH && y > 0 && y < HEIGHT) view.creatures.push({ is, x, y });
        }
    },
    views: () => ({ ...view }),
  };
}
