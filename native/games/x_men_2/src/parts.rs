// SPDX-License-Identifier: GPL-3.0-only
//! What lies in the part being played, for the map's signs, and the guardians on the screen with the strength they have left.
//!
//! When a part is loaded the game lists everything placed in it (g_SpawnRecs, 14 bytes each): its class, by the address of
//! the class's descriptor in the cartridge; a byte with bit 0 while it waits off the screen and bit 1 while it is about; its
//! place; and the address of its 16 bytes in the cartridge, whose words from +6 on are the class's own settings. A prize
//! that was taken has neither bit.

use crate::a5;
use crate::status::{status, PLAYER};
use shared::Bytes;

const THINGS: i32 = a5(0x38dc);
const COUNT: i32 = a5(0x38d8);
const THING: i32 = 14;
/// 20 bytes each: bit 7 of the first while in use, then the kind; both ends from +8.
const SEGMENTS: i32 = a5(0x33d2);
const LAST_SEGMENT: i32 = a5(0x3474);
const SEGMENT: i32 = 20;
/// The kind that ends the part when it is touched.
const WAY_OUT: i32 = 0x12;
/// Pointers to the objects.
const OBJECTS: i32 = a5(0x34a6);
const SLOTS: i32 = a5(0x13f2);
pub const CAMERA_X: i32 = a5(0x348e);
pub const CAMERA_Y: i32 = a5(0x3490);
/// The factory: a word for each control panel's number, bit 0 once it is broken.
const PANELS: i32 = a5(0x3bfa);

/// In the order the page's key has them.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Kind {
    Way,
    Panel,
    Door,
    Switch,
    Lift,
    Gate,
    Arrival,
    Health,
}

impl Kind {
    pub const ALL: [Kind; 8] =
        [Kind::Way, Kind::Panel, Kind::Door, Kind::Switch, Kind::Lift, Kind::Gate, Kind::Arrival, Kind::Health];

    pub fn name(self) -> &'static str {
        ["way", "panel", "door", "switch", "lift", "gate", "arrival", "health"][self as usize]
    }
}

