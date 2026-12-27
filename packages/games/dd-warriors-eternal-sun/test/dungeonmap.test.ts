// The first-person map below ground: what stands ahead and the way back to the stairs, from the
// record of a walk by button presses, and the panel's own drawing on a stand-in page. Skipped
// without the game.
import assert from "node:assert/strict";
import { test } from "node:test";
import { Stub } from "./page.ts";
import type { PanelSize, PanelTools } from "../../../companion-kit/src/pagepanels.ts";
import { aheadOf, turnFor, turnSheet, wayBack } from "../../shared/crawlmap.ts";
import { kingAndLaboratory, toHall } from "../bot/castle.ts";
import { FLOOR_LOOK, bookPage, crawlLines, crawlOf } from "../companion/mapbook.ts";
import type { Book } from "../companion.ts";
import { Live, found } from "./live.ts";

const skip = found ? false : "the game is not here";
const SIZE: PanelSize = { width: 1200, height: 823, mm: 8.13 };

/** The books of the walk below ground, one for every press of the route that left the party on a floor. */
let walk: Book[] | null = null;
function below(): Book[] {
  if (walk) return walk;
  const g = new Live({ render: true });
  g.play(toHall);
  walk = [];
  for (const [frames, button] of kingAndLaboratory) {
    g.press(frames, button);
    const book = g.look();
    if (book.sheet && book.here !== null && book.here !== "land" && book.sheet.key === book.here && book.sheet.party)
      walk.push(JSON.parse(JSON.stringify(book)) as Book);
  }
  return walk;
}

test("below ground: ahead is the side the party faces, as the record has it", { skip }, () => {
  const books = below();
  assert.ok(books.length > 3, `the route walks below ground (${books.length} looks)`);
  const seen = new Set<string>();
  for (const book of books) {
    const sheet = book.sheet!;
    const crawl = crawlOf(sheet, book.notes);
    const at = sheet.squares.find((q) => q.x === sheet.party!.x && q.y === sheet.party!.y)!;
    assert.equal(at.how, "walked", "the party's own square is walked");
    assert.equal(aheadOf(crawl), at.sides![sheet.party!.facing]);
    seen.add(crawlLines(crawl)[0]);
  }
  assert.ok(seen.size >= 2, `more than one thing was ahead on the way: ${[...seen].join(" ")}`);
  for (const line of seen) assert.match(line, /^Ahead: (open|a wall|a door|a way through the wall)$/);
});

test("below ground: the way back leads over walked squares to the stairs, and is the same however the sheet is turned", { skip }, () => {
  const books = below();
  const far = books.findLast((b) => b.sheet!.ways.length > 0 && (wayBack(crawlOf(b.sheet!, b.notes))?.steps ?? 0) > 0);
  assert.ok(far, "somewhere on the route the party stands away from stairs it has found");
  const crawl = crawlOf(far.sheet!, far.notes);
  const way = wayBack(crawl)!;
  const walked = new Set(crawl.squares.filter((q) => q.how === "walked").map((q) => `${q.x},${q.y}`));
  for (const [x, y] of way.path.slice(0, -1)) assert.ok(walked.has(`${x},${y}`), `${x},${y} is walked`);
  // The stairs here lie behind a door, and the line says so.
  assert.equal(way.doors, 1);
  assert.match(crawlLines(crawl)[1], /, 1 door$/);
  assert.ok(crawl.stairs.some(([x, y]) => x === way.path.at(-1)![0] && y === way.path.at(-1)![1]));
  assert.match(crawlLines(crawl)[1], /^Way back: \d+ steps?, (north|east|south|west)/);
  const turned = turnSheet(crawl, turnFor(crawl, "facing"));
  assert.equal(turned.party!.facing, 0, "turned, the party faces up");
  assert.equal(wayBack(turned)!.steps, way.steps);
  // Squares only seen are darker than walked ones and lighter than the paper.
  assert.notEqual(FLOOR_LOOK.seen, FLOOR_LOOK.walked);
  assert.notEqual(FLOOR_LOOK.seen, FLOOR_LOOK.paper);
});

test("the panel below ground: the two lines, no plus or minus, and a button that turns the sheet", { skip }, () => {
  const books = below();
  const book = books.findLast((b) => b.sheet!.ways.length > 0 && (wayBack(crawlOf(b.sheet!, b.notes))?.steps ?? 0) > 0)!;
  const root = new Stub("div");
  const tools: PanelTools = { store: null, act() {}, redraw() {}, show() {} };
  const draw = () => bookPage(root as unknown as HTMLElement, book, { view: null, draw() {} }, SIZE, tools, { art: {}, at: null });
  draw();
  assert.match(root.textContent, /Ahead: /);
  assert.match(root.textContent, /Way back: \d+ step/);
  // What the colours mean is behind the Journal button, so that the map and its one large line keep the page.
  assert.doesNotMatch(root.textContent, /Amber: a door|Gold dots/);
  assert.doesNotMatch(root.textContent, /squares? walked/, "nothing is counted below ground");
  root.querySelector('[data-k="journal"]')!.fire("click");
  assert.match(root.textContent, /Amber: a door, which may be locked\. .*Gold dots: the way back\./);
  assert.doesNotMatch(root.textContent, /squares? walked/, "nor on the Journal page");
  root.querySelector('[data-k="back"]')!.fire("click");
  const buttons = root.all().filter((e) => e.tag === "button");
  assert.ok(!buttons.some((b) => ["+", "-", "−"].includes(b.textContent.trim())), "no plus and minus");
  const heading = root.querySelector('[data-k="heading"]')!;
  assert.equal(heading.textContent, "North");
  heading.fire("click");
  assert.equal(root.querySelector('[data-k="heading"]')!.textContent, "Facing");
  assert.ok(root.querySelector("canvas"), "the sheet is still there, turned");
  root.querySelector('[data-k="heading"]')!.fire("click");
  assert.equal(root.querySelector('[data-k="heading"]')!.textContent, "North");
});
