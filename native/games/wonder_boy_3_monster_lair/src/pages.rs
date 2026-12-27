// SPDX-License-Identifier: GPL-3.0-only
//! The second screen of Monster Lair: the weapon each player holds and how long it still lasts, which the game counts
//! down without showing it. All of it is read from work RAM.

use crate::map::{same_code, FLIGHT, PART, ROUND};
use crate::things::PLAYERS;
use mdpages::ui::{when, Own, Page};
use mdpages::{Act, Entry, Game, Kept, Room, Style, Wanted};
use shared::watched::Watched;
use shared::{Bytes, View};

/// A player's record: $30 bytes in a run, the next $30 in a flight; the second player's stands $60 on.
const PLAYER: i32 = 0x91c6;
const IN_FLIGHT: i32 = 0x30;
const SECOND: i32 = 0x60;
const WEAPON: i32 = 0x1a;
/// Sixtieths of a second left, a word a player.
const TIME: i32 = 0xcd2c;
/// A weapon lasts this long; the same one picked up again adds as much.
const LASTS: i32 = 600;
/// Negative once a player is out of the game.
const OUT: i32 = 0xc886;

/// By the game's number.
const WEAPONS: [[&str; 2]; 7] = [
    ["Plain shots", "Straight ahead."],
    ["Spiral", "Blades circle you. Only for what is close."],
    ["Missile", "Straight ahead, with a big blast."],
    ["Wide Ring", "Rings that spread up and down."],
    ["Fireball", "Ahead and behind at once."],
    ["Beam", "A long beam straight ahead."],
    ["Big Fire", "Fire that grows as it circles you."],
];

const STYLE: &str = "
.ml { display: flex; flex-direction: column; justify-content: center; gap: calc(4 * var(--mm)); height: 100%; font-size: calc(6 * var(--mm)); line-height: 1.15; color: #ffffff; }
.ml .held { display: flex; flex-direction: column; gap: calc(2 * var(--mm)); padding: calc(2.5 * var(--mm)); border: 2px solid #f0c020; border-radius: calc(2 * var(--mm)); background: #101a4c; }
.ml .top { display: flex; justify-content: space-between; gap: .6em; font-size: 1.5em; font-weight: bold; }
.ml .top .time { color: #ffd83a; }
.ml .bar { height: .8em; border-radius: .2em; background: #000000; overflow: hidden; }
.ml .bar .fill { height: 100%; background: #2fd45c; }
.ml .soon .top .time { color: #ff8a5c; }
.ml .soon .bar .fill { background: #ff6a3c; }
";

pub struct Held {
    pub weapon: i32,
    /// Seconds left, begun ones counted; 0 without a weapon.
    pub seconds: i32,
    /// Of one weapon's time, in hundredths: 100 for more than one too.
    pub share: i32,
}
say::fields!(Held { weapon, seconds, share });

pub struct Status {
    pub round: i32,
    pub players: Vec<Option<Held>>,
}
say::fields!(Status { round, players });

/// None outside a round.
fn status(ram: &[u8]) -> Option<Status> {
    let round = ram.u16(ROUND);
    let flight = ram.u8(FLIGHT) & 0x80 != 0;
    if !(1..=9).contains(&round) || ram.u16(PART) & 0x7f != round * 2 - i32::from(!flight) {
        return None;
    }
    let held = |n: i32| {
        if ram.u8(OUT + n) & 0x80 != 0 {
            return None;
        }
        let weapon = ram.u8(PLAYER + n * SECOND + if flight { IN_FLIGHT } else { 0 } + WEAPON);
        let time = ram.u16(TIME + n * 2);
        if !(1..WEAPONS.len() as i32).contains(&weapon) || !(1..0x8000).contains(&time) {
            return Some(Held { weapon: 0, seconds: 0, share: 0 });
        }
        Some(Held { weapon, seconds: (time + 59) / 60, share: ((time * 100 + LASTS - 1) / LASTS).min(100) })
    };
    let players = if ram.u8(PLAYERS) & 1 != 0 { 2 } else { 1 };
    Some(Status { round, players: (0..players).map(held).collect() })
}

pub struct Seen {
    pub game: Option<Status>,
}
say::fields!(Seen { game });

#[derive(Default)]
pub struct Reader;

impl View for Reader {
    type Seen = Seen;

    fn read(&mut self, rom: &[u8], ram: &[u8], _frame: u64) -> Seen {
        Seen { game: same_code(rom).then(|| status(ram)).flatten() }
    }
}

/// The page asks for nothing.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Ask {}

type P<'a> = Page<'a, Act<Ask>>;

fn player(p: &mut P, held: Option<&Held>, number: Option<usize>) {
    let soon = held.is_some_and(|h| h.weapon != 0 && h.seconds <= 3);
    p.el("div", &["held", when(soon, "soon")], |p| {
        if let Some(number) = number {
            p.say("div", &[], &format!("Player {number}"));
        }
        let Some(held) = held else { return p.say("div", &["top"], "Out of the game") };
        let [name, what] = WEAPONS.get(held.weapon as usize).copied().unwrap_or(WEAPONS[0]);
        p.el("div", &["top"], |p| {
            p.say("div", &[], name);
            if held.weapon != 0 {
                p.say("div", &["time"], &format!("{} s", held.seconds));
            }
        });
        p.el("div", &["bar"], |p| p.sized("div", &["fill"], Own::percent(held.share as f32), |_| {}));
        p.say("div", &[], what);
    });
}

pub struct Pages {
    pub watched: Watched<Reader>,
}

impl Default for Pages {
    fn default() -> Self {
        Pages { watched: Watched::new(Reader) }
    }
}

impl Game for Pages {
    type Ask = Ask;

    const STYLE: Style = Style { sheets: &[STYLE], letters: [6.0, 6.4], look: &[] };

    fn after_frame(&mut self, c: &mdpages::Console, _kept: &mut Kept) {
        self.watched.after_frame(c);
    }

    fn entries(&self) -> Vec<Entry> {
        vec![Entry::new("weapon", "Weapon")]
    }

    fn wanted(&self) -> Option<Wanted> {
        self.watched.seen()?.game.as_ref()?;
        Some(Wanted { page: "weapon", scene: "" })
    }

    fn page<'a>(&'a self, _id: &str, _room: Room<'a>, p: &mut P<'a>) {
        let Some(seen) = self.watched.seen() else { return };
        p.el("div", &["ml"], |p| {
            let Some(game) = &seen.game else { return p.say("div", &[], "Start a round to see your weapon and how long it lasts.") };
            for (n, held) in game.players.iter().enumerate() {
                player(p, held.as_ref(), (game.players.len() > 1).then_some(n + 1));
            }
            p.say("div", &[], "The same weapon again adds 10 seconds. Another one starts at 10.");
        });
    }

    fn ask(&mut self, ask: Ask, _kept: &mut Kept) -> Option<&'static str> {
        match ask {}
    }
}
