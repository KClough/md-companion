// The start check: what is told of a start that fails, when, and what is left for the next opening.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ERROR_MS,
  SETTLED_MS,
  STEPS,
  StartWatch,
  WAIT_MS,
  beginStart,
  codeOf,
  lastStart,
  listInstead,
  litPicture,
  problemHtml,
  readStart,
  reasonLeft,
  toldOf,
  writeStart,
} from "../startcheck.ts";
import { openPage, page, press } from "./fakepage.ts";
import type { Look, Start, Store } from "../startcheck.ts";

const MS = 500;
function shelf(): Store & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v), removeItem: (k) => void data.delete(k) };
}
function begin() {
  const store = shelf();
  const start: Start = { game: "aladdin", title: "Aladdin", copy: "D21C085B", step: STEPS.game };
  return { store, watch: new StartWatch(start, (s) => writeStart(store, s)) };
}
const look = (over: Partial<Look> = {}): Look => ({ ms: MS, frame: null, lit: false, menu: false, refused: "", ...over });
/** Looks for that long; the milliseconds and the reason of the first word said, or null. */
function run(watch: StartWatch, ms: number, at: (n: number) => Partial<Look>) {
  let said: { at: number; why: string } | null = null;
  for (let n = 1; n * MS <= ms; n++) {
    const why = watch.look(look(at(n)));
    if (why) {
      assert.equal(said, null, "said once only");
      said = { at: n * MS, why };
    }
  }
  return said;
}

test("a game that shows its picture is struck out once it has settled, and nothing is said", () => {
  const { store, watch } = begin();
  assert.equal(readStart(store)?.game, "aladdin");
  assert.equal(
    run(watch, 3000, (n) => ({ frame: n * 30 })),
    null,
  );
  assert.equal(readStart(store)?.step, STEPS.running);
  assert.equal(
    run(watch, SETTLED_MS - MS, (n) => ({ frame: 200 + n * 30, lit: true })),
    null,
  );
  assert.equal(readStart(store)?.step, STEPS.picture);
  run(watch, MS, () => ({ frame: 9999, lit: true }));
  assert.equal(readStart(store), null);
  assert.ok(watch.done);
});

test("black, slow, broken and refused starts are each told once, and stay for the next opening", () => {
  const black = begin();
  assert.deepEqual(
    run(black.watch, 60_000, (n) => ({ frame: n * 30 })),
    { at: WAIT_MS, why: "BLACK" },
  );
  assert.equal(readStart(black.store)?.why, "BLACK");
  const slow = begin();
  assert.deepEqual(
    run(slow.watch, 60_000, () => ({})),
    { at: WAIT_MS, why: "SLOW" },
  );
  const broken = begin();
  broken.watch.error("TypeError: x is null");
  broken.watch.error("a later one");
  // The first look sees the game's first frame; from the second on it stands still.
  assert.deepEqual(
    run(broken.watch, 60_000, () => ({ frame: 1 })),
    { at: ERROR_MS, why: "ERROR" },
  );
  assert.equal(readStart(broken.store)?.detail, "TypeError: x is null");
  const refused = begin();
  assert.deepEqual(
    run(refused.watch, 2000, () => ({ refused: "It could not be read" })),
    { at: MS, why: "REFUSED" },
  );
  assert.equal(readStart(refused.store)?.detail, "It could not be read");
});

test("an error beside a game that runs says nothing, the menu's time does not count, a late picture takes the word back", () => {
  const beside = begin();
  beside.watch.error("a panel's own fault");
  assert.equal(
    run(beside.watch, 60_000, (n) => ({ frame: n, lit: true })),
    null,
  );
  const menu = begin();
  assert.equal(
    run(menu.watch, 120_000, () => ({ frame: 0, menu: true })),
    null,
  );
  const late = begin();
  run(late.watch, WAIT_MS, (n) => ({ frame: n }));
  late.watch.look(look({ frame: 9999, lit: true }));
  assert.equal(readStart(late.store)?.why, undefined);
});

test("a page left at once, or with its picture up, leaves nothing; one left in black does", () => {
  const quick = begin();
  run(quick.watch, 2000, () => ({}));
  quick.watch.leave();
  assert.equal(readStart(quick.store), null);
  const seen = begin();
  run(seen.watch, 8000, (n) => ({ frame: n, lit: true }));
  seen.watch.leave();
  assert.equal(readStart(seen.store), null);
  const dark = begin();
  run(dark.watch, 8000, (n) => ({ frame: n }));
  dark.watch.leave();
  assert.equal(reasonLeft(readStart(dark.store)!, ""), "CLOSED");
});

