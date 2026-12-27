// SPDX-License-Identifier: GPL-3.0-only
//! The second screen of Shadow Dancer: the ground of the stage in the game's own tiles, the player's place, and, once
//! asked for, the hostages who are left and what each gives.

use crate::map::{self, Plan, PAGE};
use crate::resting::{LIST, OVER};
use mdpages::artmap::{brightness, Builder, Facts, Pace};
use mdpages::map::{At, Follow, Folding, Map, MapView, Open};
use mdpages::ui::{when, Colour, Gesture, Page, Pen};
use mdpages::{Act, Console, Entry, Game, Kept, Room, Style};
use shared::watched::Watched;
use shared::{serde_json, Bytes, View};

const PLAYER_X: i32 = 0x1360;
const PLAYER_Y: i32 = 0x1362;
const CAMERA_X: i32 = 0x1f84;
const CAMERA_Y: i32 = 0x1f86;
/// Kinds in the stage's list: a hostage, the one who makes the weapon stronger, and a life nobody can see.
const HOSTAGE: i32 = 0x58;
const POWER: i32 = 0x59;
const LIFE: i32 = 0x75;
/// What a hostage gives, by round, stage and the hostage's own number; then what each of those is worth.
const GIVES: i32 = 0x9c26;
const WORTH: [&str; 8] =
    ["500 points", "1,000 points", "2,000 points", "4,000 points", "8,000 points", "8,000 points", "1 UP", "2 UP"];

#[derive(Clone, Copy)]
pub struct Captive {
    pub x: i32,
    pub y: i32,
    pub gives: &'static str,
}
say::fields!(Captive { x, y, gives });

/// The stage's part of the plan in pixels: between its ends, without the rows of filling above and under it.
#[derive(Clone, Copy)]
struct Stretch {
    left: i32,
    top: i32,
    width: i32,
    height: i32,
}

fn stretch(rom: &[u8], ram: &[u8]) -> Option<Stretch> {
    let stage = map::stage(ram).filter(|_| map::same_code(rom))?;
    let ground = Plan::read(rom, ram, 0);
    if ground.width == 0 || ground.height == 0 {
        return None;
    }
    let [left, right] = map::ends(rom, stage);
    let [first, after] = map::rows(rom, stage);
    Some(Stretch { left, top: first * PAGE, width: right - left, height: (after - first) * PAGE })
}

/// Places are pixels of the picture of the stage.
pub struct Position {
    /// Eight to a round, counted from 0.
    pub stage: i32,
    pub x: i32,
    pub y: i32,
    pub screen_x: i32,
    pub screen_y: i32,
    /// Hostages still to be freed.
    pub captives: Vec<Captive>,
    /// Lives nobody can see, still there.
    pub lives: Vec<Captive>,
}
say::fields!(Position { stage, x, y, screen_x, screen_y, captives, lives });

pub struct Seen {
    pub at: Option<Position>,
}
say::fields!(Seen { at });

fn position(rom: &[u8], ram: &[u8]) -> Option<Position> {
    let r = stretch(rom, ram)?;
    let stage = map::stage(ram)?;
    // Things count their height from another line than the plan does; the camera has both.
    let down = Plan::read(rom, ram, 0).y - ram.s16(CAMERA_Y) - r.top;
    let (mut captives, mut lives) = (Vec::new(), Vec::new());
    for i in 0..64 {
        let at = LIST + i * 8;
        if ram.u16(at) == 0xffff {
            break;
        }
        let kind = ram.u8(at + 2);
        if ram.u8(at) & OVER != 0 || ![HOSTAGE, POWER, LIFE].contains(&kind) {
            continue;
        }
        let own = ram.u8(at + 3) >> 4 & 7;
        let worth = if kind == LIFE { own } else { rom.u8(GIVES + (stage >> 3) * 16 + (stage & 7) * 8 + own) };
        let gives = if kind == POWER { "Power up" } else { WORTH[(worth & 7) as usize] };
        let captive = Captive { x: ram.s16(at + 4) - r.left, y: ram.s16(at + 6) + down, gives };
        if kind == LIFE { &mut lives } else { &mut captives }.push(captive);
    }
    captives.sort_by_key(|c| c.x);
    lives.sort_by_key(|c| c.x);
    Some(Position {
        stage,
        x: ram.s16(PLAYER_X) - r.left,
        y: ram.s16(PLAYER_Y) + down,
        screen_x: ram.s16(CAMERA_X) - r.left,
        screen_y: ram.s16(CAMERA_Y) + down,
        captives,
        lives,
    })
}

#[derive(Default)]
pub struct Reader;

impl View for Reader {
    type Seen = Seen;

