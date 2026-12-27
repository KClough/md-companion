// SPDX-License-Identifier: GPL-3.0-only
//! Where the game keeps what the companion shows. Addresses are offsets into work RAM ($FF0000); each was found and
//! checked in the running game.
//!
//! The walked areas are 16 by 16 squares. The game keeps the area it is in as four planes of 256 bytes (row x 16 +
//! column): walls north and east, walls south and west, the square's own number, and two door bits a side. An area often
//! holds several decks or caves; the game walls off all but the part the party is in and keeps that part's rectangles
//! beside the map.

use shared::{fnv, Bytes};

/// Which screen the game shows, as `screen` names them.
pub const SCREEN: i32 = 0x9bbc;
pub mod screen {
    pub const MENU: i32 = 0;
    pub const FIGHT: i32 = 2;
    pub const AFTER_FIGHT: i32 = 3;
    pub const SHIPS: i32 = 5;
    pub const WALKING: i32 = 8;
    pub const TREASURE: i32 = 12;
}
/// The area whose script is loaded, and the last area whose opening has run (0 before the first).
pub const AREA: i32 = 0xb9f0;
pub const LAST_AREA: i32 = 0x97e8;
/// Which map the planes hold.
pub const MAP: i32 = 0x9bd4;
pub const ROW: i32 = 0x9af6;
pub const COLUMN: i32 = 0x9af7;
/// 0 north, 1 east, 2 south, 3 west.
pub const FACING: i32 = 0x9afa;
const WALLS_NE: i32 = 0xb5a4;
const WALLS_SW: i32 = 0xb6a4;
const DOORS: i32 = 0xb8a4;
/// The kind of wall the game puts round the part in use.
const PART_WALL: i32 = 0x9bc5;
/// How many rectangles the part of the map in use has, and the rectangles (words: left, top, right, bottom, all one
/// outside).
const PARTS: i32 = 0x9bd5;
const PART_RECTS: i32 = 0x9bd6;
/// Set while an area is walked square by square (clear in space and in the wilderness).
pub const BY_SQUARES: i32 = 0xba5d;
/// Set while the game plays itself after the title.
const DEMO: i32 = 0xba5a;
/// Not 0 after a fight that was not simply won ($FF: everyone got away).
pub const FIGHT_RESULT: i32 = 0x9dbd;
/// The deck of the derelict ship, its floor in the Venus base, the port last visited, and the site in the asteroid belt.
pub const DECK: i32 = 0x9840;
pub const FLOOR: i32 = 0x98ae;
pub const PORT: i32 = 0x9827;
pub const SITE: i32 = 0x979b;
/// The team's money (a long).
pub const CREDITS: i32 = 0x9bd0;
/// In the menus for saving and restoring: the number of the slot, as the letter shown on screen.
pub const SAVE_SLOT: i32 = 0xd5ae;
/// The game's own check sums of the state it last saved or loaded, one a page of the saved state.
pub const SAVE_SUMS: std::ops::Range<usize> = 0xd5e6..0xd5e6 + 17;

// Where the game waits, from the return addresses at the foot of its stack (found by reading the main loop at $4140):
// the loop itself, the wait for the pad, and the script of the square just entered.
const LOOP_AT: i32 = 0xfff2;
const LOOP: u32 = 0x3d0;
const CALL_AT: i32 = 0xffee;
const WAITING: u32 = 0x41ba;
const SQUARE_SCRIPT: u32 = 0x41ec;
const PAD_AT: i32 = 0xffe2;
const PAD: u32 = 0x4a62;

/// True once a game is under way, every screen of it included, the team's own too (training, and the team shown after a
/// restore); false at the title and behind it.
pub fn under_way(ram: &[u8]) -> bool {
    ram.u8(DEMO) == 0 && ram.u8(AREA) != 0
}

/// True while the player's own game runs: not the title, a menu, a loading screen or the demonstration.
pub fn in_game(ram: &[u8]) -> bool {
    under_way(ram) && ram.u32(LOOP_AT) == LOOP && ram.u8(SCREEN) != screen::MENU
}

