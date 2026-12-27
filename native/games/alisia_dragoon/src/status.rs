// SPDX-License-Identifier: GPL-3.0-only
//! What the game keeps about the player and the four beasts, and what the find in sight would change. Read in the code of
//! the status bar ($2EE2 to $32DC), of the choosing screen ($4F72) and of the finds themselves ($E8B70 to $E8C92).

use shared::{Bytes, View};

/// In the game's own order, also that of its choosing screen.
const BEASTS: [&str; 4] = ["Dragon Frye", "Ball O’ Fire", "Thunder Raven", "Boomerang Lizard"];
/// The choosing screen's fifth place: nobody.
pub const NOBODY: i32 = 4;
pub const CHOSEN: i32 = 0x0020;
/// A stage is loaded; the attract mode plays; the count of the stage's rounds.
const LOADED: i32 = 0x0429;
const DEMO: i32 = 0x0452;
pub const ROUNDS: i32 = 0x000f;
const LIFE: i32 = 0x0006;
const LIFE_MOST: i32 = 0x002a;
const THUNDER: i32 = 0x001d;
const CONTINUES: i32 = 0x001c;
/// The beast that is out: life, most, level less one, strength (below 0 while it is not there yet), state and bar.
const OUT_LIFE: i32 = 0x002e;
const OUT_MOST: i32 = 0x0032;
const OUT_LEVEL: i32 = 0x0021;
const OUT_STRENGTH: i32 = 0x0022;
const OUT_STATE: i32 = 0xd90a;
const OUT_BAR: i32 = 0x0676;
/// All four as they were put away: ten bytes each, and the piece of the status bar kept for each.
const KEPT: i32 = 0xdbfa;
const KEPT_BAR: i32 = 0xdac6;
/// The first letter of the word the bar shows in place of a fallen beast's life.
const FALLEN: i32 = 0x868d;
/// Harm of the lightning by level ($129E6).
const HARM: [i32; 8] = [4, 6, 8, 10, 12, 14, 16, 18];
/// Bars of life are kept in quarters.
const BAR: i32 = 4;
const MOST_LIFE: i32 = 24;
const MOST_CONTINUES: i32 = 9;
pub const STRENGTH: i32 = 16;
/// What grows with a beast's level ($EA92, $EEB8, $F20E, $F672). Every level also adds a bar of life ($E8C46).
const GROWS: [(&str, [i32; 3]); 4] =
    [("fireballs", [1, 2, 3]), ("speed of recovery", [1, 2, 4]), ("strikes", [1, 2, 3]), ("boomerangs", [1, 2, 3])];

const ACTORS: i32 = 0xb070;
/// A find that has opened waits here for the player's touch, and carries its kind.
const WAITING: std::ops::RangeInclusive<i32> = 0x0e8a60..=0x0e8b18;
const CAMERA_X: i32 = 0x01a8;

#[derive(Clone)]
pub struct Beast {
    pub name: &'static str,
    pub out: bool,
    pub fallen: bool,
    /// In quarters of a bar.
    pub life: i32,
    pub most: i32,
    pub level: i32,
    /// Of 16.
    pub strength: i32,
    pub does: String,
    /// What one level more would change; none at the last.
    pub next: Option<String>,
}
say::fields!(Beast { name, out, fallen, life, most, level, strength, does, next });

#[derive(Clone)]
pub struct Find {
    pub name: &'static str,
    pub effect: String,
    /// Leaving it costs nothing now.
    pub idle: bool,
}
say::fields!(Find { name, effect, idle });

#[derive(Clone)]
pub struct Status {
    pub life: i32,
    pub most: i32,
    pub thunder: i32,
    pub harm: i32,
    pub next_harm: Option<i32>,
    pub continues: i32,
    pub beasts: Vec<Beast>,
    pub find: Option<Find>,
}
say::fields!(Status { life, most, thunder, harm, next_harm, continues, beasts, find });

#[derive(Clone)]
pub struct Seen {
    pub game: Option<Status>,
}
say::fields!(Seen { game });

pub fn bars(quarters: i32) -> String {
    let whole = quarters >> 2;
    match ["", "¼", "½", "¾"][(quarters & 3) as usize] {
        "" => whole.to_string(),
        part if whole == 0 => part.to_string(),
        part => format!("{whole}{part}"),
    }
}

fn fallen(ram: &[u8], i: i32) -> bool {
    if ram.u8(CHOSEN) == i {
        ram.u8(OUT_STATE) == 2 || ram.u16(OUT_BAR) == FALLEN || (ram.u8(OUT_STRENGTH) < 128 && ram.u32(OUT_LIFE) == 0)
    } else {
        ram.u16(KEPT_BAR + i * 64) == FALLEN
    }
}

/// True when the game would let the player choose this place.
pub fn can_call(ram: &[u8], place: i32) -> bool {
    place == NOBODY || !fallen(ram, place)
}

pub fn in_stage(ram: &[u8]) -> bool {
    ram.u8(LOADED) != 0 && ram.u8(DEMO) == 0 && ram.u32(LIFE) > 0
}

