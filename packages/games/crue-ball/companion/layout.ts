// The words of the Table page, line by line, so that a test can read them.
import type { Goal, Mission } from "../mission.ts";

export interface Line {
  kind: "title" | "head" | "goal" | "how" | "note";
  text: string;
  /** At the right end. */
  more?: string;
  done?: boolean;
  /** The ring its targets wear on the table. */
  ring?: "gate" | "bonus" | "sign";
}

export const points = (value: number): string => value.toLocaleString("en-US");

function goal(lines: Line[], g: Goal, ring: Line["ring"], explain: boolean): void {
  lines.push({ kind: "goal", text: g.name, more: g.done ? "done" : g.left, done: g.done, ring });
  if (!explain || g.done) return;
  if (g.how) lines.push({ kind: "how", text: g.how });
  const pays = [g.each && `${points(g.each)} each`, g.pays && (g.each ? `${points(g.pays)} for all` : points(g.pays))].filter(Boolean);
  if (pays.length) lines.push({ kind: "how", text: `Pays ${pays.join(", ")}` });
}

/** Every goal has a line; only what is under way is explained, so that the page never fills up. */
export function lines(m: Mission): Line[] {
  const out: Line[] = [{ kind: "title", text: `Level ${m.level}`, more: m.times > 1 ? `points x${m.times}` : "" }];
  out.push({ kind: "head", text: m.gate === "shut" ? "To open the gate" : "To the next level", ring: "gate" });
  const next = m.goals.findIndex((g) => !g.done);
  // Where the ball can work at several things at once, each of them that has a target standing is explained.
  let explained = 0;
  m.goals.forEach((g, i) => {
    const explain = !g.done && (i === next || g.spots.length > 0) && explained < 2;
    if (explain) explained++;
    goal(out, g, "gate", explain);
  });
  if (m.bonus) {
    out.push({ kind: "head", text: "To the bonus stage", ring: "bonus" });
    goal(out, m.bonus, "bonus", true);
  }
  if (m.signs) {
    out.push({ kind: "head", text: "To higher points", ring: "sign" });
    goal(out, m.signs, "sign", m.goals.length + (m.bonus ? 1 : 0) < 5);
  }
  if (m.extraBallAt !== null) out.push({ kind: "note", text: `Extra ball at ${points(m.extraBallAt)}` });
  return out;
}