/// True when the area's opening has run, so its number, place and map belong together.
pub fn settled(ram: &[u8]) -> bool {
    in_game(ram) && ram.u8(AREA) == ram.u8(LAST_AREA)
}

fn walking(ram: &[u8]) -> bool {
    settled(ram) && ram.u8(SCREEN) == screen::WALKING && ram.u8(BY_SQUARES) != 0
}

/// True when the game waits for the player to walk.
pub fn waiting(ram: &[u8]) -> bool {
    walking(ram) && ram.u32(CALL_AT) == WAITING && ram.u32(PAD_AT) == PAD
}

/// True while the script of the square the party has just stepped on runs.
pub fn on_square(ram: &[u8]) -> bool {
    walking(ram) && ram.u32(CALL_AT) == SQUARE_SCRIPT
}

/// A rectangle of squares, both corners included: left, top, right, bottom.
pub type Rect = [i32; 4];

/// The part of the map in use: the rectangles the game itself walls round (the whole map when it names none).
pub fn part_rects(ram: &[u8]) -> Vec<Rect> {
    let n = ram.u8(PARTS);
    if n == 0 || n > 10 {
        return vec![[0, 0, 15, 15]];
    }
    let at = |i: i32| ram.s16(PART_RECTS + i * 2);
    let rect = |i| [at(i) + 1, at(i + 1) + 1, at(i + 2) - 1, at(i + 3) - 1].map(|v| v.clamp(0, 15));
    (0..n).map(|i| rect(i * 4)).collect()
}

pub fn in_rects(rects: &[Rect], x: i32, y: i32) -> bool {
    rects.iter().any(|&[x0, y0, x1, y1]| x >= x0 && x <= x1 && y >= y0 && y <= y1)
}

pub const STEPS: [[i32; 2]; 4] = [[0, -1], [1, 0], [0, 1], [-1, 0]];

/// The four sides of a square, north first: `o` open, `w` a wall, `d` a door.
pub fn sides_of(ram: &[u8], x: i32, y: i32, rects: &[Rect]) -> String {
    let i = y * 16 + x;
    let (ne, sw) = (ram.u8(WALLS_NE + i), ram.u8(WALLS_SW + i));
    let side = |(d, kind): (usize, i32)| {
        // The wall put round the part in use keeps whatever door bits the whole map has there; a way out of the part (an
        // airlock) keeps its own kind of wall and its door.
        let outside = !in_rects(rects, x + STEPS[d][0], y + STEPS[d][1]);
        if outside && (kind == 0 || kind == ram.u8(PART_WALL)) {
            'w'
        } else if kind == 0 {
            'o'
        } else if ram.u8(DOORS + i) >> (d * 2) & 3 == 3 {
            'd'
        } else {
            'w'
        }
    };
    [ne >> 4, ne & 15, sw >> 4, sw & 15].into_iter().enumerate().map(side).collect()
}

// The team: records of 214 bytes, and beside each its 26 bytes of state in play. The first eight places are the team's
// (six and two who may come along), the rest the creatures of a fight.
pub const RECORDS: i32 = 0xba68;
pub const RECORD: i32 = 214;
pub const STATES: i32 = 0xc470;
pub const STATE: i32 = 26;
pub const TEAM_PLACES: i32 = 8;
pub const ALL_PLACES: i32 = 56;

#[derive(Clone, Debug, PartialEq)]
pub struct Member {
    pub name: String,
    pub career: i32,
    pub race: i32,
    pub level: i32,
    pub experience: u32,
    pub hits: i32,
    pub most_hits: i32,
    pub armour: i32,
    /// "well", "away", "unconscious", "dying", "down" or "dead".
    pub condition: &'static str,
    /// The item numbers of the weapon and the armour in use (0 for none), for `item_name`.
    pub weapon: [i32; 3],
    pub wears: [i32; 3],
}

pub const CAREERS: [&str; 5] = ["Engineer", "Rocket jock", "Medic", "Warrior", "Rogue"];
pub const RACES: [&str; 6] = ["", "Human", "Desert runner", "Tinker", "Robot", "Lowlander"];

