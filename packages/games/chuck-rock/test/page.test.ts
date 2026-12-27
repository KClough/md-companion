import assert from "node:assert/strict";
import { test } from "node:test";
import { encodeArtMap, rememberArtPicture } from "../../shared/artmap.ts";
import { El, installDom } from "../../shining-force-2/test/minidom.ts";
import { pagePanels } from "../companion/pagepanels.ts";

test("the Map page: a sentence away from a stage, the map in one", () => {
  installDom();
  Object.assign(globalThis, {
    ImageData: class {
      data: Uint8ClampedArray;
      constructor(width: number, height: number) {
        this.data = new Uint8ClampedArray(width * height * 4);
      }
    },
  });
  const art = "stage 1-1#test";
  const picture = { key: art, width: 640, height: 224, cellsX: 80, cellsY: 28, shadowHighlight: false };
  rememberArtPicture(
    art,
    encodeArtMap({ ...picture, cram: new Uint16Array(64), tiles: new Uint8Array(64), tileCount: 1, grid: new Uint16Array(80 * 28) }),
  );
  const root = new El("div") as unknown as HTMLElement;
  const size = { width: 640, height: 480, mm: 6, theme: "clean" } as never;
  const map = pagePanels.panels.find((p) => p.id === "map")!;
  const draw = (view: object): void => map.draw(root, view as never, size, { redraw: () => {} } as never);
  draw({ at: null, art: "", stored: false });
  assert.equal(root.querySelector("canvas"), null);
  draw({ at: { stage: "stage 1-1", x: 200, y: 100, screenX: 40, screenY: 0 }, art, stored: false });
  assert.notEqual(root.querySelector("canvas"), null);
});
