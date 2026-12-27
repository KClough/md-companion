// SPDX-License-Identifier: GPL-3.0-only
//! What The Humans keeps of the level being played, in work RAM: its map of 32 x 20 squares, the people, the things and
//! the animals in it, the clock and the tribe.

use shared::Bytes;

/// A level is this many squares of 16 pixels, always.
pub const COLUMNS: i32 = 32;
pub const ROWS: i32 = 20;
pub const LEVEL_W: i32 = COLUMNS * 16;
pub const LEVEL_H: i32 = ROWS * 16;
/// The part of a level the console shows; the game's bar has the lines below.
pub const VIEW_W: i32 = 320;
pub const VIEW_H: i32 = 184;

const WORLD: i32 = 0x081a;
const VIEW_X: i32 = 0x0822;
const VIEW_Y: i32 = 0x0824;
const CHOSEN: i32 = 0x086a;
pub const THING_KINDS: i32 = 0x08a7;
const HUMANS: i32 = 0x08bc;
const THINGS: i32 = 0x095e;
/// The bytes of a human's and of a thing's record.
const RECORD: i32 = 0x12;
pub const MOST_HUMANS: i32 = 8;
const MOST_THINGS: i32 = 20;
/// How many people, things and markers there are, nine more than the things.
const THING_COUNT: i32 = 0x0868;
const SPRINGS: i32 = 0x0ad4;
const WITCH_DOCTOR: i32 = 0x3058;
const ROUTINE: i32 = 0x49f6;
/// The routines the game runs each frame: a level played with menus and boxes closed, a level paused, the title's menu
/// and the wheel of letters a password is dialled on.
const PLAYING: u32 = 0x3631a;
const PAUSED: u32 = 0x371d6;
const TITLE: u32 = 0x3f26e;
const PASSWORD: u32 = 0x392d2;
const CLIMBER: i32 = 0x4e38;
const LOST: i32 = 0x4220;
const BUSY: i32 = 0x421a;
const MAP: i32 = 0x422c;
/// Where every level's map lies ends before this.
const MAP_TOP: i32 = 0x4600;
const GOAL: i32 = 0x4240;
const ROPES: i32 = 0x4860;
const ROPE_BYTES: i32 = 0x1c;
const FLYERS: [i32; 2] = [0x48ce, 0x48e2];
const BEASTS: i32 = 0x48f6;
/// The box over a pause: its rows, the chosen one, and where in the screen's map the mark beside the first row is.
const BOX_ROWS: i32 = 0x4c59;
const BOX_ROW: i32 = 0x4c5a;
const BOX_PLACE: i32 = 0x4c62;
/// Its lines and two more: only the boxes with rows have six or more.
const BOX_LINES: i32 = 0x4c68;
const BAR_RISES: i32 = 0x4a26;
const LIST: i32 = 0x4b87;
const LISTS: i32 = 0x4b5c;
const CLOCK: i32 = 0x4ba4;
const RESERVE: i32 = 0x4bc2;
const PAD_EDGES: i32 = 0x4f14;
const PAD_HELD: i32 = 0x4f15;

/// What a human is doing, the game's own numbers.
pub mod doing {
    pub const RIGHT: i32 = 0;
    pub const LEFT: i32 = 1;
    pub const STANDING: i32 = 2;
    pub const RIDING: i32 = 0x0f;
    pub const TRAPPED: i32 = 0x1d;
    pub const DEAD: i32 = 0x1e;
}

/// The game's actions by its own numbers.
pub mod action {
    pub const LADDER: i32 = 1;
    pub const PICK: i32 = 2;
    pub const THROW: i32 = 3;
    pub const JUMP: i32 = 4;
    pub const WAVE: i32 = 5;
    pub const DROP: i32 = 6;
    pub const LOWER: i32 = 7;
    pub const RAISE: i32 = 8;
    pub const BURN: i32 = 9;
    pub const WHEEL: i32 = 10;
    pub const SPEAR: i32 = 11;
    pub const ROPE: i32 = 12;
}

/// The kinds of things, the game's own numbers.
mod kind {
    pub const PET: i32 = 2;
    pub const BUSH: i32 = 3;
    pub const WHEEL: i32 = 4;
    pub const SPEAR: i32 = 5;
    pub const TORCH: i32 = 6;
    pub const ROPE: i32 = 7;
    pub const DOOR: i32 = 9;
}

