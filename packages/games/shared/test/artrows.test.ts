import assert from "node:assert/strict";
import { test } from "node:test";
import { ArtMapCanvas, foldPlace, foldRow, foldRows } from "../artmappanel.ts";

/** The Map page on the Duo's lower screen, in real pixels. */
const [W, H] = [1254, 877];

test("art map: a long, low stage folds into rows that fit the page; a map that fills it stays as it is", () => {
  for (const [w, h, mode, rows] of [
    [1920, 224, "fit", 2],
    [3072, 256, W / 1024, 3],
    [11520, 224, W / 1024, 6],
  ] as const) {
    const f = foldRows(w, h, W, H, mode)!;
    assert.equal(f.rows, rows, `${w} x ${h}`);
    assert.ok(f.left >= 0 && f.top >= 0 && f.pitch * f.rows <= H + 8.01 && f.across * f.rows >= w);
    // A place, found again under the point it is drawn at.
    const x = Math.round(w * 0.7);
    const row = foldRow(f, x);
    const at = foldPlace(f, f.left + (x - row * f.across) * f.scale, f.top + row * f.pitch + 100 * f.scale);
    assert.ok(Math.abs(at.x - x) < 0.01 && Math.abs(at.y - 100) < 0.01);
  }
  for (const [w, h, mode] of [
    [960, 896, "fit"],
    [480, 224, "fit"],
    [2560, 1536, "fit"],
    [3072, 512, W / 1024],
    [512, 224, W / 1024],
  ] as const)
    assert.equal(foldRows(w, h, W, H, mode), null, `${w} x ${h}`);
});

test("art map: a zoom opens the ordinary view at that place, zooming out folds it again, and each mark shows once", () => {
  const on: Record<string, (e: object) => void> = {};
  const ctx = new Proxy({}, { get: () => () => {}, set: () => true });
  const canvas = {
    style: {},
    dataset: {} as Record<string, string>,
    setAttribute() {},
    addEventListener: (kind: string, fn: (e: object) => void) => (on[kind] = fn),
    getBoundingClientRect: () => ({ left: 0, top: 0 }),
    getContext: () => ctx,
  };
  const view = new ArtMapCanvas(canvas as unknown as HTMLCanvasElement, "fit");
  let marks = 0;
  const update = (fold: boolean): void => {
    marks = 0;
    view.update({
      areaKey: "a",
      picture: { width: 1920, height: 224 } as HTMLCanvasElement,
      viewW: W,
      viewH: H,
      target: { x: 40, y: 190 },
      holdMs: 200,
      fold,
      overlay: (o) => void (marks += o.mark(959, 100, 20) ? 1 : 0),
    });
  };
  update(false);
  assert.equal(canvas.dataset.rows, "1", "only where a page asks for it");
  update(true);
  assert.equal(canvas.dataset.rows, "2");
  assert.equal(marks, 1);
  const f = foldRows(1920, 224, W, H, "fit")!;
  const [x, y] = [f.left + 500 * f.scale, f.top + f.pitch + 100 * f.scale];
  const wheel = (deltaY: number): void => on.wheel({ clientX: x, clientY: y, deltaY, preventDefault() {} });
  wheel(-1);
  const v = view.state();
  assert.equal(canvas.dataset.rows, "1");
  assert.ok(Math.abs(v.cx + (x - W / 2) / v.scale - (f.across + 500)) < 1, "the place under the pointer stays");
  wheel(1);
  assert.equal(canvas.dataset.rows, "2");
});
