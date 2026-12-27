// One tall table over two stacked screens: what the two pages show of it (talltable.ts has the rest). The game page's
// half stands at the foot of its screen and the panel page's at the head of its own, so that they meet at the gap.

import type { TallTable } from "../machine/src/game.ts";
import type { ExtraSetting, TallPlace } from "../player/types.ts";
import { controllerOnly } from "../player/touch.ts";
import type { PanelSize } from "../companion-kit/src/pagepanels.ts";
import {
  cutTable,
  type Half,
  type HalfMessage,
  hingeMark,
  moved,
  packPart,
  sharedNow,
  stepView,
  TALL_CHANNEL,
  TALL_VIEWS,
  TallLink,
  type TallMessage,
  type TallView,
  TallWindow,
  unpackPart,
  upperMm,
} from "./talltable.ts";

const STYLE = `
.tall { position: absolute; inset: 0; overflow: hidden; background: #000; color: #fff; font: 600 20px/1.15 system-ui, "Segoe UI", Roboto, sans-serif; text-align: center; }
.tall[hidden] { display: none; }
.tall canvas { position: absolute; }
.tall-side { position: absolute; top: 0; bottom: 0; display: flex; flex-direction: column; justify-content: center; gap: 0.2em; padding: 0 0.15em; box-sizing: border-box; }
.tall-side b { color: #ffe14a; margin-bottom: 0.5em; font-variant-numeric: tabular-nums; }
.tall-side canvas { position: static; align-self: center; margin-bottom: 1em; image-rendering: pixelated; }
`;

const ratio = () => window.devicePixelRatio || 1;

/** One half of the table on a screen: drawn at whole multiples of a pixel first, then smoothed down to its size. */
class HalfPicture {
  private readonly canvas = document.createElement("canvas");
  private readonly source = document.createElement("canvas");
  private image: ImageData | null = null;
  private placed = "";
  private readonly host: HTMLElement;
  private readonly atFoot: boolean;

  constructor(host: HTMLElement, atFoot: boolean) {
    this.host = host;
    this.atFoot = atFoot;
    host.append(this.canvas);
  }

  /** The pixels to fill for a half of this size. */
  pixels(width: number, lines: number): Uint32Array {
    if (!this.image || this.image.width !== width || this.image.height !== lines) {
      this.image = new ImageData(width, lines);
      this.source.width = width;
      this.source.height = lines;
    }
    return new Uint32Array(this.image.data.buffer);
  }

  /** Draws them. Returns the room left at each side, in CSS pixels. */
  draw(scale: number, aspect: number, mark: number): number {
    const { image, canvas } = this;
    if (!image) return 0;
    const many = Math.max(1, Math.ceil(scale));
    const wide = (image.width * scale * aspect) / ratio();
    const left = Math.max(0, Math.floor(((this.host.clientWidth - wide) / 2) * ratio()) / ratio());
    const place = [image.width, image.height, scale, aspect, left].join();
    if (place !== this.placed) {
      this.placed = place;
      canvas.width = image.width * many;
      canvas.height = image.height * many;
      canvas.style.width = `${wide}px`;
      canvas.style.height = `${(image.height * scale) / ratio()}px`;
      canvas.style.left = `${left}px`;
      canvas.style[this.atFoot ? "bottom" : "top"] = "0";
    }
    this.source.getContext("2d")!.putImageData(image, 0, 0);
    const c = canvas.getContext("2d")!;
    c.imageSmoothingEnabled = false;
    c.drawImage(this.source, 0, 0, canvas.width, canvas.height);
    if (mark >= 0) {
      // A small arrow at the gap, pointing into it, in the ball's column.
      const [x, edge, into] = [(mark + 0.5) * many, this.atFoot ? canvas.height : 0, this.atFoot ? -many : many];
      c.beginPath();
      c.moveTo(x - 7 * many, edge + 9 * into);
      c.lineTo(x + 7 * many, edge + 9 * into);
      c.lineTo(x, edge + into);
      c.closePath();
      c.fillStyle = "#ffe14a";
      c.strokeStyle = "#000";
      c.lineWidth = many * 1.5;
      c.fill();
      c.stroke();
    }
    return left;
  }
}