/// The squares people go to: a goal, and a plate that keeps a door open while enough stand on it.
const GOAL_SQUARE: i32 = 0xa8;
const PLATE: i32 = 0xba;
/// How many it takes for that.
const PLATE_NEEDS: i32 = 0x423e;
const NEEDED: i32 = 0x4542;
const DOCTORS_BAG: i32 = 0x471c;
const BAG_BYTES: i32 = 12;
const DOCTORS_LIST: i32 = 5;

/// The game's tables of how a human and what it holds are drawn: by the human's frame, then by that and the thing.
const HOLD_LOOKS: i32 = 0x313c0;
const THING_LOOKS: i32 = 0x313b6;
const HOLD_KINDS: i32 = 0x314da;
const HOLD_PLACES: i32 = 0x315b6;
const BEAST_DOWN: i32 = 39;
const FLYER_DOWN: i32 = 8;

#[derive(Clone, Copy)]
pub struct Human {
    /// Its place in the game's list (0 to 7).
    pub at: i32,
    /// The left and top of its picture, in level pixels; it is 16 wide and 24 high.
    pub x: i32,
    pub y: i32,
    pub doing: i32,
    /// The kind of the thing it holds, 0 for none.
    pub holds: i32,
}

pub fn map_at(ram: &[u8]) -> i32 {
    ram.u16(MAP + 2)
}

/// The squares of the level's map, row by row.
pub fn map(ram: &[u8]) -> &[u8] {
    ram.get(map_at(ram) as usize..(map_at(ram) + COLUMNS * ROWS) as usize).unwrap_or(&[])
}

/// A level is on the screen, played or in a pause.
pub fn in_level(ram: &[u8]) -> bool {
    matches!(ram.u32(ROUTINE), PLAYING | PAUSED)
        && ram.u16(MAP) == 0xff
        && (GOAL..=MAP_TOP - COLUMNS * ROWS).contains(&map_at(ram))
        && ram.u8(LOST) != 0
        && (1..=6).contains(&world(ram))
}

/// A box with rows to choose from, or one that only waits for a button (no rows). The rows are 16 lines apart from
/// `top` on.
pub struct Menu {
    pub rows: i32,
    pub row: i32,
    pub top: i32,
}

pub fn menu(ram: &[u8]) -> Option<Menu> {
    (ram.u32(ROUTINE) == PAUSED).then(|| Menu {
        rows: if ram.u16(BOX_LINES) >= 6 { ram.u8(BOX_ROWS) } else { 0 },
        row: ram.u8(BOX_ROW),
        top: ((ram.u16(BOX_PLACE) & 0x1fff) >> 7) * 8 - ram.u16(VIEW_Y),
    })
}

/// The title's menu: the climber's place on the ladder, 16 lines a row.
pub fn title_row(ram: &[u8]) -> Option<i32> {
    (ram.u32(ROUTINE) == TITLE).then(|| ram.u16(CLIMBER))
}

pub fn dialling(ram: &[u8]) -> bool {
    ram.u32(ROUTINE) == PASSWORD
}

/// The game takes orders: no box is open and its bar is up.
pub fn in_play(ram: &[u8]) -> bool {
    in_level(ram) && ram.u32(ROUTINE) == PLAYING && ram.u16(BAR_RISES) == 0
}

pub fn world(ram: &[u8]) -> i32 {
    ram.u16(WORLD)
}

pub fn view(ram: &[u8]) -> [i32; 2] {
    [ram.u16(VIEW_X), ram.u16(VIEW_Y)]
}

pub fn chosen(ram: &[u8]) -> i32 {
    ram.u16(CHOSEN)
}

fn human_record(at: i32) -> i32 {
    HUMANS + at * RECORD
}

pub fn human(ram: &[u8], at: i32) -> Option<Human> {
    let a = human_record(at);
    if !(0..MOST_HUMANS).contains(&at) || ram.u8(a + 6) & 0x80 != 0 {
        return None;
    }
    let doing = ram.u16(a + 8);
    let thing = ram.u8(a + 7);
    let holds = if (1..=MOST_THINGS).contains(&thing) { ram.u8(THING_KINDS + thing - 1) & 0x3f } else { 0 };
    (doing != doing::DEAD).then_some(Human { at, x: ram.s16(a), y: ram.s16(a + 2), doing, holds })
}

pub fn humans(ram: &[u8]) -> impl Iterator<Item = Human> + '_ {
    (0..MOST_HUMANS).filter_map(|at| human(ram, at))
}

pub fn is_doctor(ram: &[u8], at: i32) -> bool {
    ram.u32(WITCH_DOCTOR) == 0xff_0000 + human_record(at) as u32
}

/// The frame a human is drawn with.
fn frame_of(ram: &[u8], at: i32) -> i32 {
    ram.u16(human_record(at) + 4)
}