/// The kind of the open find nearest the picture's middle.
fn open_find(ram: &[u8]) -> Option<i32> {
    (0..32)
        .map(|n| ACTORS + n * 128)
        .filter(|&at| ram.u8(at) == 1 && WAITING.contains(&ram.address(at + 6)) && ram.u16(at + 0x7e) == 0x47d + ram.u16(at + 0x62))
        .map(|at| ((i32::from((ram.u16(at + 0x20) - ram.u16(CAMERA_X)) as i16) - 160).abs(), ram.u16(at + 0x62)))
        .filter(|&(away, _)| away < 200)
        .min_by_key(|&(away, _)| away)
        .map(|(_, kind)| kind)
}

fn find(kind: i32, now: &Status, chosen: i32) -> Option<Find> {
    let heal = |from: i32, to: i32| if from == to { "Life is full".to_string() } else { format!("Life {} → {}", bars(from), bars(to)) };
    let told = |name, effect: String, idle| Some(Find { name, effect, idle });
    let Status { life, most, thunder, continues, .. } = *now;
    let beast = now.beasts.get(chosen as usize).filter(|beast| !beast.fallen);
    let nobody = || told("Beast", "Call a beast first: it goes to the one that is out".to_string(), true);
    let healed = |b: &Beast| told(b.name, heal(b.life, b.most.min(b.life + BAR)), b.life == b.most);
    match kind {
        0 if thunder == HARM.len() as i32 => told("Thunder", "Your thunder is at its best".to_string(), true),
        0 => told("Thunder", format!("Level {thunder} → {}, harm {} → {}", thunder + 1, now.harm, now.next_harm?), false),
        1 => told("Life", heal(life, most.min(life + BAR)), life == most),
        2 => {
            let more = MOST_LIFE.min(most + BAR);
            let of = if more == most { String::new() } else { format!(", of {} → {}", bars(most), bars(more)) };
            told("Longer life", heal(life, more.min(life + BAR)) + &of, life == more)
        }
        3 if continues >= MOST_CONTINUES => told("Continue", "You hold the most".to_string(), true),
        3 => told("Continue", format!("Continues {continues} → {}", continues + 1), false),
        4 => match beast {
            None => nobody(),
            Some(b) => match &b.next {
                Some(next) => told(b.name, format!("Level {} → {}, {next}", b.level, b.level + 1), false),
                None => healed(b),
            },
        },
        5 => beast.map_or_else(nobody, healed),
        6 => {
            let down: Vec<&str> = now.beasts.iter().filter(|b| b.fallen).map(|b| b.name).collect();
            let effect =
                if down.is_empty() { "No beast has fallen".to_string() } else { format!("Brings back {}", down.join(", ")) };
            told("Revival", effect, down.is_empty())
        }
        _ => None,
    }
}

/// None outside a game: before the first one is started, and in the attract mode.
fn status(ram: &[u8]) -> Option<Status> {
    let most = ram.u32(LIFE_MOST);
    // The routine that starts a game ($3FAE) is the first to set the most.
    if ram.u8(DEMO) != 0 || most < BAR as u32 || most > MOST_LIFE as u32 || most % BAR as u32 != 0 {
        return None;
    }
    let most = most as i32;
    let chosen = ram.u8(CHOSEN);
    let thunder = (ram.u8(THUNDER) + 1).min(HARM.len() as i32);
    let beasts = (0..)
        .zip(BEASTS)
        .map(|(i, name)| {
            let kept = KEPT + i * 10;
            // Until it has arrived, the figures of the one called are still those kept.
            let out = chosen == i;
            let live = out && ram.u8(OUT_STRENGTH) < 128;
            let fallen = fallen(ram, i);
            let at = ram.u8(if live { OUT_LEVEL } else { kept + 8 }).min(2) as usize;
            let most = ram.u32(if live { OUT_MOST } else { kept + 4 }) as i32;
            let (what, by) = GROWS[i as usize];
            Beast {
                name,
                out,
                fallen,
                life: if fallen { 0 } else { ram.u32(if live { OUT_LIFE } else { kept }) as i32 },
                most,
                level: at as i32 + 1,
                strength: ram.u8(if live { OUT_STRENGTH } else { kept + 9 }).min(STRENGTH),
                does: format!("{what} {}", by[at]),
                next: (at < 2).then(|| {
                    format!("{what} {} → {}, life {} → {}", by[at], by[at + 1], bars(most), bars(most + BAR))
                }),
            }
        })
        .collect();
    let mut status = Status {
        life: ram.u32(LIFE).min(most as u32) as i32,
        most,
        thunder,
        harm: HARM[thunder as usize - 1],
        next_harm: HARM.get(thunder as usize).copied(),
        continues: ram.u8(CONTINUES),
        beasts,
        find: None,
    };
    status.find = open_find(ram).and_then(|kind| find(kind, &status, chosen));
    Some(status)
}

#[derive(Default)]
pub struct Reader;

impl View for Reader {
    type Seen = Seen;

    fn read(&mut self, _rom: &[u8], ram: &[u8], _frame: u64) -> Seen {
        Seen { game: status(ram) }
    }
}