impl say::Say for Kind {
    fn say(&self, at: &str, out: &mut String) {
        self.name().say(at, out);
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Mark {
    pub kind: Kind,
    /// A letter that things which belong together share, or the health it gives.
    pub sign: &'static str,
    pub x: i32,
    pub y: i32,
}
say::fields!(Mark { kind, sign, x, y });

// The classes, by their descriptors.
const HEALTH: [(i32, &str); 3] = [(0x11_7ca2, "1"), (0x11_7dae, "3"), (0x11_7eb8, "9")];
const PANEL: i32 = 0x0d_e48e;
const DOOR: i32 = 0x0d_e9a0;
const SWITCH: i32 = 0x10_7a3e;
const LIFT: i32 = 0x10_72e8;
const TELEPORTER: i32 = 0x08_5380;
const RECEIVER: i32 = 0x08_5300;
/// Where a part without a way out ends: its guardian, or a door that must be broken.
const ENDS: [i32; 4] = [
    // The big Acolyte, at the end of the inner shell.
    0x01_1938,
    // The far end of the throne room, where Magneto is caught.
    0x03_7a18,
    // Tusk, at the top of Bani Maza.
    0x05_d03a,
    // The perimeter's door.
    0x0a_c3b2,
];

struct Placed {
    class: i32,
    there: bool,
    x: i32,
    y: i32,
    settings: i32,
}

/// Everything worth a sign in the part being played that is still there or still to be done.
pub fn marks(ram: &[u8], rom: &[u8]) -> Vec<Mark> {
    let mut out = Vec::new();
    let (list, count) = (ram.u32(THINGS), ram.u16(COUNT));
    if !status(ram).on || list >> 16 != 0xff || count > 400 {
        return out;
    }
    let mut all = Vec::new();
    for i in 0..count {
        let at = (list & 0xffff) as i32 + i * THING;
        if at + THING > 0x10000 {
            break;
        }
        let settings = ram.address(at + 10);
        if (0..=rom.len() as i32 - 16).contains(&settings) {
            let there = ram.u8(at + 4) & 3 != 0;
            all.push(Placed { class: ram.address(at), there, x: ram.s16(at + 6), y: ram.s16(at + 8), settings });
        }
    }
    let word = |t: &Placed, n: i32| rom.u16(t.settings + n);
    // The letters are given in the order the part lists what has them.
    let mut numbers: Vec<i32> = Vec::new();
    let mut letter = |n: i32| {
        let at = numbers.iter().position(|&known| known == n).unwrap_or_else(|| {
            numbers.push(n);
            numbers.len() - 1
        });
        &"ABCDEFGHIJKLMNOP"[at % 16..][..1]
    };
    let panels = ram.u32(PANELS);
    let broken = |n: i32| panels >> 16 == 0xff && ram.u16((panels & 0xffff) as i32 + n * 2) & 1 != 0;
    let moved: Vec<i32> = all.iter().filter(|t| t.class == SWITCH).map(|t| word(t, 8)).collect();
    for t in &all {
        let (kind, sign) = if let Some(&(_, bars)) = HEALTH.iter().find(|(class, _)| *class == t.class) {
            if !t.there {
                continue;
            }
            (Kind::Health, bars)
        } else {
            match t.class {
                PANEL => {
                    let (n, sign) = (word(t, 6), letter(word(t, 6)));
                    if broken(n) {
                        continue;
                    }
                    (Kind::Panel, sign)
                }
                DOOR => (Kind::Door, letter(word(t, 6))),
                SWITCH => (Kind::Switch, letter(word(t, 8))),
                LIFT if moved.contains(&word(t, 6)) => (Kind::Lift, letter(word(t, 6))),
                TELEPORTER => (Kind::Gate, letter(word(t, 6))),
                RECEIVER => (Kind::Arrival, letter(word(t, 6))),
                class if ENDS.contains(&class) && t.there => (Kind::Way, ">"),
                _ => continue,
            }
        };
        out.push(Mark { kind, sign, x: t.x, y: t.y });
    }
    for at in (0..=ram.u16(LAST_SEGMENT).min(249)).map(|i| SEGMENTS + i * SEGMENT) {
        if ram.u8(at) & 0x80 != 0 && ram.u8(at + 1) == WAY_OUT {
            let middle = |end: i32| (ram.s16(at + end) + ram.s16(at + end + 4)) >> 1;
            out.push(Mark { kind: Kind::Way, sign: ">", x: middle(8), y: middle(10) });
        }
    }
    out
}

#[derive(Clone, Debug, PartialEq)]
pub struct Guardian {
    pub name: &'static str,
    /// The strength left and that at the start, in the points of a blow's harm.
    pub left: i32,
    pub all: i32,
}
say::fields!(Guardian { name, left, all });

/// By class: the name, the strength at the start, and the strength at which it is beaten. The word at +$68 holds what is
/// left: each class's Init sets it, and its TakeDamage lowers it.
static GUARDIANS: [(i32, &str, i32, i32); 16] = [
    (0x011938, "Big Acolyte", 24, 0),
    (0x02deb4, "Exodus", 30, 0),
    // Held at ten until caught (MagnetoBoss_TakeDamage).
    (0x035b5c, "Magneto", 50, 10),
    (0x04cda4, "Apocalypse", 60, 0),
    (0x05d03a, "Tusk", 30, 0),
    (0x088d6e, "Brood boss", 24, 0),
    (0x099d1e, "Clone of Beast", 32, 0),
    (0x099dd2, "Clone of Cyclops", 32, 0),
    (0x099e64, "Clone of Gambit", 32, 0),
    (0x099ef6, "Clone of Magneto", 32, 0),
    (0x099f88, "Clone of Nightcrawler", 32, 0),
    (0x09a020, "Clone of Psylocke", 32, 0),
    (0x09a0b4, "Clone of Wolverine", 32, 0),
    (0x0b7c3a, "Flying guardian", 8, 0),
    (0x111162, "Deathbird", 12, 0),
    (0x123684, "Phalanx giant", 50, 0),
];
/// The core of the factory: eight shields round it, a byte each from +$92, set once the shield is broken.
const CORE: i32 = 0x0e_be7e;

/// Those on the console's screen or just beside it.
pub fn guardians(ram: &[u8]) -> Vec<Guardian> {
    let table = ram.u32(OBJECTS);
    if !status(ram).on || table >> 16 != 0xff {
        return Vec::new();
    }
    let (left, top) = (ram.s16(CAMERA_X), ram.s16(CAMERA_Y));
    let guardian = |i: i32| {
        let to = ram.u32((table & 0xffff) as i32 + i * 4);
        let at = (to & 0xffff) as i32;
        if to >> 16 != 0xff || at + 0xa0 > 0x10000 || at == PLAYER || ram.u8(at + 4) & 0x80 == 0 {
            return None;
        }
        let (x, y) = (ram.s16(at + 9), ram.s16(at + 13));
        if !(left - 64..=left + 384).contains(&x) || !(top - 64..=top + 320).contains(&y) {
            return None;
        }
        let class = ram.address(at);
        let whole = (0..8).filter(|n| ram.u8(at + 0x92 + n) == 0).count() as i32;
        if class == CORE {
            return (whole > 0).then_some(Guardian { name: "Core shields", left: whole, all: 8 });
        }
        let &(_, name, all, beaten) = GUARDIANS.iter().find(|g| g.0 == class)?;
        let now = ram.s16(at + 0x68) - beaten;
        (now > 0 && now <= all).then_some(Guardian { name, left: now, all: all - beaten })
    };
    (1..ram.u16(SLOTS).min(100)).filter_map(guardian).collect()
}

/// What has to be done to get on.
static GOALS: [(&str, &str); 19] = [
    ("Siberia", "Go right to the end and break the block in front of the way out."),
    (
        "Sentinel factory, outside 1",
        "Three blows break a panel. Its sparks run to its door and open it for a moment: keep out of their way.",
    ),
    (
        "Sentinel factory, outside 2",
        "Three blows break a panel. Its sparks run to its door and open it for a moment: keep out of their way.",
    ),
    ("Sentinel factory, coolant core", "Break all eight shields of the core."),
    ("Sentinel factory, escape", "Reach the way out before the count under your hero runs out."),
    ("Avalon, inner shell", "The big Acolyte waits at the end."),
    ("Avalon, falling room", "The way is down."),
    ("Avalon, Exodus", "Beat Exodus."),
    ("Avalon, throne room", "Wear Magneto down. He is caught at the far end, to the right."),
    ("Bani Maza, outside", "Climb to Tusk and beat him."),
    ("Bani Maza, moving blocks", "Doors in the way give in to blows."),
    ("Bani Maza, Apocalypse", "Beat Apocalypse."),
    ("Savage Land, perimeter 1", "Blows break the door at the end, piece by piece."),
    ("Savage Land, perimeter 2", "Blows break the door at the end, piece by piece."),
    ("Savage Land, chamber", "Beat what waits here."),
    ("Space, maintenance shaft", "Hit a switch and the lifts of its letter move."),
    ("Space, elevator", "Beat Deathbird."),
    ("Clone factory, corridor", "A teleporter takes you to the place of its letter."),
    ("Clone factory, Brood boss", "Seven clones and the Brood boss are in this part."),
];

pub fn goal(stage: &str) -> Option<&'static str> {
    GOALS.iter().find(|(name, _)| *name == stage).map(|(_, words)| *words)
}