/// Capitals to a name: "D.R. WARRIOR" to "D.R. Warrior".
pub fn named(text: &str) -> String {
    let mut first = true;
    let letter = |c: char| {
        let c = if first { c.to_ascii_uppercase() } else { c.to_ascii_lowercase() };
        first = c.is_whitespace() || ".'-".contains(c);
        c
    };
    text.chars().map(letter).collect()
}

/// Letters up to a zero, `most` of them at most.
pub fn text(bytes: &[u8], at: i32, most: i32) -> String {
    (0..most).map(|i| bytes.u8(at + i) as u8).take_while(|&b| b != 0).map(char::from).collect()
}

fn condition(state: i32) -> &'static str {
    match state {
        s if s & 0x80 == 0 => if s & 0x40 != 0 { "away" } else { "well" },
        0x82 => "down",
        0x83 => "dying",
        0x84 => "unconscious",
        0x85 => "away",
        _ => "dead",
    }
}

/// One number for who is in the team, their levels, experience and conditions: `team` is worth asking again only when it
/// changes.
pub fn team_key(ram: &[u8]) -> u32 {
    let member = |i| {
        let record = (0..34).map(move |b| ram.u8(RECORDS + i * RECORD + b) as u8);
        std::iter::once(ram.u8(STATES + i * STATE) as u8).chain(record)
    };
    fnv((0..TEAM_PLACES).flat_map(member))
}

/// The member at a place of the team, if there is one.
pub fn member(ram: &[u8], place: i32) -> Option<Member> {
    let (state, at) = (STATES + place * STATE, RECORDS + place * RECORD);
    if ram.u8(state) == 0 || !(0x20..=0x7e).contains(&ram.u8(at)) {
        return None;
    }
    let three = |from: i32| [0, 1, 2].map(|i| ram.u8(at + from + i));
    Some(Member {
        name: named(&text(ram, at, 16)),
        career: ram.u8(at + 24),
        race: ram.u8(at + 23),
        level: ram.u8(at + 25),
        experience: ram.u32(at + 30),
        hits: ram.u8(state + 14),
        most_hits: ram.u8(at + 46),
        armour: 60 - ram.u8(state + 4),
        condition: condition(ram.u8(state)),
        weapon: three(0xaf),
        wears: three(0xc3),
    })
}

/// Everyone in the team, in its order.
pub fn team(ram: &[u8]) -> Vec<Member> {
    (0..TEAM_PLACES).filter_map(|place| member(ram, place)).collect()
}

/// The names of the creatures standing against the team, most numerous first; with `fallen`, of all in the list, those
/// of an earlier fight among them.
pub fn foes(ram: &[u8], fallen: bool) -> Vec<String> {
    let mut count: Vec<(String, usize)> = Vec::new();
    for i in TEAM_PLACES..ALL_PLACES {
        let state = STATES + i * STATE;
        // Bit 0 of the flags: on the team's side. The fallen of the last fight stay in the list.
        if ram.u8(state) == 0 || (!fallen && condition(ram.u8(state)) != "well") || ram.u8(state + 1) & 1 != 0 {
            continue;
        }
        let record = RECORDS + ram.u8(state + 2) * RECORD;
        let name = if record + 16 > STATES { String::new() } else { named(&text(ram, record, 16)) };
        if name.is_empty() {
            continue;
        }
        match count.iter_mut().find(|c| c.0 == name) {
            Some(c) => c.1 += 1,
            None => count.push((name, 1)),
        }
    }
    count.sort_by_key(|c| std::cmp::Reverse(c.1));
    count.into_iter().map(|c| c.0).collect()
}

/// The cartridge's table of item words.
const WORDS: i32 = 0x11dc4;

/// An item's name in the cartridge's own words, or "" for none.
pub fn item_name(rom: &[u8], words: &[i32]) -> String {
    let word = |&w: &i32| text(rom, WORDS + rom.u16(WORDS + w * 2), 24);
    let parts: Vec<String> = words.iter().rev().filter(|w| **w > 0).map(word).collect();
    capital(parts.join(" ").trim())
}

/// With a capital letter first.
pub fn capital(text: &str) -> String {
    let mut letters = text.chars();
    letters.next().map_or(String::new(), |first| first.to_ascii_uppercase().to_string() + letters.as_str())
}