function layer(host: HTMLElement): HTMLElement {
  if (!document.getElementById("tall-style"))
    document.head.append(Object.assign(document.createElement("style"), { id: "tall-style", textContent: STYLE }));
  const root = Object.assign(document.createElement("div"), { className: "tall", hidden: true });
  // On the game page over the picture and under the menu's button.
  host.insertBefore(root, host.querySelector(":scope > button"));
  return root;
}

function side(root: HTMLElement, where: "left" | "right"): HTMLElement {
  const box = Object.assign(document.createElement("div"), { className: "tall-side" });
  box.style[where] = "0";
  root.append(box);
  return box;
}

/** Gives a side its width and letters as big as it takes; with too little room it is left out, never over the table. */
function room(box: HTMLElement, width: number, letters: number): void {
  const style = `${Math.floor(width)}px`;
  if (box.style.width === style) return;
  box.style.width = style;
  box.style.visibility = width < 60 ? "hidden" : "";
  box.style.fontSize = `${Math.min(40, Math.max(12, width / letters))}px`;
}

/** The channel, or null where the browser has none. */
function open(receive: (m: TallMessage) => void): ((m: TallMessage) => void) | null {
  if (typeof BroadcastChannel === "undefined") return null;
  const channel = new BroadcastChannel(TALL_CHANNEL);
  channel.onmessage = (e) => receive(e.data as TallMessage);
  return (m) => channel.postMessage(m);
}

/**
 * The game page's side: the player's TallPlace, and its rows for the menu's Second screen page. `stacked`: the device
 * has two screens of its own, so the whole table is the start value; a second window on a PC is only offered it.
 */
