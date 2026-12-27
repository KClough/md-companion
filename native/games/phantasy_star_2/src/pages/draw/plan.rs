// SPDX-License-Identifier: GPL-3.0-only
//! The whole floor of a dungeon: floor light, walls round it, what has not been seen dark. A floor far longer than the page
//! is folded into strips. "Ways" puts a letter on every stair, tube and pit, and tells the way on.

use super::P;
use crate::pages::read::maze::{floor_label, place_name, Box as Chest, Plan};
use crate::pages::Ask;
use mdpages::ui::{when, Colour, Land, Pen};
use mdpages::{Act, Room};
use shared::starpages::look::page;
use std::sync::Arc;

pub const STYLE: &str = "
.ps2-plan .top { display: flex; align-items: baseline; gap: calc(var(--u) * 2); flex: none; }
.ps2-plan .zone { flex: 1; min-height: 0; }
.ps2-plan .words { flex: none; min-height: 2.3em; }
.ps2-plan .way { color: #fff36b; }
";

const DARK: Colour = [0x07, 0x07, 0x0d, 255];
const INK: Colour = [0x06, 0x06, 0x0c, 255];
const YELLOW: Colour = [0xff, 0xf3, 0x6b, 255];
const WHITE: Colour = [255, 255, 255, 255];
/// By the digits of `Plan::cells`.
const CELLS: [Colour; 7] = [
    DARK,
    [0xd9, 0xb0, 0x71, 255],
    [0x3a, 0x44, 0x68, 255],
    [0xc9, 0x56, 0x6e, 255],
    [0x7a, 0x2f, 0x3a, 255],
    [0x4a, 0x2a, 0x4a, 255],
    [0x6d, 0x46, 0x30, 255],
];

/// The floor as a picture of one pixel for each cell.
pub fn picture(p: &Plan) -> Option<Arc<Land>> {
    let (width, digits) = (p.r#box.width as usize, p.cells.as_bytes());
    Land::from_picture(width, p.r#box.height as usize, |x, y| CELLS[usize::from(digits[y * width + x] - b'0').min(6)]).map(Arc::new)
}

/// Cells at the end of a strip that the next one shows again, and the pixels between two strips.
const OVERLAP: i32 = 2;
const GAP: i32 = 14;

/// How the plan lies in its room: `strips` below each other, or beside each other for a high floor.
#[derive(Clone, Copy, Debug, PartialEq)]
struct Fold {
    /// Pixels to a cell.
    k: i32,
    strips: i32,
    below: bool,
    /// Cells of the long side in a strip.
    part: i32,
    /// The floor's, in cells.
    size: [i32; 2],
}

impl Fold {
    fn best(size: [i32; 2], [w, h]: [i32; 2]) -> Fold {
        let [columns, rows] = size;
        let mut best: Option<Fold> = None;
        for (below, strips) in [(true, 1), (true, 2), (true, 3), (false, 2), (false, 3)] {
            let long = if below { columns } else { rows };
            let part = (long + OVERLAP * (strips - 1) + strips - 1) / strips;
            let gaps = (strips - 1) * GAP;
            let k = if below { (w / part).min((h - gaps) / (strips * rows)) } else { (h / part).min((w - gaps) / (strips * columns)) };
            // A fold must earn its break: a fifth larger at the least.
            if best.is_none_or(|b| k * 5 >= b.k * 6) {
                best = Some(Fold { k: k.max(1), strips, below, part, size });
            }
        }
        best.expect("one strip is always tried")
    }

    fn whole(&self) -> [i32; 2] {
        let [columns, rows] = self.size.map(|side| side * self.k);
        let (part, gaps) = (self.part * self.k, (self.strips - 1) * GAP);
        if self.below { [part, self.strips * rows + gaps] } else { [self.strips * columns + gaps, part] }
    }

    /// Where the first cell of the floor would lie for a strip to show its own part.
    fn corner(&self, strip: i32) -> [i32; 2] {
        let back = -strip * (self.part - OVERLAP) * self.k;
        let on = |side: i32| strip * (side * self.k + GAP);
        if self.below { [back, on(self.size[1])] } else { [on(self.size[0]), back] }
    }

    /// Left, top, width and height.
    fn strip(&self, strip: i32) -> [i32; 4] {
        let [x, y] = self.corner(strip);
        let [w, h] = self.size.map(|side| side * self.k);
        if self.below { [0, y, self.part * self.k, h] } else { [x, 0, w, self.part * self.k] }
    }

    /// The middle of a cell in every strip that shows it.
    fn places(&self, x: i32, y: i32) -> impl Iterator<Item = [f32; 2]> + '_ {
        let long = if self.below { x } else { y };
        let shows = move |n: &i32| (0..self.part).contains(&(long - n * (self.part - OVERLAP)));
        (0..self.strips).filter(shows).map(move |n| {
            let [left, top] = self.corner(n);
            [(left + x * self.k) as f32 + self.k as f32 / 2.0, (top + y * self.k) as f32 + self.k as f32 / 2.0]
        })
    }
}

/// A letter or a square on the plan: the middle and the size of its box.
struct Mark {
    text: String,
    ground: Colour,
    on: bool,
    /// The number of its action on the board.
    spot: Option<usize>,
    at: [f32; 2],
    size: [f32; 2],
}

/// Moves marks that cover each other apart, the shorter way, and keeps them on the plan; those from `movable` on stay.
fn spread(marks: &mut [Mark], movable: usize, room: [i32; 2]) {
    for _ in 0..24 {
        let mut moved = false;
        for i in 0..movable {
            for k in i + 1..marks.len() {
                let (a, b) = (&marks[i], &marks[k]);
                let over = [0, 1].map(|n| (a.size[n] + b.size[n]) / 2.0 - (a.at[n] - b.at[n]).abs());
                if over[0] <= 0.5 || over[1] <= 0.5 {
                    continue;
                }
                moved = true;
                let n = usize::from(over[0] >= over[1]);
                let by = over[n] * if a.at[n] < b.at[n] { -1.0 } else { 1.0 };
                let held = k >= movable;
                marks[i].at[n] += if held { by } else { by / 2.0 };
                if !held {
                    marks[k].at[n] -= by / 2.0;
                }
            }
        }
        for m in &mut marks[..movable] {
            let [w, h] = m.size;
            m.at = [m.at[0].min(room[0] as f32 - w / 2.0).max(w / 2.0), m.at[1].min(room[1] as f32 - h / 4.0).max(h / 2.0)];
        }
        if !moved {
            return;
        }
    }
}

/// How far a finger may be from the middle of a mark, in layout units.
const REACH: f32 = 9.0;

/// Where each mark is pressed: round its middle, and between two of them half way.
fn spots(marks: &[Mark], unit: f32) -> Vec<(usize, [f32; 4])> {
    let spots: Vec<(usize, [f32; 2])> = marks.iter().filter_map(|m| Some((m.spot?, m.at))).collect();
    let area = |&(spot, at): &(usize, [f32; 2])| {
        let mut sides = [0, 1].map(|n| [at[n] - REACH * unit, at[n] + REACH * unit]);
        for (_, other) in spots.iter().filter(|o| o.0 != spot) {
            let off = [0, 1].map(|n| other[n] - at[n]);
            let n = usize::from(off[0].abs() < off[1].abs());
            let half = at[n] + off[n] / 2.0;
            sides[n] = if off[n] < 0.0 { [sides[n][0].max(half), sides[n][1]] } else { [sides[n][0], sides[n][1].min(half)] };
        }
        let [[x0, x1], [y0, y1]] = sides;
        (spot, [x0, y0, x1 - x0, y1 - y0])
    };
    spots.iter().map(area).collect()
}

/// What each mark asks for when it is pressed: a letter shows the floor it leads to, a chest the way there.
fn asks(p: &Plan) -> Vec<Ask> {
    let signs = p.signs.iter().filter(|s| s.turn != "out").map(|s| Ask::Show(Some(s.at)));
    let chests = p.chests.iter().filter(|c| c.state != "open").map(|c| Ask::Chest(if c.on { None } else { Some(c.id) }));
    if p.ways { signs.chain(chests).collect() } else { Vec::new() }
}

fn marks(p: &Plan, f: &Fold, unit: f32, em: f32) -> Vec<Mark> {
    let side = 4.75 * unit;
    let mut all = Vec::new();
    let mut mark = |text: String, ground: u32, on: bool, spot: Option<usize>, [x, y]: [i32; 2], low: f32| {
        let long = text.chars().count().max(1) as f32;
        let bare = text.is_empty();
        let size = if bare { [em * 0.5; 2] } else { [side * (0.42 + 0.58 * long), side] };
        let ground = [(ground >> 16) as u8, (ground >> 8) as u8, ground as u8, 255];
        let low = if bare { 0.0 } else { low };
        all.extend(f.places(x, y).map(|at| Mark { text: text.clone(), ground, on, spot, at: [at[0], at[1] + low], size }));
    };
    for door in &p.doors {
        mark(String::new(), 0xff5d5d, false, None, [door.x, door.y], 0.0);
    }
    let mut next = 0;
    let mut number = |pressed: bool| {
        next += usize::from(pressed);
        (p.ways && pressed).then_some(next - usize::from(pressed))
    };
    for s in &p.signs {
        let ground = match (s.hole, s.turn) {
            (true, _) => 0xff8a8a,
            (_, "down") => 0xffb35c,
            (_, "out") => 0xffffff,
            _ => 0x7fe3ff,
        };
        let out = !s.hole && s.turn == "out";
        mark(s.letter.clone(), ground, s.on, number(s.turn != "out"), [s.x, s.y], if out { side * 0.4 } else { 0.0 });
    }
    for c in &p.chests {
        let open = c.state == "open";
        let text = if p.ways { c.n.to_string() } else { String::new() };
        mark(text, if open { 0x7b7f8c } else { 0xffe14a }, c.on, number(!open), [c.x, c.y], 0.0);
    }
    all
}

/// The floor in its strips with the way on, the marks and the party.
fn draw(pen: &mut Pen, p: &Plan, land: &Arc<Land>, unit: f32) {
    let f = Fold::best([p.r#box.width, p.r#box.height], [pen.width as i32, pen.height as i32]);
    let whole = f.whole();
    let [left, top] = [(pen.width as i32 - whole[0]) / 2, (pen.height as i32 - whole[1]) / 2].map(|side| side as f32);
    let k = f.k as f32;
    let thick = (k * 0.34).round().max(3.0);
    for strip in 0..f.strips {
        let [x, y] = f.corner(strip).map(|side| side as f32);
        let [sx, sy, sw, sh] = f.strip(strip).map(|side| side as f32);
        pen.within([left + sx, top + sy, sw, sh], |pen| {
            pen.land(land, None, [left + x, top + y, land.width() as f32 * k, land.height() as f32 * k], DARK);
            // Dark under light, so that it shows on any ground.
            for (wide, ink) in [(thick + 4.0, DARK), (thick, YELLOW)] {
                let middle = |cell: usize| [cell as i32 % p.r#box.width, cell as i32 / p.r#box.width].map(|at| (at as f32 + 0.5) * k);
                for step in p.route.iter().flat_map(|run| run.windows(2)) {
                    let (a, b) = (middle(step[0]), middle(step[1]));
                    let [x0, y0] = [0, 1].map(|n| (a[n].min(b[n]) - wide / 2.0).round());
                    let [w, h] = [0, 1].map(|n| (a[n] - b[n]).abs() + wide);
                    pen.fill(left + x + x0, top + y + y0, w, h, ink);
                }
            }
        });
    }
    if let Some(party) = p.party {
        let r = (k * 1.4).max(16.0);
        // 0 down, 4 up, 8 right, 12 left.
        let [ux, uy] = match party.facing {
            0 => [0.0, 1.0],
            8 => [1.0, 0.0],
            12 => [-1.0, 0.0],
            _ => [0.0, -1.0],
        };
        for [x, y] in f.places(party.x, party.y) {
            let point = |along: f32, side: f32| [left + x + along * ux + side * uy, top + y + along * uy - side * ux];
            let arrow = |grow: f32| {
                let (base, half) = (-r * 0.7 - grow, r * 0.825 + grow * 1.5);
                [point(r * 0.95 + grow * 2.0, 0.0), point(base, half), point(base, -half)]
            };
            pen.polygon(&arrow(0.0), DARK);
            pen.polygon(&arrow(-3.0), WHITE);
        }
    }
    let em = pen.size;
    let mut all = marks(p, &f, unit, em);
    let movable = all.len();
    if let Some(party) = p.party {
        let size = [4.75 * unit * 0.7; 2];
        all.extend(f.places(party.x, party.y).map(|at| Mark { text: String::new(), ground: DARK, on: false, spot: None, at, size }));
    }
    spread(&mut all, movable, whole);
    let all = &all[..movable];
    for m in all.iter().filter(|m| !m.on).chain(all.iter().filter(|m| m.on)) {
        let text = pen.width_of(&m.text, em);
        let [w, h] = if m.text.is_empty() { m.size } else { [(text + em * 0.16 + 2.0).max(em * 0.95), em + 2.0] }.map(f32::round);
        let [x, y] = [(left + m.at[0] - w / 2.0).round(), (top + m.at[1] - h / 2.0).round()];
        if m.on {
            pen.fill(x - 3.0, y - 3.0, w + 6.0, h + 6.0, YELLOW);
        }
        pen.fill(x, y, w, h, INK);
        pen.fill(x + 1.0, y + 1.0, w - 2.0, h - 2.0, m.ground);
        pen.text(&m.text, x + (w - text) / 2.0, y + h / 2.0 + (em * 0.37).round(), em, INK);
    }
    for (number, [x, y, w, h]) in spots(all, unit) {
        pen.spot(number, [left + x, top + y, w, h]);
    }
}

pub fn plan<'a>(p: &mut P<'a>, plan: &'a Plan, land: &'a Arc<Land>, goal: Option<&str>, room: Room) {
    let away = plan.map != plan.here;
    let unit = room.unit;
    page(p, "ps2-plan", false, |p| {
        p.el("div", &["top"], |p| {
            p.say("span", &["t5"], &plan.title);
            if away {
                let here = Some(floor_label(plan.here).to_string()).filter(|l| !l.is_empty()).unwrap_or_else(|| place_name(plan.here));
                p.say("span", &["cyan"], &format!("you: {here}"));
            }
        });
        p.board(&["zone"], asks(plan).into_iter().map(Act::Do), move |pen| draw(pen, plan, land, unit));
        p.el("div", &["words"], |p| words(p, plan, goal));
        p.el("div", &["ps2-nav"], |p| {
            let mut button = |words: &str, name: &str, ask: Option<Ask>| match ask {
                Some(ask) => p.button(&[name], Act::Do(ask), |p| p.text(words)),
                None => p.el("button", &["none"], |p| p.text(words)),
            };
            if away {
                button("Here", "", Some(Ask::Show(None)));
            } else {
                button("Near", "", Some(Ask::Whole(false)));
            }
            button("Ways", when(plan.ways, "set"), Some(Ask::Ways));
            button("Up", "", plan.above.map(|map| Ask::Show(Some(map))));
            button("Down", "", plan.below.map(|map| Ask::Show(Some(map))));
        });
    });
}

/// The lines under the plan.
fn words(p: &mut P, plan: &Plan, goal: Option<&str>) {
    if !plan.ways {
        if let Some(goal) = goal {
            return p.say("span", &["gold"], goal);
        }
        let seen = match plan.chests.iter().filter(|c| c.state != "open").count() {
            0 => String::new(),
            1 => " A chest seen here.".into(),
            n => format!(" {n} chests seen here."),
        };
        return p.text(&format!("Ways: where each stair leads.{seen}"));
    }
    if let Some(aim) = &plan.aim {
        let way = match aim.letters.split_first() {
            None => ": on this floor".into(),
            Some((next, rest)) => {
                let to = if plan.here != plan.map || aim.first.is_empty() { String::new() } else { format!(" to {}", aim.first) };
                let mut more: Vec<&str> = rest.iter().take(9).map(String::as_str).collect();
                more.extend((rest.len() > 9).then_some("..."));
                let then = if more.is_empty() { String::new() } else { format!(", then {}", more.join(" ")) };
                format!(": {next}{to}{then}")
            }
        };
        p.el("div", &[], |p| {
            p.say("span", &["way"], &aim.what);
            p.text(&way);
        });
    }
    let of = |state: &str| plan.chests.iter().filter(|c| c.state == state).collect::<Vec<&Chest>>();
    let (shut, locked) = (of("shut"), of("locked"));
    if !shut.is_empty() {
        p.el("div", &[], |p| listed(p, &shut));
    }
    if !locked.is_empty() {
        p.el("div", &[], |p| {
            p.text("SMALL KEY opens ");
            listed(p, &locked);
        });
    }
    let mut doors: Vec<&str> = Vec::new();
    for needs in plan.doors.iter().map(|d| d.needs).filter(|n| !n.is_empty()) {
        if !doors.contains(&needs) {
            doors.push(needs);
        }
    }
    if !doors.is_empty() {
        p.say("div", &[], &format!("Door: {}", doors.join(", ")));
    }
    if plan.aim.is_none() && shut.is_empty() && locked.is_empty() && doors.is_empty() {
        p.text("No chest left on this floor.");
    }
}

/// The chests' numbers and what they hold; a line never breaks inside one.
fn listed(p: &mut P, chests: &[&Chest]) {
    for (i, c) in chests.iter().enumerate() {
        p.say("span", &["gold"], &format!("{}{}", if i > 0 { "  " } else { "" }, c.n));
        p.text(&format!("\u{a0}{}", c.holds.replace(' ', "\u{a0}")));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn long_floors_are_folded() {
        let one = Fold::best([40, 30], [400, 300]);
        assert_eq!((one.k, one.strips, one.whole()), (10, 1, [400, 300]));
        let two = Fold::best([100, 10], [400, 300]);
        assert_eq!((two.strips, two.below), (3, true));
        // The cells shown twice are in two strips.
        assert_eq!(two.places(two.part - 1, 0).count(), 2);
        let [w, h] = two.whole();
        assert!(w <= 400 && h <= 300);
    }

    #[test]
    fn marks_move_apart() {
        let mark = |x: f32, spot| Mark { text: "A".into(), ground: DARK, on: false, spot, at: [x, 50.0], size: [20.0, 20.0] };
        let mut all = vec![mark(50.0, Some(0)), mark(55.0, Some(1))];
        spread(&mut all, 2, [200, 100]);
        assert!((all[0].at[0] - all[1].at[0]).abs() >= 19.0);
        let spots = spots(&all, 8.0);
        assert_eq!(spots[0].1[0] + spots[0].1[2], spots[1].1[0]);
    }
}
