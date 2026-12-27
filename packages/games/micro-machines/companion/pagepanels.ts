// The Race page: the whole track in the game's own art with every car on it, and the race and the challenge in words. Between the
// races it shows how the challenge stands. It reads the game's memory and changes nothing.
import type { PagePanel, PagePanels, PanelTools } from "../../../companion-kit/src/pagepanels.ts";
import { ART_STORE_KEY, recallArtPicture } from "../../shared/artmap.ts";
import { ArtMapCanvas, artMapCanvas } from "../../shared/artmappanel.ts";
import { el } from "../../shared/dom.ts";
import { drewAlready } from "../../shared/panelfit.ts";
import { Sheet } from "../../shared/sheet.ts";
import { observer, type View } from "../artmap.ts";
import { drawChallenge, drawRace, marks, type Paint, wordsWidth } from "../picture.ts";

const css = `
.mimac { display:flex; width:100%; height:100%; overflow:hidden; background:#10131c; }
.mimac canvas { display:block; flex:none; }
.mimac canvas.track { touch-action:none; }
.mimac .wait { margin:auto; padding:0 1em; text-align:center; font-size:calc(5.2 * var(--mm)); line-height:1.4; color:#fff; }
.mimac [hidden] { display:none !important; }
`;
/** The other cars go from place to place over the time between two updates, at most this long. */
const GLIDE_MS = 250;

interface State {
  box: HTMLElement;
  track: HTMLCanvasElement;
  words: HTMLCanvasElement;
  wait: HTMLElement;
  map: ArtMapCanvas;
  cars: Map<number, { from: { x: number; y: number }; to: { x: number; y: number } }>;
  at: number;
  took: number;
}
const states = new WeakMap<HTMLElement, State>();

function make(root: HTMLElement): State {
  const box = el("div", "mimac");
  const track = el("canvas", "track");
  const words = el("canvas");
  const wait = el("div", "wait");
  box.append(track, words, wait);
  // The whole track to begin with; a pinch goes closer.
  const s: State = { box, track, words, wait, map: new ArtMapCanvas(track, "fit"), cars: new Map(), at: 0, took: GLIDE_MS };
  states.set(root, s);
  return s;
}

let current: { key: string; image: HTMLCanvasElement } | null = null;
let asked = "";
/** The track's picture: from this page's memory, or on a second screen from the store. */
function picture({ key, stored }: View, tools?: PanelTools): HTMLCanvasElement | null {
  if (!key) return null;
  if (current?.key === key) return current.image;
  const bytes = recallArtPicture(key);
  const image = bytes && artMapCanvas(bytes);
  if (image) {
    current = { key, image };
    return image;
  }
  if (stored && tools?.store && asked !== key) {
    asked = key;
    tools.store
      .get(ART_STORE_KEY)
      .then((kept) => {
        if (asked !== key) return;
        asked = "";
        const drawn = kept && artMapCanvas(kept);
        if (!drawn) return;
        current = { key, image: drawn };
        tools.redraw();
      })
      .catch(() => {
        if (asked === key) asked = "";
      });
  }
  return null;
}

/** A canvas as something that fills boxes. */
const paint = (ctx: CanvasRenderingContext2D): Paint => ({
  fill(x, y, w, h, rgb) {
    ctx.fillStyle = `#${rgb.toString(16).padStart(6, "0")}`;
    ctx.fillRect(x, y, w, h);
  },
});

const panel: PagePanel<View> = {
  id: "race",
  title: "Race",
  draw(root, view, size, tools) {
    const s = states.get(root) ?? make(root);
    if (!root.contains(s.box)) root.replaceChildren(s.box);
    const { game, at } = view;
    const image = game?.racing ? picture(view, tools) : null;
    const wait = !game
      ? "Start a challenge to see the whole track here."
      : game.racing && !image
        ? "The track comes up with the race."
        : "";
    s.wait.textContent = wait;
    s.wait.hidden = wait === "";
    s.track.hidden = !image;
    s.words.hidden = wait !== "";
    if (wait || !game) return;
    const dpr = globalThis.devicePixelRatio || 1;
    const [w, h, unit] = [Math.floor(size.width * dpr), Math.floor(size.height * dpr), size.mm * dpr];
    if (w < 1 || h < 1) return;
    // A page higher than wide has the words under the track.
    const tall = image !== null && w < h;
    s.box.style.flexDirection = tall ? "column" : "row";
    const wide = image && !tall ? wordsWidth(w, h, image.width, image.height, unit) : w;
    const high = tall ? h - Math.min(Math.round((w * image.height) / image.width), h >> 1) : h;
    // Where the cars are changes all the time; the words do not.
    const said = { ...game, cars: game.cars.map((car) => [car.car, car.points]) };
    if (!drewAlready(s.words, [said, wide, high], size)) {
      const sheet = new Sheet(wide, high);
      (image ? drawRace : drawChallenge)(sheet, game, unit);
      s.words.width = wide;
      s.words.height = high;
      s.words.style.width = `${wide / dpr}px`;
      s.words.style.height = `${high / dpr}px`;
      s.words.getContext("2d")?.putImageData(new ImageData(new Uint8ClampedArray(sheet.px.buffer), wide, high), 0, 0);
    }
    if (!image || !at || drewAlready(s.track, [view.key, game.cars, w, h], size)) return;
    const now = performance.now();
    s.took = Math.min(GLIDE_MS, now - s.at);
    s.at = now;
    const cars = game.cars.map((car, i) => ({ ...car, x: car.x - at.x, y: car.y - at.y, place: i + 1 }));
    for (const car of cars) s.cars.set(car.car, { from: s.cars.get(car.car)?.to ?? car, to: { x: car.x, y: car.y } });
    const yours = cars.find((car) => car.car === 0);
    s.map.update({
      areaKey: view.key,
      picture: image,
      viewW: (tall ? w : w - wide) / dpr,
      viewH: (tall ? h - high : h) / dpr,
      target: yours ? { x: yours.x, y: yours.y } : null,
      glideMs: GLIDE_MS,
      holdMs: 3000,
      overlay: (o) => {
        const part = Math.min(1, (performance.now() - s.at) / Math.max(1, s.took));
        const placed = cars.map((car) => {
          if (car.car === 0 && o.target) return { ...car, ...o.target };
          const way = s.cars.get(car.car);
          if (!way) return car;
          return { ...car, x: way.from.x + (way.to.x - way.from.x) * part, y: way.from.y + (way.to.y - way.from.y) * part };
        });
        marks(paint(o.ctx), view.arrows, placed, (x, y) => o.toCanvas(x, y), o.scale * o.dpr, unit);
      },
    });
  },
};

export const pagePanels: PagePanels<View> = {
  oneScreenTabs: {},
  observe: async ({ rom, store }) => observer(rom, store),
  style: css,
  panels: [panel],
  quick: { panel: "race", key: "n", label: "Race" },
  follow: ({ game }) => (game ? "race" : null),
};