pub fn strength(ram: &[u8]) -> i32 {
    ram.u16(human_record(chosen(ram)) + 14)
}

/// One picture of the level: which, and where its left and top go.
#[derive(Clone, Copy, Default, PartialEq)]
pub struct Figure {
    /// "frame", "beast", "flyer", "spring" or "rope".
    pub art: &'static str,
    pub n: i32,
    pub x: i32,
    pub y: i32,
}
say::fields!(Figure { art, n, x, y });

/// A human as the game draws it: its body, what it holds, and an arm over that.
fn person(ram: &[u8], rom: &[u8], a: i32, to: &mut Vec<Figure>) {
    let (x, y, frame) = (ram.s16(a), ram.s16(a + 2), ram.u16(a + 4));
    if ram.u8(a + 6) & 0x80 != 0 || frame > 0x11d {
        return;
    }
    let look = rom.u8(HOLD_LOOKS + frame);
    let body = Figure { art: "frame", n: frame, x, y };
    if look & 0x80 == 0 {
        to.push(body);
    }
    let thing = ram.u8(a + 7);
    let held = if (1..=MOST_THINGS).contains(&thing) { rom.u8(THING_LOOKS + (ram.u8(THING_KINDS + thing - 1) & 0x3f)) } else { 0 };
    if held != 0 && look != 0 {
        let place = HOLD_PLACES + rom.u8(HOLD_KINDS + (look & 0x7f) * 3 + held) * 4;
        let signed = |n: i32| i32::from(n as u8 as i8);
        if rom.u8(place + 2) != 0 {
            let [dx, dy] = [signed(rom.u8(place)), signed(rom.u8(place + 1))];
            to.push(Figure { art: "frame", n: rom.u8(place + 2), x: x + dx, y: y + dy });
        }
        if rom.u8(place + 3) != 0 {
            to.push(Figure { art: "frame", n: rom.u8(place + 3), x, y });
        }
    }
    if look & 0x80 != 0 {
        to.push(body);
    }
}

/// The dinosaurs that walk: the step each is at, and the left and top of its picture.
pub fn walkers(ram: &[u8]) -> impl Iterator<Item = Figure> + '_ {
    (0..ram.u16(BEASTS).min(2)).map(|i| {
        let a = BEASTS + 2 + i * 16;
        Figure { art: "beast", n: ram.u16(a + 12), x: ram.s16(a + 6) - 16, y: ram.s16(a + 8) + BEAST_DOWN }
    })
}

/// Everything of the level that is not ground, the hindmost first, wherever it is; the game's arrow is left out.
pub fn figures(ram: &[u8], rom: &[u8]) -> Vec<Figure> {
    let mut all: Vec<Figure> = walkers(ram).collect();
    for i in 0..ram.u16(SPRINGS).min(8) {
        all.push(Figure { art: "spring", n: 0, x: ram.s16(SPRINGS + 2 + i * 12), y: ram.s16(SPRINGS + 4 + i * 12) });
    }
    for a in [ROPES, ROPES + ROPE_BYTES] {
        if ram.u8(a) & 0x80 == 0 {
            for down in (0..ram.s16(a + 6).min(0x60)).step_by(16) {
                all.push(Figure { art: "rope", n: 0, x: ram.s16(a + 2), y: ram.s16(a + 4) + down });
            }
        }
    }
    for a in FLYERS.into_iter().filter(|a| ram.u8(a + 16) & 0x80 == 0) {
        all.push(Figure { art: "flyer", n: ram.u16(a + 12), x: ram.s16(a) - 16, y: ram.s16(a + 2) + FLYER_DOWN });
    }
    for i in 0..MOST_HUMANS {
        person(ram, rom, human_record(i), &mut all);
    }
    for t in things(ram) {
        // In someone's hands, or gone.
        if !t.free {
            continue;
        }
        if ram.u8(t.record + 7) != 0 {
            person(ram, rom, t.record, &mut all);
        } else {
            all.push(Figure { art: "frame", n: ram.u16(t.record + 4), x: t.x, y: t.y });
        }
    }
    all
}

#[derive(Clone, Copy)]
struct Thing {
    record: i32,
    kind: i32,
    x: i32,
    y: i32,
    /// Nobody has it, and it is there.
    free: bool,
    there: bool,
}

fn things(ram: &[u8]) -> impl Iterator<Item = Thing> + '_ {
    (0..(ram.u16(THING_COUNT) - 8).clamp(0, MOST_THINGS)).map(|i| {
        let a = THINGS + i * RECORD;
        let there = ram.u8(a + 6) & 0x80 == 0;
        Thing {
            record: a,
            kind: ram.u8(THING_KINDS + i) & 0x3f,
            free: ram.u8(THING_KINDS + i) & 0x80 == 0 && there,
            there,
            x: ram.s16(a),
            y: ram.s16(a + 2),
        }
    })
}

