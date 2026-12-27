// Drawing Shining in the Darkness's panels: the 32x32 labyrinth automap and the party card.
// Browser only; shared by the PC companion column (page.ts) and the no-server panels
// (pagepanels.ts).

import type { MapMark } from "../labyrinth.ts";
import { turnSquare } from "../../shared/crawlmap.ts";
import { FACING_NAMES } from "../panels.ts";
import type { AutomapView, Facing, PartyView } from "../panels.ts";
import { BACK_COLOUR, MARK_COLOUR } from "./pages.ts";

const TIP: Record<Facing, [number, number]> = {
  N: [0, -1],
  E: [1, 0],
  S: [0, 1],
  W: [-1, 0],
};

/** What the player's choices add to the map: the marks with their letters, the way to the goal and the way back. */
export interface Places {
  marks: readonly MapMark[];
  path: readonly { x: number; y: number }[];
  back: readonly { x: number; y: number }[];
  family: string;
}

/** The map with direction `turn` (0 north to 3 west) up: squares, places and the party go round, letters stay upright. */
export function turnMap(v: AutomapView, shown: Places, turn: number): { map: AutomapView; shown: Places } {
  if (!turn || !v.on) return { map: v, shown };
  const at = <T extends { x: number; y: number }>(q: T): T => ({ ...q, ...turnSquare(q.x, q.y, v.width, v.height, turn) });
  const cells = Array.from<string>({ length: v.width * v.height });
  for (let y = 0; y < v.height; y++)
    for (let x = 0; x < v.width; x++) {
      const q = at({ x, y });
      cells[q.y * v.width + q.x] = v.cells[y * v.width + x]!;
    }
  const party = v.party && { ...at(v.party), facing: FACING_NAMES[(FACING_NAMES.indexOf(v.party.facing) - turn) & 3]! };
  return {
    map: { ...v, cells: cells.join(""), party },
    shown: { ...shown, marks: shown.marks.map(at), path: shown.path.map(at), back: shown.back.map(at) },
  };
}

