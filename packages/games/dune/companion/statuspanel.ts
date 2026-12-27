// Dune's Status panel: the warnings first (mission.ts; a tap takes the top screen to the place),
// then the mission's spice quota and, for each house on the battlefield, its credits, power used
// against power made, units and buildings, read from work RAM (status.ts). The player's house first
// and marked; power shown in red when more is used than made (the game then turns the radar off).
// `statusLayout` and `drawStatus` are plain code, tested in Node.

import type { DuneViews } from "../artmap.ts";
import { columnEnds, drawWarnings, paperPanel } from "./pages.ts";
import type { Paper } from "./pages.ts";

export interface StatusLayout {
  quota: string;
  rows: { name: string; mine: boolean; credits: string; power: string; short: boolean; units: string; buildings: string }[];
  note: string;
}

export function statusLayout(view: DuneViews): StatusLayout {
  const s = view.status;
  if (!s?.on) return { quota: "", rows: [], note: "Shown on the battlefield." };
  const mine = s.houses.find((h) => h.mine);
  const quota =
    s.quota > 0 ? `Spice quota: ${s.quota} credits${mine ? ` (you have ${mine.credits})` : ""}` : "No spice quota on this mission.";
  return {
    quota,
    rows: s.houses.map((h) => ({
      name: h.name,
      mine: h.mine,
      credits: String(h.credits),
      power: `${h.powerUsed} / ${h.powerMade}`,
      short: h.powerUsed > h.powerMade,
      units: String(h.units),
      buildings: String(h.buildings),
    })),
    note: s.sandworms > 0 ? `Sandworms: ${s.sandworms}` : "",
  };
}

export function drawStatus(p: Paper, view: DuneViews): void {
  const s = statusLayout(view);
  if (!s.rows.length) {
    p.lines(s.note);
    return;
  }
  const warnings = view.warnings ?? [];
  drawWarnings(p, warnings, 4);
  if (!warnings.length) p.lines("Nothing needs you now.", "good");
  p.gap();
  const heads = ["Credits", "Power", "Units", "Buildings"];
  const cells = s.rows.map((r) => [r.credits, r.power, r.units, r.buildings]);
  const name = Math.max(...s.rows.map((r) => p.wide(r.name)));
  const cols = heads.map((h, c) => Math.max(p.wide(h), ...cells.map((r) => p.wide(r[c]!))));
  const between = Math.max(p.u * 0.4, (p.width - name - cols.reduce((a, b) => a + b, 0)) / cols.length);
  const right = columnEnds(name, between, cols);
  for (const [i, h] of heads.entries()) p.ends(h, right[i]!, p.y, "head");
  p.y += p.u;
  const h = p.u * 2;
  for (const [i, r] of s.rows.entries()) {
    p.rule();
    p.text(r.name, 0, p.mid(p.y, h), r.mine ? "lit" : "text");
    for (const [c, value] of cells[i]!.entries()) p.ends(value, right[c]!, p.mid(p.y, h), c === 1 && r.short ? "bad" : "figure");
    p.y += h;
  }
  p.rule();
  p.gap();
  p.lines("Power: used / made.", "head");
  p.lines(s.quota);
  p.lines(s.note);
}

export const statusPanel = paperPanel("status", "Status", drawStatus);