/// What the player may choose from, as the game's bar shows it: which of the game's lists is up, from 1, the actions in
/// it and the place of the chosen one.
pub struct Bar {
    pub list: i32,
    pub actions: Vec<i32>,
    pub at: usize,
}

pub fn bar(ram: &[u8]) -> Option<Bar> {
    let list = ram.u8(LIST);
    if !(1..=6).contains(&list) {
        return None;
    }
    let a = LISTS + ram.u16(LISTS + (list - 1) * 2);
    let (count, chosen) = (ram.u8(a), ram.u8(a + 1));
    if !(1..=4).contains(&count) || !(1..=count).contains(&chosen) {
        return None;
    }
    let actions = (0..count).map(|i| ram.u8(a + 2 + i)).collect();
    Some(Bar { list, actions, at: chosen as usize - 1 })
}

pub fn throwing(doing: i32) -> bool {
    doing == 0x12 || doing == 0x14
}
pub fn jumping(doing: i32) -> bool {
    doing == 0x17 || doing == 0x18
}
/// Of those who stand, throw or jump.
pub fn faces_left(doing: i32) -> bool {
    matches!(doing, doing::LEFT | 0x14 | 0x18)
}
pub fn waving(doing: i32) -> bool {
    doing == 0x1f || doing == 0x20
}
pub fn supporting(doing: i32) -> bool {
    doing == 6 || doing == 8
}

/// The game is measuring how long B is held: the strength of a throw or a jump.
pub fn charging(ram: &[u8]) -> bool {
    ram.u8(BUSY) != 0
}

/// 0 (flat), 1 or 2 (steep): how high a throw is aimed.
pub fn tilt(ram: &[u8]) -> i32 {
    let frame = frame_of(ram, chosen(ram));
    (if frame >= 0x91 { frame - 0x91 } else { frame - 0x8c }).clamp(0, 2)
}

/// The buttons the game has seen held, its own bits: Start 80, A 40, C 20, B 10.
pub fn held(ram: &[u8]) -> i32 {
    ram.u8(PAD_HELD) | ram.u8(PAD_EDGES)
}

/// How many of a thing the witch doctor can still make, by the action's number.
pub fn in_bag(ram: &[u8], action: i32) -> i32 {
    let row = [2, 3, 0, 1].get((action - action::BURN) as usize);
    row.map_or(0, |row| ram.u8(DOCTORS_BAG + row * BAG_BYTES))
}

/// Whether the chosen human can do one of the actions on the bar where it is, as far as the game's own tests tell.
pub fn can_do(ram: &[u8], what: i32) -> bool {
    let (Some(me), Some(up)) = (human(ram, chosen(ram)), bar(ram)) else { return false };
    if !up.actions.contains(&what) {
        return false;
    }
    let free = me.doing <= doing::STANDING;
    let riding = me.doing == doing::RIDING;
    match what {
        action::LADDER => return free || supporting(me.doing),
        action::PICK => {
            return (free || riding)
                && things(ram).any(|t| {
                    if !t.free || (t.x - me.x).abs() >= 16 || !(0..24).contains(&(t.y - me.y)) {
                        return false;
                    }
                    if t.kind == kind::WHEEL {
                        return ram.u8(t.record + 6) & 0x40 == 0 && ram.u8(t.record + 14) & 0x80 != 0;
                    }
                    (kind::SPEAR..=kind::ROPE).contains(&t.kind) && ram.u32(t.record + 8) == 0xffff_0000
                })
        }
        action::DROP => return free || riding,
        action::WAVE => return free || waving(me.doing),
        action::RAISE => return [ROPES, ROPES + ROPE_BYTES].iter().any(|&a| ram.u16(a) == me.at),
        _ => {}
    }
    if !free {
        return false;
    }
    if up.list == DOCTORS_LIST {
        return in_bag(ram, what) > 0
            && humans(ram).any(|one| {
                one.at != me.at && one.doing <= doing::STANDING && (one.x - me.x).abs() <= 32 && (one.y - me.y).abs() <= 8
            });
    }
    if what != action::BURN {
        return true;
    }
    let reach: &[i32] = match me.doing {
        doing::RIGHT => &[16],
        doing::LEFT => &[0],
        _ => &[0, 16],
    };
    things(ram).any(|t| {
        let down = me.y + 12 - t.y;
        t.kind == kind::BUSH
            && t.there
            && ram.u16(t.record + 8) != 2
            && (1..=24).contains(&down)
            && reach.iter().any(|d| (1..=16).contains(&(me.x + d - t.x)))
    })
}

