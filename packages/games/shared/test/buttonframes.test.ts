// The lines of a game's frame stay off the words of its buttons, for every game with a Game theme, at
// every letter size the panels are drawn at. The frames themselves are the games' own and are not in the
// repository: here is only how deep each one's lines and shades reach, in game pixels, as read from the
// running games.

import assert from "node:assert/strict";
import { existsSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { panelUiMm, surfaceSize } from "../../../standalone/panelpage.ts";
import { LETTER_ROOM, LINE_MARK, clearScale, frameDepth, keepFramesClear, lineGap } from "../buttonframes.ts";
import { styleScales } from "../panelstyle.ts";
import type { PanelStyleText, StyleGuideData } from "../panelstyle.ts";

/** [lines, shades]; a game with a style guide that is not here has no lines in its frame. */
const DEPTHS: Record<string, [lines: number, shades: number]> = {
  "aerobiz-supersonic": [8, 8],
  "bart-vs-the-space-mutants": [4, 5],
  "buck-rogers": [7, 8],
  "castlevania-bloodlines": [6, 6],
  "crack-down": [7, 7],
  "crusader-of-centy": [7, 8],
  "dd-warriors-eternal-sun": [7, 8],
  "desert-strike": [7, 7],
  gods: [4, 5],
  "herzog-zwei": [8, 8],
  "jungle-strike": [6, 7],
  landstalker: [6, 7],
  "light-crusader": [4, 4],
  "might-and-magic-2": [3, 4],
  "phantasy-star-2": [3, 3],
  "phantasy-star-3": [3, 4],
  "phantasy-star-4": [4, 4],
  quackshot: [3, 3],
  shadowrun: [8, 8],
  "shining-force-2": [4, 5],
  "shining-force": [4, 5],
  "shining-in-the-darkness": [4, 4],
  "shinobi-3": [1, 1],
  starflight: [7, 7],
  "sword-of-vermilion": [4, 4],
  "toejam-and-earl": [0, 5],
  "wonder-boy-in-monster-world": [4, 4],
  "ys-3": [2, 2],
};

/** Buttons of one line, their height in layout units (panelpage.ts, kitpanels.ts, the games' own pages) and the Size their words take. */
const KINDS: [name: string, units: number, size: "body" | "large"][] = [
  ["the bar at the foot and the tabs", 8, "body"],
  ["the Saves and Tweaks buttons", 9.5, "large"],
  ["the lowest button of a game's own page", 9, "body"],
  ["the list of panels", 12, "body"],
];

const games = new URL("../../", import.meta.url);
async function texts(): Promise<[string, PanelStyleText][]> {
  const found: [string, PanelStyleText][] = [];
  for (const game of readdirSync(games)) {
    const file = new URL(`${game}/companion/styleguide.ts`, games);
    if (existsSync(file)) found.push([game, ((await import(file.href)) as { STYLE_GUIDE: StyleGuideData }).STYLE_GUIDE.text]);
  }
  return found;
}

test("every game's frame leaves the words of its buttons clear, on the handheld and at each letter size of the PC", async () => {
  const all = await texts();
  assert.ok(all.length >= 49);
  for (const game of Object.keys(DEPTHS))
    assert.ok(
      all.some(([id]) => id === game),
      game,
    );
  // The handheld's lower screen at its real 14.02 pixels a millimetre, then the PC's Small and Large letters.
  const duo = panelUiMm(surfaceSize(new URLSearchParams("panel=1&size=1280x960&mm=14.02"), { width: 0, height: 0 }, 1).mm);
  const smaller = new Set<string>();
  for (const unit of [duo, 6, 10])
    for (const [game, text] of all) {
      const [lines, shades] = DEPTHS[game] ?? [0, 0];
      const scales = styleScales(unit, 1, text);
      for (const [kind, units, size] of KINDS) {
        const gap = lineGap(units * unit, scales[size]);
        const scale = clearScale({ lines, shades }, scales.button, gap);
        const where = `${game}, ${kind}, ${unit.toFixed(2)} pixels a unit`;
        assert.ok(scale >= 1 && scale <= scales.button, where);
        if (lines) assert.ok(gap - lines * scale >= LETTER_ROOM, where);
        assert.ok(gap >= shades * scale, where);
        if (unit === duo && units === 8 && scale < scales.button) smaller.add(game);
      }
    }
  // On the handheld's bar these need a smaller frame (Shadowrun has it by a rule of its own); every other game's bar is as it was.
  assert.deepEqual([...smaller].sort(), [
    "aerobiz-supersonic",
    "buck-rogers",
    "castlevania-bloodlines",
    "crack-down",
    "crusader-of-centy",
    "dd-warriors-eternal-sun",
    "herzog-zwei",
    "landstalker",
    "shadowrun",
  ]);
});

test("the depth of a frame's lines is read from its edge tiles, faint rows as shade, the fill as nothing", () => {
  const pixels = new Uint8Array(24 * 24).fill(1);
  const row = (y: number, colour: number) => pixels.fill(colour, y * 24, y * 24 + 24);
  row(2, 2);
  row(4, 3);
  const look = () => ({ frame: Buffer.from(pixels).toString("base64"), palette: ",#000000,#ffffff,#202020", back: "#000000" });
  assert.deepEqual(frameDepth(look()), { lines: 3, shades: 5 });
  // The bottom edge counts from the foot.
  row(17, 2);
  assert.deepEqual(frameDepth(look()), { lines: 7, shades: 7 });
});

test("a button is fitted when drawn: a low one gets a smaller frame, a very low one a plain line, a high one is left alone", () => {
  /** A stand-in for a button of `height` with one line of 40-pixel letters in its middle. */
  const button = (height: number) => {
    const style = new Map<string, string>();
    const marks = new Set<string>();
    const word = { nodeValue: "WORDS", parentElement: { em: 40 } };
    return {
      set: style,
      marks,
      height,
      style: { setProperty: (n: string, v: string) => void style.set(n, v), removeProperty: (n: string) => void style.delete(n) },
      setAttribute: (n: string) => void marks.add(n),
      removeAttribute: (n: string) => void marks.delete(n),
      getBoundingClientRect: () => ({ top: 0, bottom: height, height }),
      ownerDocument: {
        createTreeWalker: () => ({
          left: [word],
          nextNode() {
            return this.left.pop() ?? null;
          },
        }),
        createRange: () => ({
          selectNodeContents: () => {},
          getClientRects: () => [{ top: height / 2 - 20, bottom: height / 2 + 20, height: 40, width: 100 }],
        }),
      },
    };
  };
  const [low, tiny, high] = [button(65), button(40), button(120)];
  const host = { querySelectorAll: () => [low, tiny, high] };
  let redrawn = () => {};
  const saved = { MutationObserver: globalThis.MutationObserver, getComputedStyle: globalThis.getComputedStyle };
  Object.assign(globalThis, {
    MutationObserver: class {
      constructor(run: () => void) {
        redrawn = run;
      }
      observe() {}
      takeRecords() {
        return [];
      }
    },
    getComputedStyle: (e: { em?: number }) => ({ fontSize: `${e.em}px`, borderImageSource: "url(x)", borderImageWidth: "24px" }),
  });
  try {
    keepFramesClear(host as never, { selector: "button", depth: { lines: 6, shades: 7 }, dpr: 1, key: "a look" });
    assert.equal(low.set.get("border-image-width"), "16px");
    assert.ok(tiny.marks.has(LINE_MARK) && !tiny.set.size);
    assert.ok(!high.set.size && !high.marks.size);
    // The page draws the low one higher: its frame is the usual one again.
    low.height = 120;
    low.getBoundingClientRect = high.getBoundingClientRect;
    low.ownerDocument = high.ownerDocument;
    redrawn();
    assert.ok(!low.set.size);
  } finally {
    Object.assign(globalThis, saved);
  }
});
