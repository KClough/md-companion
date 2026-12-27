// The Race and Season pages as lists of marks in whole device pixels: plain, so a test can lay them out without a page.
// Letters are ten times their Size to the em. A box too small for a Size takes the next one down.
import { PLANETS } from "../memory.ts";
import { outlook, type Box, type Race, type Racer, type SeasonView } from "../race.ts";
import { ordinal } from "../shop.ts";

export type Mark =
  | { op: "text"; x: number; y: number; px: number; colour: string; text: string }
  | { op: "rect"; x: number; y: number; w: number; h: number; colour: string }
  | { op: "disc"; x: number; y: number; r: number; colour: string }
  | { op: "picture"; from: Box; x: number; y: number; w: number; h: number };
export type Measure = (text: string, px: number) => number;
export interface Page {
  marks: Mark[];
  size: number;
}

export const WHITE = "#eeeeee";
export const GOLD = "#eeaa00";
export const GREEN = "#35d04a";
export const RED = "#ff4b3e";
const WINE = "#660000";
const HOLLOW = "#4a4a55";
const DARK = "#0a0a0a";

const light = (colour: string): boolean => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(colour.slice(i, i + 2), 16));
  return r * 0.3 + g * 0.6 + b * 0.1 > 120;
};

class Sheet {
  readonly marks: Mark[] = [];
  widest = 0;
  readonly measure: Measure;
  constructor(measure: Measure) {
    this.measure = measure;
  }
  /** Words whose capitals stand between `y` and `y` + 0.7 em; returns where they end. */
  text(text: string, x: number, y: number, px: number, colour = WHITE): number {
    this.marks.push({ op: "text", x: Math.round(x), y: Math.round(y), px, colour, text });
    const end = x + this.measure(text, px);
    this.widest = Math.max(this.widest, end);
    return end;
  }
  right(text: string, x: number, y: number, px: number, colour = WHITE): void {
    this.text(text, x - this.measure(text, px), y, px, colour);
  }
  rect(x: number, y: number, w: number, h: number, colour: string): void {
    this.marks.push({
      op: "rect",
      x: Math.round(x),
      y: Math.round(y),
      w: Math.max(1, Math.round(w)),
      h: Math.max(1, Math.round(h)),
      colour,
    });
  }
  disc(x: number, y: number, r: number, colour: string): void {
    this.marks.push({ op: "disc", x: Math.round(x), y: Math.round(y), r, colour });
  }
  /** A disc with a word in its middle, dark on light paint and light on dark. */
  badge(text: string, x: number, y: number, r: number, px: number, paint: string, ring: string): void {
    this.disc(x, y, r, ring);
    this.disc(x, y, r * 0.86, paint);
    this.text(text, x - this.measure(text, px) / 2, y - px * 0.35, px, light(paint) ? DARK : "#ffffff");
  }
}

const armourColour = (racer: Racer): string => (racer.armour * 3 <= racer.full ? RED : racer.armour * 3 <= racer.full * 2 ? GOLD : GREEN);
/** Armour as blocks, one for each point of damage it still takes. */
function armour(sheet: Sheet, racer: Racer, x: number, y: number, w: number, h: number): void {
  const step = w / 12;
  for (let i = 0; i < racer.full; i++)
    sheet.rect(x + i * step, y, step - Math.max(2, step * 0.18), h, i < racer.armour ? armourColour(racer) : HOLLOW);
}

function thing(sheet: Sheet, kind: Race["things"][number]["kind"], x: number, y: number, r: number): void {
  if (kind === "cash") {
    sheet.disc(x, y, r, DARK);
    sheet.disc(x, y, r * 0.8, GREEN);
    sheet.rect(x - r * 0.15, y - r * 0.5, r * 0.3, r, DARK);
  } else if (kind === "fix") {
    sheet.rect(x - r, y - r, r * 2, r * 2, DARK);
    sheet.rect(x - r * 0.8, y - r * 0.8, r * 1.6, r * 1.6, "#ffffff");
    sheet.rect(x - r * 0.2, y - r * 0.6, r * 0.4, r * 1.2, "#e00000");
    sheet.rect(x - r * 0.6, y - r * 0.2, r * 1.2, r * 0.4, "#e00000");
  } else if (kind === "mine") {
    sheet.disc(x, y, r, "#ffffff");
    sheet.disc(x, y, r * 0.8, "#e00000");
    sheet.disc(x, y, r * 0.35, DARK);
  } else {
    sheet.disc(x, y, r, "#c8b4ff");
    sheet.disc(x, y, r * 0.75, "#1a1030");
  }
}
const LEGEND = [
  ["cash", "$1,000"],
  ["fix", "Repair"],
  ["mine", "Mine"],
  ["oil", "Oil"],
] as const;