test("the list opens in place of a game that failed, and a page loaded again in play goes on", () => {
  const at = (step: Start["step"]): Start => ({ game: "g", title: "G", copy: "", step });
  assert.equal(listInstead(null, ""), false);
  for (const search of ["", "?play=g", "?choose=1"]) assert.equal(listInstead(at(STEPS.running), search), true);
  assert.equal(listInstead(at(STEPS.picture), "?play=g"), false);
  assert.equal(listInstead(at(STEPS.picture), "?play=g", "KILLED"), false);
  assert.equal(listInstead(at(STEPS.picture), "?play=g", "CRASH"), true);
  assert.equal(listInstead(at(STEPS.picture), ""), true);
  assert.equal(reasonLeft(at(STEPS.running), "FROZE"), "FROZE");
  assert.equal(reasonLeft(at(STEPS.picture), ""), "SHORT");
});

test("a game with a picture that was closed early is told of only the second time running", () => {
  const store = shelf();
  const at = (step: Start["step"], game = "g"): Start => ({ game, title: "G", copy: "", step });
  assert.equal(toldOf(store, at(STEPS.picture), "SHORT"), false);
  assert.equal(toldOf(store, at(STEPS.picture, "other"), "KILLED"), false);
  assert.equal(toldOf(store, at(STEPS.picture, "other"), "SHORT"), true);
  assert.equal(toldOf(store, at(STEPS.picture, "other"), "SHORT"), false);
  assert.equal(toldOf(store, at(STEPS.running), "CLOSED"), true);
  assert.equal(toldOf(store, at(STEPS.picture), "FROZE"), true);
});

test("the code reads the same everywhere, a damaged record is no record, and black is told from a picture", () => {
  const start: Start = { game: "aladdin", title: "Aladdin", copy: "D21C085B", step: STEPS.running };
  assert.equal(codeOf("0.71", "A", start, "BLACK"), "0.71/A/aladdin/D21C085B/4/BLACK");
  assert.equal(codeOf("0.71", "A", { ...start, game: "", copy: "", step: 0 }, "FROZE"), "0.71/A/-/-/0/FROZE");
  const store = shelf();
  for (const bad of ["{", "null", "{}", '{"game":1}']) {
    store.data.set("psc.start", bad);
    assert.equal(readStart(store), null);
  }
  const picture = new Uint32Array(320 * 224).fill(0xff000000);
  assert.equal(litPicture(picture), false);
  picture.fill(0xff0000e0, 320 * 100, 320 * 101);
  assert.equal(litPicture(picture), true);
});

test("on the page: a start that hangs before the player is told with its code; the controller leads to the list and the next opening is clean", async (t) => {
  openPage({ builtIn: true });
  const scope = globalThis as unknown as Record<string, Record<string, unknown>>;
  scope.localStorage.removeItem = (k: string) => void delete page.stored[k];
  const codes: string[] = [];
  let end = "CRASH";
  Object.assign(scope.megadriveApp, {
    appVersion: () => "0.71",
    startCode: (c: string) => codes.push(c),
    pageEnd: () => end,
    deviceLine: () => "AYN Thor, Android 13, WebView 124",
  });
  let now = 0;
  t.mock.method(performance, "now", () => now);
  t.mock.timers.enable({ apis: ["setInterval"] });
  beginStart({ game: "aladdin", title: "Aladdin", copy: "D21C085B" }, false);
  // Left as it is now, the next opening says what the app saw.
  assert.equal(lastStart("")?.code, "0.71/A/aladdin/D21C085B/1/CRASH");
  end = "";
  for (let i = 0; i < 50; i++) {
    now += 500;
    t.mock.timers.tick(500);
  }
  const said = page.dialogs.at(-1)!;
  assert.match(said.textContent, /Aladdin did not start properly/);
  assert.match(said.textContent, /0\.71\/A\/aladdin\/D21C085B\/1\/SLOW/);
  assert.match(said.textContent, /AYN Thor/);
  assert.match(problemHtml(), /1\/SLOW/);
  assert.ok(codes.includes("0.71/A/aladdin/D21C085B/1/FROZE"), "the app holds the code for a frozen page");
  await press("A");
  assert.equal(page.went, "/?choose=1");
  assert.equal(lastStart(""), null);
});