export function tallTable(
  gameId: string,
  session: string,
  stacked: boolean,
  offered: () => boolean,
  /** What Panel left has now: its key and its controller button, "" for none. */
  bound: () => { key: string; button: string },
): { place: TallPlace; settings: ExtraSetting[]; step(delta: number): void } | null {
  let link: TallLink | null = null;
  const post = open((m) => link?.receive(m));
  if (!post) return null;
  link = new TallLink(session, post, () => performance.now());
  const join = link;
  const stored = `sfp.tall.${gameId}`;
  let view: TallView = "one";
  const follow = new TallWindow();
  let hidden = 0;
  let correction = 1;
  let showing = false;
  let ui: ReturnType<typeof mount> | null = null;
  let part = new Uint8Array(0);

  const mount = (stage: HTMLElement) => {
    const root = layer(stage);
    const half = new HalfPicture(root, true);
    const left = side(root, "left");
    const right = side(root, "right");
    const strip = document.createElement("canvas");
    right.append(strip);
    return { root, half, left, right, strip, words: "" };
  };
  const hide = () => {
    if (ui) ui.root.hidden = true;
    if (showing) join.stop();
    showing = false;
  };
  const place: TallPlace = {
    changed: () => {},
    on: () => view !== "one" && join.screen !== null,
    delay: () => `${join.late.mean.toFixed(1)} ms after the upper half, ${join.late.worst.toFixed(1)} at worst in the last second`,
    show(table, renderer, frame, stage, aspect) {
      if (view !== "one") join.look();
      const at = this.on() && table ? table.place() : null;
      if (!at || !table || !join.screen) {
        hide();
        return false;
      }
      ui ??= mount(stage);
      ui.root.hidden = false;
      const { pixels, outWidth } = renderer;
      const upper = { width: stage.clientWidth * ratio(), height: stage.clientHeight * ratio() };
      const mm = upperMm(upper, join.screen);
      const cut = cutTable({ ...upper, mm }, join.screen, table, hidden, aspect, correction, view === "wide");
      const ball = table.ball();
      const rest = table.height - cut.lower.from - cut.lower.lines;
      const halves = moved(cut, follow.step(frame, ball?.y ?? null, cut.upper.lines, rest));
      const mark = hingeMark(ball, halves.upper, halves.lower, table.width);
      const own = ui.half.pixels(table.width, halves.upper.lines);
      for (let y = 0; y < halves.upper.lines; y++) {
        const row = (at.y + halves.upper.from + y) * outWidth + at.x;
        own.set(pixels.subarray(row, row + table.width), y * table.width);
      }
      const free = ui.half.draw(halves.upper.scale, aspect, mark);
      words(ui, table, free, pixels, outWidth);
      showing = true;
      if (join.free()) send(halves.lower, pixels, outWidth, at, table, frame, aspect, mark);
      return true;
    },
    still(table, renderer, stage) {
      if (view !== "one") join.look();
      if (!showing || !ui || !table) return;
      hide();
      // The frame that stands is the tall one: the console's own part of it, as big as fits.
      const seen = table.consolePicture(renderer);
      const scale = Math.min(stage.clientWidth / seen.width, stage.clientHeight / seen.height) * ratio();
      ui.half.pixels(seen.width, seen.height).set(seen.pixels);
      ui.root.hidden = false;
      ui.left.style.visibility = ui.right.style.visibility = "hidden";
      ui.left.style.width = ui.right.style.width = "";
      ui.half.draw(scale, 1, -1);
    },
  };

  const send = (
    half: Half,
    pixels: Uint32Array,
    stride: number,
    at: { x: number; y: number },
    table: TallTable,
    frame: number,
    aspect: number,
    mark: number,
  ) => {
    const { width } = table;
    if (part.length !== width * half.lines) part = new Uint8Array(width * half.lines);
    const drawn = sharedNow();
    const colours = packPart(pixels, stride, at.x, at.y + half.from, width, half.lines, part);
    join.send({
      kind: "half",
      session,
      frame,
      width,
      lines: half.lines,
      scale: half.scale,
      aspect,
      mark,
      colours,
      px: part,
      at: drawn,
    });
  };

  const words = (shown: NonNullable<typeof ui>, table: TallTable, free: number, pixels: Uint32Array, stride: number) => {
    room(shown.left, free, 5.3);
    room(shown.right, free, 5.3);
    const said = table.words();
    const key = JSON.stringify(said);
    if (key !== shown.words) {
      shown.words = key;
      shown.left.replaceChildren(
        ...said.flatMap(({ label, value }) => [
          Object.assign(document.createElement("span"), { textContent: label }),
          Object.assign(document.createElement("b"), { textContent: value }),
        ]),
      );
    }
    const line = table.line(pixels, stride);
    shown.strip.style.visibility = line ? "" : "hidden";
    if (!line) return;
    const { strip } = shown;
    if (strip.width !== line.width || strip.height !== line.height) {
      strip.width = line.width;
      strip.height = line.height;
    }
    strip.style.width = `${Math.min(free * 0.94, (line.width * 4) / ratio())}px`;
    strip.getContext("2d")!.putImageData(new ImageData(new Uint8ClampedArray(line.pixels.buffer), line.width, line.height), 0, 0);
  };

  const pick = (to: TallView) => {
    try {
      localStorage.setItem(stored, to);
    } catch {
      // Not remembered; it holds until the next start.
    }
    turn(to);
  };
  const turn = (to: TallView) => {
    if (to === view) return;
    view = to;
    follow.forget();
    if (to === "one") hide();
    place.changed();
  };
  join.onChange = () => place.changed();
  addEventListener("pagehide", hide);

  const changes = () => {
    const { key, button } = bound();
    const names = [button, controllerOnly() ? "" : key].filter(Boolean).join(" or ");
    return names ? `Switch table views: Panel left (${names}).` : "Assign Panel left in Controls to switch views.";
  };
  const percent = [-15, -10, -5, 0, 5, 10, 15];
  const settings: ExtraSetting[] = [
    {
      key: "tall",
      page: "second",
      stored,
      when: offered,
      label: "Table",
      choices: TALL_VIEWS,
      normal: stacked ? "whole" : "one",
      hint: () =>
        `Whole table: all of it over both screens. Full width: bigger, over both screens, and it scrolls with the ball. One screen: the ordinary picture. ${changes()}`,
      changed: (value) => turn(value as TallView),
    },
    {
      key: "tallGap",
      page: "second",
      stored: `${stored}.gap`,
      when: offered,
      label: "Table behind the hinge",
      choices: Array.from({ length: 17 }, (_, i) => ({ value: String(i * 4), label: i ? `${i * 4} lines` : "None" })),
      normal: "0",
      hint: () =>
        "Raise it until a slanting wall runs straight on from one screen to the other. An arrow shows where the ball is behind it.",
      changed: (value) => {
        hidden = Number(value);
      },
    },
    {
      key: "tallSize",
      page: "second",
      stored: `${stored}.size`,
      when: offered,
      label: "Lower half's size",
      choices: percent.map((p) => ({ value: String(p), label: p ? `${p > 0 ? "+" : ""}${p}%` : "Measured" })),
      normal: "0",
      hint: () => "Change it only if the table is wider on one screen than on the other.",
      changed: (value) => {
        correction = 1 + Number(value) / 100;
      },
    },
  ];
  return { place, settings, step: (delta) => pick(stepView(view, delta)) };
}