/** One try at a Size; `tall` is what the words under the map take. */
function raceAt(
  race: Race,
  picture: boolean,
  width: number,
  height: number,
  size: number,
  measure: Measure,
): { sheet: Sheet; fits: boolean } {
  const sheet = new Sheet(measure);
  const [body, head] = [size * 10, size * 10 + 10];
  const pad = body * 0.35;
  let line = body * 1.35;
  const beside = width >= body * 26;
  const armsRows = Math.max(...race.arms.map((arms) => arms.length));
  const two = race.arms.length > 1;
  const legend = LEGEND.filter(([kind]) => race.things.some((t) => t.kind === kind));
  const armsHigh = two ? (armsRows + 1) * 2 * line * 0.8 : armsRows * line;
  const words = head * 1.3 + (beside ? Math.max(4 * line, armsHigh) : 4 * line + armsHigh + pad);
  // The map: as wide as the page, no taller than what the words leave.
  const { road } = race;
  const key = legend.length ? body * 1.2 : 0;
  const room = height - words - key - pad * 2;
  const scale = Math.min(width / road.w, room / road.h);
  const [w, h] = [Math.floor(road.w * scale), Math.floor(road.h * scale)];
  const x0 = Math.floor((width - w) / 2);
  if (picture) sheet.marks.push({ op: "picture", from: road, x: x0, y: 0, w, h });
  const at = (x: number, y: number): [number, number] => [x0 + (x - road.x) * scale, (y - road.y) * scale];
  const r = body * 0.62;
  for (const lying of race.things) thing(sheet, lying.kind, ...at(lying.x, lying.y), body * 0.3);
  // Room to spare opens the lines under the map.
  line += Math.min(body * 0.6, Math.max(0, height - Math.max(0, h) - key - words - pad * 4) / (beside ? 4 : 4 + armsRows));
  // The leader's mark over the ones behind, the player's own over all.
  const order = [...race.racers].filter((q) => !q.finished).sort((a, b) => Number(a.human) - Number(b.human) || b.place - a.place);
  for (const racer of order) {
    const [x, y] = at(racer.x, racer.y);
    if (racer.human) sheet.disc(x, y, r * 1.45, DARK);
    sheet.badge(
      race.waiting ? "" : String(racer.place),
      x,
      y,
      racer.human ? r * 1.3 : r,
      body,
      racer.paint,
      racer.human ? "#ffffff" : DARK,
    );
  }
  let y = Math.max(0, h) + pad;
  if (legend.length) {
    let x = pad;
    for (const [kind, name] of legend) {
      thing(sheet, kind, x + body * 0.35, y + body * 0.35, body * 0.32);
      x = sheet.text(name, x + body * 0.95, y, body) + body * 0.9;
    }
    y += key;
  }
  // The heading: lap and place.
  const mine = race.racers[0];
  sheet.rect(0, y, width, head * 1.15, WINE);
  const lap = (racer: Racer) => Math.min(race.laps, race.laps - racer.lapsLeft + 1);
  const top = y + head * 0.22;
  if (two) sheet.text(`${race.laps} laps`, pad, top, head);
  else {
    const end = sheet.text(mine.finished ? "Finished" : `Lap ${lap(mine)} of ${race.laps}`, pad, top, head);
    const place = race.waiting ? "Get ready" : `You are ${ordinal(mine.place)}`;
    // A narrow page keeps the place alone.
    const roomy = end + head + measure(place, head) <= width - pad;
    sheet.right(roomy ? place : race.waiting ? "" : ordinal(mine.place), width - pad, top, head, GOLD);
  }
  y += head * 1.3 + (line - body * 1.35) * 0.7;
  // The four cars by place.
  const split = beside ? Math.round(width * (two ? 0.62 : 0.6)) : width;
  const bar = Math.min(split * 0.3, body * 6);
  let rowY = y;
  for (const racer of [...race.racers].sort((a, b) => a.place - b.place)) {
    const middle = rowY + body * 0.35;
    sheet.badge(race.waiting ? "" : String(racer.place), pad + r, middle, r, body, racer.paint, racer.human ? "#ffffff" : HOLLOW);
    const end = sheet.text(racer.name, pad + r * 2 + body * 0.35, rowY, body, racer.human ? GOLD : WHITE);
    const status = racer.finished ? "Home" : `Lap ${lap(racer)}`;
    const barAt = split - pad - bar;
    const wide = Math.max(measure("Home", body), measure("Lap 8", body));
    const statusAt = barAt - body * 0.5 - wide;
    if (end > statusAt) sheet.widest = width + 1;
    sheet.text(status, statusAt, rowY, body);
    if (racer.armour) armour(sheet, racer, barAt, rowY - body * 0.02, bar, body * 0.74);
    else if (!racer.finished) sheet.text("Wreck", barAt, rowY, body, RED);
    rowY += line;
  }
  // What each player still has to fire on this lap.
  let armsY = beside ? y : rowY + pad;
  const armsX = beside ? split + body * 0.5 : pad;
  const armsLine = two ? line * 0.8 : line;
  race.arms.forEach((arms, p) => {
    if (two) {
      sheet.text(race.racers[p].name, armsX, armsY, body, GOLD);
      armsY += armsLine;
    }
    for (const arm of arms) {
      const end = sheet.text(arm.name, armsX, armsY, body);
      const count = `${arm.left}/${arm.each}`;
      const from = width - pad - measure(count, body);
      if (end + body * 0.3 > from) sheet.widest = width + 1;
      sheet.text(count, from, armsY, body, arm.left ? WHITE : RED);
      armsY += armsLine;
    }
  });
  return { sheet, fits: sheet.widest <= width && Math.max(rowY, armsY) <= height && room >= Math.min(height * 0.25, body * 5) };
}