    fn read(&mut self, rom: &[u8], ram: &[u8], _frame: u64) -> Seen {
        Seen { at: position(rom, ram) }
    }
}

/// The ground alone: what is behind it moves at a speed of its own.
#[derive(Default)]
struct Ground {
    plan: Plan,
    left: i32,
    top: i32,
}

impl Facts for Ground {
    fn key(&mut self, c: &Console) -> String {
        map::stage(c.ram).map_or(String::new(), |stage| format!("stage {stage}"))
    }

    fn size(&mut self, c: &Console) -> Option<[usize; 2]> {
        let r = stretch(c.rom, c.ram)?;
        (self.plan, self.left, self.top) = (Plan::read(c.rom, c.ram, 0), r.left, r.top);
        Some([r.width as usize, r.height as usize])
    }

    fn in_play(&mut self, c: &Console) -> bool {
        map::same_code(c.rom) && c.ram.u8(0xcb0) & 3 == 3 && c.vdp.reg[1] & 0x40 != 0 && map::stage(c.ram).is_some()
    }

    fn cell(&self, c: &Console, _layer: usize, x: i32, y: i32) -> u16 {
        self.plan.entry(c.rom, x + self.left / 8, y + self.top / 8) as u16
    }

    /// Flames and water go round in the other three palettes all the time; the first fades in with them.
    fn colours(&self, c: &Console) -> u32 {
        brightness(&c.vdp.cram[..16])
    }
}

/// What can be pressed.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Ask {
    Map,
    /// Where the hostages are.
    Show,
}

/// Name in `Kept`: whether the player asked where the hostages are.
const SHOWN: &str = "hostages-shown";

pub fn earlier(record: &mut dyn FnMut(&str) -> Option<Vec<u8>>, kept: &mut Kept) {
    if let Some(bytes) = record(SHOWN) {
        let on = bytes.first() == Some(&1) || serde_json::from_slice::<bool>(&bytes).unwrap_or(false);
        kept.fill(SHOWN, if on { "on" } else { "off" });
    }
}