/** Draws the 32x32 labyrinth floor grid onto a canvas context, `cell` pixels per square. */
export function drawAutomap(ctx: CanvasRenderingContext2D, v: AutomapView, cell: number, shown: Places | null = null): void {
  const w = v.width * cell;
  const h = v.height * cell;
  ctx.fillStyle = "#0b0d12";
  ctx.fillRect(0, 0, w, h);
  if (!v.on || v.cells.length < v.width * v.height) return;

  // A wall is seen once a square beside it, or at its corner, has been walked.
  const walked = (x: number, y: number) => {
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (v.cells[(y + dy) * v.width + x + dx] === ",") return true;
    return false;
  };

  for (let y = 0; y < v.height; y++) {
    const py = y * cell;
    for (let x = 0; x < v.width; x++) {
      const code = v.cells[y * v.width + x];
      if (code === " ") continue;
      const px = x * cell;

      if (code === "#") {
        const seen = walked(x, y);
        ctx.fillStyle = seen ? "#7a859c" : "#262b36";
        ctx.fillRect(px, py, cell, cell);
        if (seen && cell >= 4) {
          ctx.fillStyle = "#98a3ba";
          ctx.fillRect(px, py, cell, 1);
          ctx.fillRect(px, py, 1, cell);
        }
        continue;
      }

      // The floor: bright where walked, nearly black where not.
      ctx.fillStyle = code === "," ? "#3e6bb0" : "#0d1016";
      ctx.fillRect(px, py, cell, cell);

      if (code === "." || code === ",") continue;

      const pad = Math.max(1, Math.floor(cell * 0.16));
      const inner = Math.max(1, cell - pad * 2);

      if (code === "d" || code === "l") {
        ctx.fillStyle = code === "l" ? "#e09840" : "#5bb4e5";
        ctx.fillRect(px + pad, py + pad, inner, inner);
      } else if (code === "u" || code === "v") {
        ctx.fillStyle = code === "u" ? "#5fd07a" : "#e57350";
        ctx.fillRect(px + pad, py + pad, inner, inner);
        if (cell >= 6) {
          ctx.fillStyle = "#0b0d12";
          ctx.beginPath();
          const cx = px + cell / 2;
          if (code === "u") {
            ctx.moveTo(cx, py + pad + 1);
            ctx.lineTo(px + cell - pad - 1, py + cell - pad - 1);
            ctx.lineTo(px + pad + 1, py + cell - pad - 1);
          } else {
            ctx.moveTo(cx, py + cell - pad - 1);
            ctx.lineTo(px + cell - pad - 1, py + pad + 1);
            ctx.lineTo(px + pad + 1, py + pad + 1);
          }
          ctx.closePath();
          ctx.fill();
        }
      } else if (code === "c") {
        ctx.fillStyle = "#f0c446";
        ctx.fillRect(px + pad, py + pad, inner, inner);
      } else if (code === "o") {
        ctx.strokeStyle = "#8a7f5c";
        ctx.lineWidth = Math.max(1, Math.floor(cell * 0.12));
        ctx.strokeRect(px + pad + 0.5, py + pad + 0.5, Math.max(1, inner - 1), Math.max(1, inner - 1));
      } else if (code === "f") {
        ctx.fillStyle = "#48d8e8";
        ctx.beginPath();
        ctx.arc(px + cell / 2, py + cell / 2, Math.max(1.5, cell * 0.34), 0, Math.PI * 2);
        ctx.fill();
      } else if (code === "p") {
        ctx.fillStyle = "#9858c8";
        ctx.beginPath();
        ctx.arc(px + cell / 2, py + cell / 2, Math.max(1.5, cell * 0.32), 0, Math.PI * 2);
        ctx.fill();
      } else if (code === "s") {
        ctx.fillStyle = "#9586c4";
        ctx.fillRect(px + pad, py + pad, inner, inner);
      }
    }
  }

  if (shown) drawPlaces(ctx, shown, cell);

  if (v.party) {
    const cx = v.party.x * cell + cell / 2;
    const cy = v.party.y * cell + cell / 2;
    const d = Math.max(2, cell * 0.42);
    const [dx, dy] = TIP[v.party.facing] ?? [0, -1];
    const tx = dx * d;
    const ty = dy * d;
    ctx.fillStyle = "#ffffff";
    ctx.strokeStyle = "#0b0d12";
    ctx.lineWidth = Math.max(1, cell * 0.12);
    ctx.beginPath();
    ctx.moveTo(cx + tx, cy + ty);
    ctx.lineTo(cx - tx - ty * 0.72, cy - ty + tx * 0.72);
    ctx.lineTo(cx - tx + ty * 0.72, cy - ty - tx * 0.72);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
}

/** The way as a green line through the squares, the way back as gold steps, and each mark's letter on its colour. */
function drawPlaces(ctx: CanvasRenderingContext2D, { marks, path, back, family }: Places, cell: number): void {
  const thick = Math.max(2, Math.round(cell * 0.3));
  const edge = Math.floor((cell - thick) / 2);
  ctx.fillStyle = MARK_COLOUR.way;
  path.forEach(({ x, y }, i) => {
    const next = path[i + 1] ?? { x, y };
    ctx.fillRect(
      Math.min(x, next.x) * cell + edge,
      Math.min(y, next.y) * cell + edge,
      Math.abs(next.x - x) * cell + thick,
      Math.abs(next.y - y) * cell + thick,
    );
  });
  ctx.fillStyle = BACK_COLOUR;
  for (const { x, y } of back.slice(1)) ctx.fillRect(x * cell + edge, y * cell + edge, thick, thick);
  // Whole steps of the game's letters, as tall as the square takes.
  const px = Math.max(1, Math.floor(cell / 7)) * 10;
  ctx.font = `${px}px ${family}`;
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  for (const m of marks) {
    ctx.fillStyle = MARK_COLOUR[m.kind];
    ctx.fillRect(m.x * cell, m.y * cell, cell, cell);
    ctx.fillStyle = "#000000";
    ctx.fillText(
      m.letter,
      Math.round(m.x * cell + (cell - ctx.measureText(m.letter).width) / 2),
      Math.round(m.y * cell + (cell - px * 0.8) / 2 + px * 0.7),
    );
  }
}

/** Draws the goal line, the active party members (name, level, HP, MP, condition) and party gold. */
export function drawParty(host: HTMLElement, party: PartyView): void {
  host.replaceChildren();
  if (!party.on || party.members.length === 0) {
    const off = document.createElement("div");
    off.className = "note";
    off.textContent = "Not in play: the party card fills once an adventure starts.";
    host.append(off);
    return;
  }

  if (party.goal) {
    const goal = document.createElement("div");
    goal.className = "goal";
    goal.textContent = `Next: ${party.goal}`;
    host.append(goal);
  }

  for (const m of party.members) {
    const card = document.createElement("div");
    card.className = "member";

    const head = document.createElement("div");
    head.className = "head";
    const name = document.createElement("b");
    name.textContent = m.name;
    const meta = document.createElement("span");
    meta.className = "meta";
    const bad = m.condition !== "Good";
    meta.textContent = bad ? `Lv ${m.level}  ${m.condition}` : `Lv ${m.level}`;
    if (bad) meta.classList.add(m.condition === "Dead" ? "down" : "warn");
    head.append(name, meta);
    card.append(head);

    const bars = document.createElement("div");
    bars.className = "bars";
    bars.append(makeBar("HP", m.hp, m.hpMax, m.hp === 0 ? "down" : m.hp * 4 <= m.hpMax ? "warn" : "hp"));
    if (m.mpMax > 0 || m.mp > 0) bars.append(makeBar("MP", m.mp, m.mpMax, "mp"));
    card.append(bars);

    host.append(card);
  }

  const gold = document.createElement("div");
  gold.className = "gold";
  gold.textContent = `Gold: ${party.gold}`;
  host.append(gold);
}

function makeBar(label: string, now: number, max: number, cls: string): HTMLElement {
  const row = document.createElement("div");
  row.className = `barrow ${cls}`;
  const tag = document.createElement("span");
  tag.className = "label";
  tag.textContent = label;
  const track = document.createElement("span");
  track.className = "bar";
  const fill = document.createElement("i");
  const pct = max > 0 ? Math.max(0, Math.min(100, Math.round((100 * now) / max))) : 0;
  fill.style.width = `${pct}%`;
  const text = document.createElement("em");
  text.textContent = `${now} / ${max}`;
  track.append(fill, text);
  row.append(tag, track);
  return row;
}