pub fn holds_torch(me: &Human) -> bool {
    me.holds == kind::TORCH
}

#[derive(Clone, Copy, Default, PartialEq)]
pub struct Place {
    pub x: i32,
    pub y: i32,
}
say::fields!(Place { x, y });

/// What ends the level, in words, from the game's own rule for it, and where that is (the middle, in level pixels).
#[derive(Clone, Default, PartialEq)]
pub struct Goal {
    pub words: String,
    pub marks: Vec<Place>,
}
say::fields!(Goal { words, marks });

fn square(i: usize) -> Place {
    Place { x: (i as i32 % COLUMNS) * 16 + 8, y: (i as i32 / COLUMNS) * 16 + 8 }
}

pub fn goal(ram: &[u8]) -> Goal {
    let what = ram.u8(GOAL + 1);
    let squares = |n: i32| map(ram).iter().enumerate().filter(|(_, &one)| i32::from(one) == n).map(|(i, _)| square(i)).collect();
    let kinds = |n: i32| things(ram).filter(|t| t.kind == n && t.there).map(|t| Place { x: t.x + 8, y: t.y + 8 }).collect();
    let (words, marks): (&str, Vec<Place>) = match ram.u8(GOAL) & 0x7f {
        0 => ("Goal: take one human to the mark and wait there.", squares(GOAL_SQUARE)),
        1 => (
            "Goal: walk to the trapped human.",
            humans(ram).filter(|h| h.doing == doing::TRAPPED).map(|h| Place { x: h.x + 8, y: h.y + 12 }).collect(),
        ),
        2 => {
            let words = match what {
                kind::SPEAR => "Goal: pick up the spear.",
                kind::TORCH => "Goal: pick up the torch.",
                kind::WHEEL => "Goal: pick up the wheel.",
                _ => "Goal: pick up the rope.",
            };
            (words, kinds(what))
        }
        3 => ("Goal: get on the pet's back.", kinds(kind::PET)),
        4 => ("Goal: get rid of every dinosaur that walks.", beasts(ram)),
        5 => (if what == 0xc1 { "Goal: reach the queen." } else { "Goal: reach the idol." }, squares(what)),
        _ => ("", Vec::new()),
    };
    Goal { words: words.to_string(), marks }
}

fn beasts(ram: &[u8]) -> Vec<Place> {
    let records = (0..ram.u16(BEASTS).min(2)).map(|i| BEASTS + 2 + i * 16).filter(|a| ram.u16(a + 4) != 5);
    records.map(|a| Place { x: ram.s16(a + 6) + 16, y: ram.s16(a + 8) + BEAST_DOWN + 12 }).collect()
}

/// Plates that open a door, one place each, and how many people they want at once; none where the level has no door.
#[derive(Clone, Default, PartialEq)]
pub struct Plates {
    pub needs: i32,
    pub places: Vec<Place>,
}
say::fields!(Plates { needs, places });

pub fn plates(ram: &[u8]) -> Plates {
    let mut places = Vec::new();
    if things(ram).any(|t| t.kind == kind::DOOR) {
        let all = map(ram);
        let plate = |i: usize| i32::from(all[i]) == PLATE;
        places = (0..all.len()).filter(|&i| plate(i) && (i == 0 || !plate(i - 1))).map(square).collect();
    }
    Plates { needs: ram.u8(PLATE_NEEDS), places }
}

/// The clock and the tribe.
pub struct Counts {
    pub minutes: i32,
    pub seconds: i32,
    /// People who can be played now (the witch doctor apart, as in the game's own count), how many the level asks for,
    /// and how many of the tribe wait to take a place.
    pub here: i32,
    pub needed: i32,
    pub waiting: i32,
}

pub fn counts(ram: &[u8]) -> Counts {
    // The game keeps the place of each figure's picture: eight for 0, sixteen for 1.
    let digit = |a: i32| ((ram.u8(a) >> 3) - 1).clamp(0, 9);
    Counts {
        minutes: digit(CLOCK),
        seconds: digit(CLOCK + 10) * 10 + digit(CLOCK + 20),
        here: humans(ram).filter(|h| h.doing != doing::TRAPPED && !is_doctor(ram, h.at)).count() as i32,
        needed: ram.u8(NEEDED),
        waiting: digit(RESERVE) * 10 + digit(RESERVE + 10),
    }
}