const STYLE: &str = "
.sd { display: flex; flex-direction: column; height: 100%; font-size: calc(var(--mm) * 5.4); line-height: 1.15; color: #ffffff; }
.sd .room { flex: 1; min-height: 0; }
.sd .wait { padding: 1em; }
.sd .below { flex: none; box-sizing: border-box; padding: calc(var(--mm) * 1) calc(var(--mm) * 1.5); }
.sd .row { display: flex; align-items: center; justify-content: space-between; gap: calc(var(--mm) * 3); min-height: calc(var(--mm) * 13); }
.sd .left { display: flex; gap: calc(var(--mm) * 1.5); }
.sd .left b { color: #ffe25b; }
.sd button { flex: none; min-height: calc(var(--mm) * 12); padding: 0 calc(var(--mm) * 4); font-weight: bold; color: #ffffff; background: #7a1f1a; border: 2px solid #ffb9a8; border-radius: calc(var(--mm) * 2); }
.sd button.on { background: #1c4a2c; border-color: #5dff8a; }
.sd .gives { display: grid; grid-template-columns: 1fr 1fr; gap: calc(var(--mm) * 0.8) calc(var(--mm) * 3); padding-top: calc(var(--mm) * 1); }
.sd .gives div { display: flex; gap: calc(var(--mm) * 2); }
.sd .gives b { min-width: calc(var(--mm) * 6.5); color: #ffe25b; }
.sd .gives .best, .sd .gives .best b { color: #5dff8a; }
";

/// The map's own letters, in layout units: Size 4 on the handheld's second screen.
const LETTER: f32 = 5.2;
/// Seconds until the map goes back to the player.
const HOLD: f64 = 4.0;
const WHITE: Colour = [255; 4];
const BLACK: Colour = [0, 0, 0, 255];
const PLAYER: Colour = [0xff, 0x4a, 0x3d, 255];
const BEST: Colour = [0x5d, 0xff, 0x8a, 255];
const POINTS: Colour = [0xff, 0xe2, 0x5b, 255];

/// A mark on the map and its line under it.
struct Line {
    mark: String,
    text: String,
    at: Captive,
    /// Something other than points.
    best: bool,
}

/// What the map marks and the list under it says, from the start of the stage to its end.
fn lines(at: &Position) -> Vec<Line> {
    let best = |c: &Captive| !c.gives.ends_with("points");
    let captives = at.captives.iter().enumerate();
    let captives = captives.map(|(i, c)| Line { mark: (i + 1).to_string(), text: c.gives.into(), at: *c, best: best(c) });
    let lives = at.lives.iter().map(|c| Line { mark: "?".into(), text: format!("{}, hidden", c.gives), at: *c, best: true });
    captives.chain(lives).collect()
}

fn dot(pen: &mut Pen, to: &At, x: i32, y: i32, radius: f32, fill: Colour, ratio: f32) -> [f32; 2] {
    let [px, py] = to.mark([x as f32, y as f32], radius);
    pen.circle(px, py, radius + ratio / 2.0, 0.0, BLACK);
    pen.circle(px, py, radius - ratio / 2.0, 0.0, fill);
    [px, py]
}

fn marks(pen: &mut Pen, to: &At, room: &Room, at: &Position, shown: &[Line]) {
    let (ratio, letter) = (room.ratio, LETTER * room.unit);
    to.frame(pen, [at.screen_x as f32, at.screen_y as f32, 320.0, 224.0], 1.5 * ratio, WHITE);
    dot(pen, to, at.x, at.y - 24, letter * 0.4, PLAYER, ratio);
    for line in shown {
        let fill = if line.best { BEST } else { POINTS };
        let [x, y] = dot(pen, to, line.at.x, line.at.y - 16, letter * 0.62, fill, ratio);
        let width = pen.width_of(&line.mark, letter);
        pen.text(&line.mark, x - width / 2.0, y + letter * 0.35, letter, BLACK);
    }
}

pub struct Pages {
    pub watched: Watched<Reader>,
    builder: Builder<Ground>,
    view: MapView,
    show: bool,
}

type P<'a> = Page<'a, Act<Ask>>;

impl Pages {
    /// `ratio` is that of the screen; `run` any number, another one each time the program runs.
    pub fn new(kept: &Kept, ratio: f32, run: u32) -> Pages {
        Pages {
            watched: Watched::new(Reader),
            builder: Builder::new(Ground::default(), Pace::default(), run),
            view: MapView::new(ratio),
            show: kept.is_on(SHOWN, false),
        }
    }
}

impl Game for Pages {
    type Ask = Ask;

    const STYLE: Style = Style { sheets: &[STYLE], letters: [5.2, 6.4], look: &[] };

    fn after_frame(&mut self, c: &Console, _kept: &mut Kept) {
        self.watched.after_frame(c);
        self.builder.after_frame(c);
    }

    fn entries(&self) -> Vec<Entry> {
        vec![Entry::new("map", "Map")]
    }

    fn page<'a>(&'a self, _id: &str, room: Room<'a>, p: &mut P<'a>) {
        let Some(seen) = self.watched.seen() else { return };
        p.el("div", &["sd"], |p| {
            let Some(at) = &seen.at else {
                return p.say("div", &["wait"], "Start a stage to see its map.");
            };
            let key = format!("stage {}#", at.stage);
            let Some(picture) = self.builder.picture().filter(|picture| picture.key.starts_with(&key)) else {
                return p.say("div", &["wait"], "Drawing the stage…");
            };
            let show = self.show;
            p.grip(&["room"], Act::Do(Ask::Map), move |pen| {
                let target = Some([at.x as f32, at.y as f32]);
                let map = Map { follow: Follow::After(HOLD), fold: Folding::Far, ..Map::new(&picture.key, &picture.land, target, Open::Fit) };
                let shown = if show { lines(at) } else { Vec::new() };
                self.view.draw(pen, room.now, &map, |pen, to| marks(pen, to, &room, at, &shown));
            });
            let list = lines(at);
            // A guardian's room has nobody to free.
            if list.is_empty() {
                return;
            }
            p.el("div", &["below"], |p| {
                p.el("div", &["row"], |p| {
                    p.el("div", &["left"], |p| {
                        if at.captives.is_empty() {
                            p.text("Every hostage is free");
                        } else {
                            p.say("span", &[], "Hostages left:");
                            p.say("b", &[], &at.captives.len().to_string());
                        }
                    });
                    p.button(&[when(show, "on")], Act::Do(Ask::Show), |p| {
                        p.text(if show { "Hide where they are" } else { "Show where they are" });
                    });
                });
                if show {
                    p.el("div", &["gives"], |p| {
                        for line in &list {
                            p.el("div", &[when(line.best, "best")], |p| {
                                p.say("b", &[], &line.mark);
                                p.say("span", &[], &line.text);
                            });
                        }
                    });
                }
            });
        });
    }

    fn ask(&mut self, ask: Ask, kept: &mut Kept) -> Option<&'static str> {
        if ask == Ask::Show {
            self.show = !self.show;
            kept.turn(SHOWN, self.show);
        }
        None
    }

    fn moved(&mut self, _ask: Ask, gesture: Gesture, now: f64) {
        self.view.moved(gesture, now);
    }

    fn set_state(&mut self, _state: &str, _frame: u64) {
        self.builder.reset();
    }

    fn moving(&self, now: f64) -> bool {
        self.view.moving(now)
    }
}
