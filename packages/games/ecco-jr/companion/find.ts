// What Ecco Jr.'s panels show: the shared level map, the level's tasks (the pictures the game
// shows in its boxes, done or not, how many are left) and, for a task that names one thing, the
// place that thing was last on the game's list while the player swam. Plain: no browser needed.
//
// Nothing is kept between levels, sessions or loaded positions: a mark is forgotten when another
// level is in memory, when the game's frame count goes back, and when its task is done.

import type { PageObserver } from "../../../companion-kit/src/pagepanels.ts";
import type { HookEvent } from "../../../companion-kit/src/memory/source.ts";
import { EccoMapObserver, wrap } from "../../shared/eccomap.ts";
import type { EccoMapView } from "../../shared/eccomap.ts";
import { JR_MAP, levelKey } from "../map.ts";
import { readTasks } from "../tasks.ts";

export interface IconView {
  width: number;
  height: number;
  /** Two hex digits a byte: red, green, blue and opacity of each pixel, row by row. */
  pixels: string;
}

export interface FindView {
  /** The tasks with a box on the game's screen, in the game's order. */
  tasks: { bit: number; picture: number; done: boolean }[];
  /** Tasks not done and tasks in all, from the game's own count; both 0 where the level has none. */
  left: number;
  total: number;
  /** Where a wanted thing was last on the game's list, in level pixels. */
  marks: { bit: number; picture: number; x: number; y: number }[];
  /** The task pictures received so far, by number. */
  icons: Record<string, IconView>;
}

export interface JrViews {
  map: EccoMapView;
  find: FindView;
}

const hex = (data: Uint8Array) => {
  let s = "";
  for (const b of data) s += (b < 16 ? "0" : "") + b.toString(16);
  return s;
};

export function iconOf(e: HookEvent): [string, IconView] | null {
  const width = Number(e.fields.width);
  const height = Number(e.fields.height);
  if (!(width > 0 && height > 0) || e.data.length !== width * height * 4) return null;
  return [e.fields.picture, { width, height, pixels: hex(e.data) }];
}

export class JrObserver implements PageObserver<JrViews> {
  private readonly map = new EccoMapObserver(JR_MAP);
  private readonly icons: Record<string, IconView> = {};
  private readonly marks = new Map<number, { picture: number; x: number; y: number }>();
  private ram: Uint8Array | null = null;
  private key = "";
  private lastFrame = 0;
  /** Counts the task pictures received. */
  private iconStamp = 0;

  take(frame: number, ram: Uint8Array | null, events: HookEvent[]): void {
    this.map.take(frame, ram, events);
    for (const e of events) {
      if (e.kind !== "jr_icon") continue;
      const icon = iconOf(e);
      if (!icon) continue;
      this.icons[icon[0]] = icon[1];
      this.iconStamp++;
    }
    if (ram) {
      const key = levelKey(ram);
      if (key !== this.key || frame < this.lastFrame) this.marks.clear();
      this.key = key;
      this.lastFrame = frame;
      this.ram = ram;
      const size = JR_MAP.levelSize(ram);
      for (const t of readTasks(ram).list) {
        if (t.done) this.marks.delete(t.bit);
        else if (t.seen && size) this.marks.set(t.bit, { picture: t.picture, x: wrap(t.seen.x, size[0]), y: wrap(t.seen.y, size[1]) });
      }
    }
  }

  /** The two pictures by their counts, the rest by value: a new snapshot that changes nothing gives the same version. */
  version(): string {
    const { tasks, left, total, marks } = this.views().find;
    return `${this.map.version()}|${this.iconStamp}|${JSON.stringify([tasks, left, total, marks])}`;
  }

  views(): JrViews {
    const map = this.map.views();
    if (!map.on || !this.ram) return { map, find: { tasks: [], left: 0, total: 0, marks: [], icons: this.icons } };
    const tasks = readTasks(this.ram);
    return {
      map,
      find: {
        tasks: tasks.list.map(({ bit, picture, done }) => ({ bit, picture, done })),
        left: tasks.left,
        total: tasks.total,
        marks: [...this.marks].map(([bit, m]) => ({ bit, ...m })),
        icons: this.icons,
      },
    };
  }
}