export function racePage(race: Race, picture: boolean, width: number, height: number, size: number, measure: Measure): Page {
  for (let k = size; ; k--) {
    const { sheet, fits } = raceAt(race, picture, width, height, k, measure);
    if (fits || k <= 1) return { marks: sheet.marks, size: k };
  }
}

const dollars = (n: number): string => (n ? "$" + n.toLocaleString("en-US") : "No money");
const points = (n: number): string => (n ? `${n.toLocaleString("en-US")} points` : "No points");

function wrap(text: string, px: number, width: number, measure: Measure): string[] {
  const lines: string[] = [];
  for (const word of text.split(" ")) {
    const last = lines[lines.length - 1];
    if (last !== undefined && measure(`${last} ${word}`, px) <= width) lines[lines.length - 1] = `${last} ${word}`;
    else lines.push(word);
  }
  return lines;
}

function seasonAt(view: SeasonView, width: number, height: number, size: number, measure: Measure): { sheet: Sheet; fits: boolean } {
  const sheet = new Sheet(measure);
  const [body, head] = [size * 10, size * 10 + 10];
  const pad = body * 0.35;
  const left = view.races - view.run;
  const planet = `${PLANETS[view.planet]}, division ${view.division}`;
  const race = left > 0 ? `Race ${view.run + 1} of ${view.races}` : "Season over";
  const oneLine = measure(planet, head) + measure(race, head) + pad * 2 + head <= width;
  sheet.rect(0, 0, width, head * (oneLine ? 1.3 : 2.4), WINE);
  sheet.text(planet, pad, head * 0.3, head);
  if (oneLine) sheet.right(race, width - pad, head * 0.3, head, GOLD);
  else sheet.text(race, pad, head * 1.4, head, GOLD);
  let y = head * (oneLine ? 1.3 : 2.4) + body * 0.6;
  for (const player of view.players) {
    if (view.players.length > 1) {
      sheet.text(player.name, pad, y, body, GOLD);
      y += body * 1.2;
    }
    const score = `${player.have.toLocaleString("en-US")} of ${view.need.toLocaleString("en-US")} points`;
    sheet.text(score, pad, y, head);
    y += head * 1.1;
    const share = Math.min(1, player.have / view.need);
    sheet.rect(pad, y, width - pad * 2, body * 0.7, HOLLOW);
    if (share) sheet.rect(pad, y, (width - pad * 2) * share, body * 0.7, share < 1 ? GOLD : GREEN);
    y += body * 1.2;
    const said = outlook(player.have, view.need, left);
    for (const line of wrap(said.words, body, width - pad * 2, measure)) {
      sheet.text(line, pad, y, body, said.good ? WHITE : RED);
      y += body * 1.2;
    }
    y += body * 0.3;
  }
  sheet.rect(0, y, width, body * 0.1, WINE);
  y += body * 0.6;
  sheet.text("What a race brings", pad, y, body, GOLD);
  y += body * 1.4;
  view.places.forEach((place, i) => {
    const px = view.players.length > 1 ? body : head;
    sheet.text(ordinal(i + 1), pad, y, px, i ? WHITE : GOLD);
    const money = pad + measure("4th", px) + px;
    const end = sheet.text(dollars(place.money), money, y, px);
    const words = points(place.points);
    const at = Math.max(end + body, width - pad - measure("400 points", px));
    sheet.text(words, at, y, px);
    y += px * 1.3;
  });
  return { sheet, fits: sheet.widest <= width && y <= height + body * 0.4 };
}

export function seasonPage(view: SeasonView, width: number, height: number, size: number, measure: Measure): Page {
  for (let k = size; ; k--) {
    const { sheet, fits } = seasonAt(view, width, height, k, measure);
    if (fits || k <= 1) return { marks: sheet.marks, size: k };
  }
}