/** The panel page's side: over the panels while halves arrive. Asked nothing, it does nothing. */
export function tallLower(host: HTMLElement, sizeNow: () => PanelSize): { showing(): boolean } {
  let session = "";
  let newest: HalfMessage | null = null;
  let drawing = false;
  let heardAt = 0;
  let quiet: ReturnType<typeof setInterval> | null = null;
  let ui: { root: HTMLElement; half: HalfPicture } | null = null;

  const here = () => {
    if (!session || document.hidden) return;
    const { width, height, mm } = sizeNow();
    // Without `mm` in the address the surface only pretends to a size; 0 says it is not known.
    const known = new URLSearchParams(location.search).has("mm");
    post?.({ kind: "here", session, width: width * ratio(), height: height * ratio(), mm: known ? mm * ratio() : 0 });
  };
  const hide = () => {
    newest = null;
    if (quiet !== null) clearInterval(quiet);
    quiet = null;
    if (ui) ui.root.hidden = true;
  };
  const draw = () => {
    drawing = false;
    const half = newest;
    if (!half) return;
    if (!ui) {
      const root = layer(host);
      root.style.position = "fixed";
      root.style.zIndex = "1500";
      ui = { root, half: new HalfPicture(root, false) };
    }
    ui.root.hidden = false;
    unpackPart(half.px, half.colours, ui.half.pixels(half.width, half.lines));
    ui.half.draw(half.scale, half.aspect, half.mark);
    post?.({ kind: "drawn", session: half.session, frame: half.frame, late: sharedNow() - half.at });
  };
  const post = open((m) => {
    if (m.kind === "who") {
      session = m.session;
      here();
    } else if (m.kind === "half" && m.session === session && !document.hidden) {
      // The newest wins: one that came before the last was drawn takes its place.
      if (newest && drawing) post?.({ kind: "drawn", session, frame: newest.frame, late: sharedNow() - newest.at });
      newest = m;
      heardAt = performance.now();
      quiet ??= setInterval(() => {
        if (performance.now() - heardAt > 2000) hide();
      }, 1000);
      if (!drawing) {
        drawing = true;
        requestAnimationFrame(draw);
      }
    } else if (m.kind === "stop" && m.session === session) hide();
  });
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) return here();
    hide();
    post?.({ kind: "away" });
  });
  addEventListener("pagehide", () => post?.({ kind: "away" }));
  addEventListener("resize", here);
  return { showing: () => newest !== null };
}
