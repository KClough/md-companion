// SPDX-License-Identifier: GPL-3.0-only
//! The second screen of Alex Kidd: the map of the stage in the game's own tiles with the player's place, and in a match of
//! rock, paper, scissors the hand that wins, once the player has asked for it. All of it is read from work RAM and the
//! cartridge.

use crate::hands::{self, beats, Match};
use crate::map::{doing, same_code, Stage, CAMERA_Y, SCROLLS};
use mdpages::artmap::Facts;
use mdpages::ui::{when, Gesture, Page};
use mdpages::{Act, Console, Entry, Game, Kept, Room, Style, Wanted};
use shared::stagemap::{self, StageMap};
use shared::watched::Watched;
use shared::{Bytes, View};

const PLAYER_X: i32 = 0xd018;
const PLAYER_Y: i32 = 0xd014;
/// What the game is doing while a stage is played.
const PLAYING: i32 = 2;

/// The name of the setting that the button of the match keeps.
const TELL: &str = "hands-tell";

const STYLE: &str = "
.akh { display: flex; flex-direction: column; box-sizing: border-box; height: 100%; padding: calc(4 * var(--mm)); gap: calc(3 * var(--mm)); font-size: calc(5.8 * var(--mm)); line-height: 1.25; color: #ffffff; }
.akh .say { flex: 1; min-height: 0; display: flex; flex-direction: column; justify-content: center; align-items: center; text-align: center; gap: calc(2 * var(--mm)); }
.akh .hand { font-size: calc(17 * var(--mm)); line-height: 1.05; font-weight: bold; color: #ffe25b; }
.akh button { flex: none; height: calc(15 * var(--mm)); font-weight: bold; color: #ffffff; background: #0f5f55; border: 2px solid #7df0dd; border-radius: .4em; }
.akh button.on { background: #7a1f1a; border-color: #ffb9a8; }
";

fn key(number: i32) -> String {
    format!("stage {number}")
}

pub struct Place {
    pub stage: i32,
    /// The player, and the console's picture, in pixels of the stage.
    pub x: i32,
    pub y: i32,
    pub screen_x: i32,
    pub screen_y: i32,
}
say::fields!(Place { stage, x, y, screen_x, screen_y });

fn place(rom: &[u8], ram: &[u8]) -> Option<Place> {
    let stage = Stage::read(rom, ram);
    if doing(ram) != PLAYING || stage.width == 0 {
        return None;
    }
    let (screen_x, screen_y) = (stage.from - ram.u16(SCROLLS[0]), ram.u16(CAMERA_Y));
    Some(Place {
        stage: stage.number,
        x: ram.s16(PLAYER_X) - 128 + screen_x,
        y: ram.s16(PLAYER_Y) - 128 + screen_y,
        screen_x,
        screen_y,
    })
}

pub struct Seen {
    pub at: Option<Place>,
    pub r#match: Option<Match>,
    /// The player asked to be told the winning hand.
    pub tell: bool,
    /// The same place as the stage map takes it.
    shown: Option<stagemap::Place>,
}
say::fields!(Seen { at, r#match, tell });

impl Seen {
    /// The page is not told the hand at all until the player asks, unless it is on the table.
    fn hide(&mut self) {
        if let Some(found) = self.r#match.as_mut().filter(|found| !self.tell && !found.shown) {
            found.other = None;
        }
    }
}

#[derive(Default)]
pub struct Reader {
    tell: bool,
}

impl View for Reader {
    type Seen = Seen;

    fn read(&mut self, rom: &[u8], ram: &[u8], _frame: u64) -> Seen {
        let known = same_code(rom);
        let at = known.then(|| place(rom, ram)).flatten();
        let shown = at.as_ref().map(|at| {
            let &Place { stage, x, y, screen_x, screen_y } = at;
            stagemap::Place { key: key(stage), x, y, screen_x, screen_y }
        });
        let found = known.then(|| hands::read(rom, ram)).flatten();
        let mut seen = Seen { at, r#match: found, tell: self.tell, shown };
        seen.hide();
        seen
    }
}

#[derive(Default)]
struct Land {
    stage: Stage,
}

impl Facts for Land {
    /// Asked first in every frame.
    fn key(&mut self, c: &Console) -> String {
        self.stage = Stage::read(c.rom, c.ram);
        key(self.stage.number)
    }

    /// As far as the camera goes: one stage's plan has ground beyond that, which is never seen.
    fn size(&mut self, _c: &Console) -> Option<[usize; 2]> {
        let Stage { width, height, from, to, .. } = self.stage;
        (width > 0).then(|| [(from - to + 320).max(0) as usize, height as usize * 8])
    }

    fn in_play(&mut self, c: &Console) -> bool {
        same_code(c.rom) && doing(c.ram) == PLAYING && c.vdp.reg[1] & 0x40 != 0
    }

    fn cell(&self, c: &Console, layer: usize, x: i32, y: i32) -> u16 {
        self.stage.entry(c.rom, c.ram, layer, x, y) as u16
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Ask {
    /// The map is dragged or pinched.
    Map,
    /// Shows and hides the winning hand.
    Tell,
}

type P<'a> = Page<'a, Act<Ask>>;

/// What the page says: a line, the hand to play in large letters, and a line or two under it.
fn words(found: Option<Match>, tell: bool) -> (&'static str, &'static str, Vec<String>) {
    let other = found.and_then(|m| m.other);
    if let Some(other) = other.filter(|_| found.is_some_and(|m| m.shown)) {
        let beat = beats(other);
        let capital = beat[..beat.len().min(1)].to_uppercase() + beat.get(1..).unwrap_or("");
        return ("They show", other, vec![format!("{capital} beats it.")]);
    }
    if !tell {
        return ("Rock, paper, scissors", "", vec!["This page can tell you the winning hand while you choose.".into()]);
    }
    let Some(other) = other else {
        return ("Rock, paper, scissors", "", vec!["The winning hand shows here when the music starts.".into()]);
    };
    let mut after = vec![format!("They will show {other}.")];
    if found.is_some_and(|m| m.house) {
        after.push("Let the music end by itself. The jump button ends it early and can change their hand.".into());
    }
    ("Choose", beats(other), after)
}

fn match_page(p: &mut P, seen: &Seen) {
    let (before, hand, after) = words(seen.r#match, seen.tell);
    p.el("div", &["akh"], |p| {
        p.el("div", &["say"], |p| {
            p.say("div", &[], before);
            if !hand.is_empty() {
                p.say("div", &["hand"], &hand.to_uppercase());
            }
            for line in &after {
                p.say("div", &[], line);
            }
        });
        let words = if seen.tell { "Hide the winning hand" } else { "Show the winning hand" };
        p.button(&[when(seen.tell, "on")], Act::Do(Ask::Tell), |p| p.text(words));
    });
}

pub struct Pages {
    pub watched: Watched<Reader>,
    map: StageMap<Land>,
}

impl Pages {
    /// `ratio` is that of the screen; `run` any number, another one each time the program runs.
    pub fn new(kept: &Kept, ratio: f32, run: u32) -> Pages {
        let reader = Reader { tell: kept.is_on(TELL, false) };
        let mut map = StageMap::new(Land::default(), ratio, run);
        map.words[0] = "The map of the stage shows here while you play.";
        Pages { watched: Watched::new(reader), map }
    }
}

/// What earlier versions kept: the button as the player left it, one byte.
pub fn earlier(record: &mut dyn FnMut(&str) -> Option<Vec<u8>>, kept: &mut Kept) {
    if let Some(&[tell, ..]) = record(TELL).as_deref() {
        kept.fill(TELL, if tell == 1 { "on" } else { "off" });
    }
}

impl Game for Pages {
    type Ask = Ask;

    const STYLE: Style = Style { sheets: &[stagemap::STYLE, STYLE], letters: [5.4, 6.4], look: &[] };

    fn after_frame(&mut self, c: &Console, _kept: &mut Kept) {
        self.map.after_frame(c);
        self.watched.after_frame(c);
    }

    fn entries(&self) -> Vec<Entry> {
        vec![Entry::new("map", "Map"), Entry::new("hands", "Hands")]
    }

    fn wanted(&self) -> Option<Wanted> {
        let seen = self.watched.seen()?;
        let page = if seen.r#match.is_some() { "hands" } else { seen.at.is_some().then_some("map")? };
        Some(Wanted { page, scene: "" })
    }

    fn page<'a>(&'a self, id: &str, room: Room<'a>, p: &mut P<'a>) {
        let Some(seen) = self.watched.seen() else { return };
        if id == "hands" {
            match_page(p, seen);
        } else {
            self.map.page(p, room, seen.shown.as_ref(), Ask::Map);
        }
    }

    fn ask(&mut self, ask: Ask, kept: &mut Kept) -> Option<&'static str> {
        if ask == Ask::Tell {
            let tell = !self.watched.view.tell;
            self.watched.view.tell = tell;
            // The hand that was held back is there again from the next frame on.
            if let Some(seen) = self.watched.seen_mut() {
                seen.tell = tell;
                seen.hide();
            }
            kept.turn(TELL, tell);
        }
        None
    }

    fn moved(&mut self, _ask: Ask, gesture: Gesture, now: f64) {
        self.map.moved(gesture, now);
    }

    fn set_state(&mut self, _state: &str, _frame: u64) {
        self.map.reset();
    }

    fn moving(&self, now: f64) -> bool {
        self.map.moving(now)
    }
}
