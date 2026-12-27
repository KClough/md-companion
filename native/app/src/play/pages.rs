// SPDX-License-Identifier: GPL-3.0-only
//! The pages of the game being played: what is passed to them, what they ask of the game, and what they store.
//!
//! What they keep between plays is one record among the game's notes, `RECORD`, apart from every save. A record that
//! cannot be read stays as it is and is never overwritten. Explored-map data is part of each saved state
//! (`Moment::view`), in the same format as in older versions.

use super::Play;
use crate::beside::Shown;
use mdhost::{Area, Size};
use mdpages::beside::Rect;
use mdpages::ui::{Page, Screen};
use mdpages::{Act, Console, Entry, Extras, Game, Kept, Kind, Question, Room, Shown as Pages, Style};
use mdprogram::saves::{Notebook, Saves};
use mdprogram::settings::{OwnSetting, Settings};
use shared::follow::Follow;
use shared::nameentry::Prompt;
use shared::pages::{Follows, PictureShown, Second, Squares, With, THEME};
use shared::{Module, Said};
use std::collections::hash_map::RandomState;
use std::hash::{BuildHasher, Hasher};

const RECORD: &str = "pages.txt";
/// Frames between two checks for a naming screen.
const LOOK_FOR_NAMES: u64 = 12;
/// Assumed until the real screen is known.
const SCREEN: Screen = Screen { width: 1280.0, height: 960.0, unit: 8.13, ratio: 2.23 };

/// The two pages that every game has. Their names among the pages and in the settings.
pub const SAVES: &str = "saves";
const TWEAKS: &str = "tweaks";

/// The rows that a game's status displays take at the edge with the shortcut buttons, from its top and from its bottom.
const DISPLAYS_AT_SHORTCUTS: [(&str, [i32; 2]); 6] = [
    ("alien-3", [48, 41]),
    ("asterix-and-the-great-rescue", [36, 43]),
    ("rocket-knight-adventures", [32, 0]),
    ("rolo-to-the-rescue", [0, 24]),
    ("shining-force-2", [43, 0]),
    ("starflight", [84, 0]),
];

fn extras() -> Extras {
    let page = |id, title| Entry::new(id, title).kind(Kind::Player);
    Extras { entries: vec![page(SAVES, "Saves"), page(TWEAKS, "Tweaks")], sheet: mdmenus::shelf::STYLE, look: mdmenus::shelf::LOOK }
}

/// A game without pages of its own.
struct Bare;

impl Follows for Bare {}

impl Game for Bare {
    type Ask = ();

    const STYLE: Style = Style { sheets: &[], letters: [4.5, 4.5], look: &[] };

    fn after_frame(&mut self, _: &Console, _: &mut Kept) {}
    fn entries(&self) -> Vec<Entry> {
        Vec::new()
    }
    fn page<'a>(&'a self, _: &str, _: Room<'a>, _: &mut Page<'a, Act<()>>) {}
    fn ask(&mut self, _: (), _: &mut Kept) -> Option<&'static str> {
        None
    }
    fn changed(&mut self) -> bool {
        false
    }
}

pub struct Paged {
    pub second: Box<dyn Second>,
    /// Where `RECORD` is kept; none for a game without pages, or if the record cannot be read.
    book: Option<Notebook>,
    /// The game has pages of its own.
    pub own: bool,
    /// Something a page asked for is under way.
    waits: bool,
}

impl Paged {
    pub fn open(module: Option<&'static Module>, rom: &[u8], saves: &Saves, settings: &Settings) -> Paged {
        let pages = module.and_then(|m| m.pages);
        let book = saves.notebook();
        let (mut kept, readable) = match pages.map(|_| book.note(RECORD)) {
            Some(Ok(bytes)) => (Kept::read(&String::from_utf8_lossy(&bytes.unwrap_or_default())), true),
            _ => (Kept::default(), false),
        };
        if readable {
            earlier(module, &book, saves, settings, &mut kept);
        }
        let run = RandomState::new().build_hasher().finish() as u32;
        let with = |kept| With { rom, kept, screen: SCREEN, run, extras: extras() };
        if let Some(second) = pages.and_then(|p| (p.open)(with(kept))) {
            return Paged { second, book: readable.then_some(book), own: true, waits: false };
        }
        if pages.is_some() {
            crate::log("this game's pages have a style that cannot be read");
        }
        let second = with(Kept::default()).show(Bare).expect("the styles are our own");
        Paged { second, book: None, own: false, waits: false }
    }
}

/// Adds what the pages of older versions kept, in records of their own and in the settings.
fn earlier(module: Option<&'static Module>, book: &Notebook, saves: &Saves, settings: &Settings, kept: &mut Kept) {
    let Some((module, pages)) = module.and_then(|m| Some((m, m.pages?))) else { return };
    if let Some(page) = settings.raw(&format!("psc.panel.{}", module.game.id)) {
        kept.fill("page", page);
    }
    let own = format!("sfp.{}.", module.game.id);
    for (name, value) in settings.all().iter().filter_map(|(name, value)| Some((name.strip_prefix(&own)?, value))) {
        if !name.contains(['.', ' ']) {
            kept.fill(name, value);
        }
    }
    let Some(add) = pages.earlier else { return };
    let mut record = |name: &str| {
        let read = match name {
            "view-cartridge.json" => saves.seen_with_cartridge().map(|seen| seen.map(String::into_bytes)),
            _ => book.note(name),
        };
        // It is read again at the next start.
        read.unwrap_or_else(|why| {
            crate::log(&format!("what the pages kept in {name} {why}"));
            None
        })
    };
    add(&mut record, kept);
}

/// What follows the play: the pages, or the view of a game without them.
pub(super) fn following<'a>(paged: &'a mut Paged, view: &'a mut Option<Box<dyn Said>>) -> Option<&'a mut dyn Follow> {
    if paged.own { paged.second.follow() } else { view.as_mut()?.follow() }
}

/// The game's rows on the menu's page for the second screen.
fn rows(module: Option<&'static Module>) -> impl Iterator<Item = (&'static str, OwnSetting)> {
    let pages = module.and_then(|m| Some((m.game.id, m.pages?)));
    pages.into_iter().flat_map(|(game, pages)| pages.rows.iter().map(move |row| (game, row))).map(|(game, row)| {
        let words = |(value, words): &(&str, &str)| (value.to_string(), words.to_string());
        let own = OwnSetting {
            // The one row that earlier versions kept under another name for its game.
            kept: match (game, row.name) {
                ("ecco-tides-of-time", "map-marks") => "sfp.ecco2.map-marks".into(),
                _ => format!("sfp.{game}.{}", row.name),
            },
            label: row.label.into(),
            choices: row.choices.iter().map(words).collect(),
            normal: row.normal.into(),
            hint: row.hint.into(),
        };
        (row.name, own)
    })
}

impl Play {
    /// The game's own rows for the menu; none without pages.
    pub fn rows(&self) -> Vec<OwnSetting> {
        rows(self.module.filter(|_| self.paged.own)).map(|(_, own)| own).collect()
    }

    /// The layout of the shortcut buttons; None for a game without them.
    pub fn squares(&self) -> Option<Squares> {
        let pages = self.module?.pages.filter(|_| self.paged.own && self.traits.squares)?;
        Some(pages.squares)
    }

    /// How far the game's status displays reach into the edge with those buttons, from its top and from its bottom,
    /// in pixels of the screen.
    pub fn displays_at_shortcuts(&self, screen: Size) -> [f32; 2] {
        let rows = DISPLAYS_AT_SHORTCUTS.iter().find(|(id, _)| *id == self.id).map_or([0; 2], |(_, rows)| *rows);
        let (own, view) = (self.console_size(), self.picture_settings());
        let (width, height) = view.widescreen(screen, own).filter(|_| self.traits.wide).unwrap_or((own.width, own.height));
        // The console's own picture, as in a menu, may be drawn larger than the bigger one.
        let dot = (view.area(screen, own, width as usize, height as usize).height as f32 / height as f32).max(screen.height as f32 / own.height as f32);
        rows.map(|rows| rows as f32 * dot)
    }

    /// The empty space at the left of the picture, for a game with a page to show there. The least width is what the
    /// pages need for text of `em` pixels.
    pub fn strip(&mut self, em: f32) -> Option<Area> {
        let (screen, (width, height)) = (self.screen?, self.shown_size());
        if !(self.choices.strip && self.paged.second.pages().has_strip() && width > 0) {
            return None;
        }
        let left = self.picture_settings().area(screen, self.console_size(), width, height).x;
        let gap = (left as f32 * 0.06).round() as i32;
        let area = Area { x: gap, y: gap, width: left - 2 * gap, height: screen.height - 2 * gap };
        (area.width as f32 >= 6.5 * em).then_some(area)
    }

    /// The small box beside a list of the game's own; None while there is nothing to help with.
    pub fn helper(&mut self) -> Option<Shown> {
        let (width, height) = self.shown_size();
        let (screen, own) = (self.screen.filter(|_| self.paged.own && width > 0 && height > 0)?, self.console_size());
        let area = self.picture_settings().area(screen, own, width, height);
        let corner = self.console.game.picture.spot(0, 0);
        let dots = [area.width as f32 / width as f32, area.height as f32 / height as f32];
        let on_screen = |r: Rect| {
            let [across, down] = [r.x - corner.x, r.y - corner.y].map(|at| at as f32);
            [area.x as f32 + across * dots[0], area.y as f32 + down * dots[1], r.width as f32 * dots[0], r.height as f32 * dots[1]]
        };
        let (helper, look) = self.paged.second.pages().helper()?;
        Some(Shown::new(helper, look, on_screen))
    }

    pub fn has_pages(&self) -> bool {
        self.paged.own
    }

    /// The name and title of each page that the buttons for the previous and the next page lead to.
    pub fn panels(&mut self) -> Vec<(String, String)> {
        let entries = self.paged.second.pages().nav().entries();
        entries.iter().filter(|e| e.kind == Kind::Page).map(|e| (e.id.into(), e.title.clone())).collect()
    }

    pub fn pages(&mut self) -> &mut dyn Pages {
        self.paged.second.pages()
    }

    /// Passes the player's choices in the menu on to the pages.
    pub(super) fn tell_pages(&mut self, settings: &Settings) {
        let kept = self.paged.second.pages().kept();
        for (name, own) in rows(self.module.filter(|_| self.paged.own)) {
            let value = settings.get_own(&own);
            if name == THEME.name { kept.turn("theme", value != "standard") } else { kept.set(name, &value) }
        }
    }

    /// The player's names for the console's buttons, for pages that say what to press (`shared::pages::button_names`).
    pub fn name_buttons(&mut self, names: &str) {
        self.paged.second.pages().kept().set("buttons", names);
    }

    /// The size of the picture just drawn, for pages that mark on a map what it shows.
    pub(super) fn tell_picture(&mut self) {
        let corner = self.console.game.picture.spot(0, 0);
        let (width, height) = (self.shown.width as i32, self.shown.height as i32);
        let aspect = self.choices.view.aspect(self.console_size());
        let now = PictureShown { left: -corner.x, top: -corner.y, width, height, aspect };
        if width > 0 && self.told_picture != Some(now) {
            self.told_picture = Some(now);
            self.paged.second.pages().kept().set("picture", &now.write());
        }
    }

    /// Opens the box for a name while the game asks for one, and passes on what the player wrote.
    pub(super) fn update_name_box(&mut self) {
        let console = &mut *self.console;
        if let Some(name) = self.paged.second.pages().written() {
            let left = console.game.typed(&console.cpu, &console.board, &name);
            if !console.game.busy() {
                // The game cannot take it: the box opens again.
                self.names = None;
            }
            if !left.is_empty() {
                self.said.push(format!("Not typed (not in the game's letters, or no room): {left}"));
            }
        }
        if console.frame % LOOK_FOR_NAMES != 0 {
            return;
        }
        match console.game.prompt(&console.cpu, &console.board).filter(|_| self.choices.types) {
            Some(prompt) if self.names.is_none() => {
                let Prompt { label, hint, letters, longest, text } = prompt;
                self.paged.second.pages().ask_for(Some(Question { title: label.into(), hint, text, longest, letters }));
                self.names = Some(0);
            }
            Some(_) => self.names = Some(0),
            // While the game redraws its screen, one check may miss it.
            None => match &mut self.names {
                Some(looks) if *looks < 3 => *looks += 1,
                Some(_) => {
                    self.names = None;
                    self.paged.second.pages().ask_for(None);
                }
                None => {}
            },
        }
    }

    pub(super) fn follow(&mut self) -> Option<&mut dyn Follow> {
        following(&mut self.paged, &mut self.view)
    }

    /// After every frame that is played, and for the moment a rewind ended at.
    pub(super) fn show_pages(&mut self) {
        if !self.paged.own {
            return;
        }
        let mem = &self.console.board.mem;
        let console = Console {
            rom: mem.rom(),
            ram: &mem.ram[..],
            vdp: &self.console.board.vdp,
            battery: &mem.battery,
            frame: self.console.frame,
        };
        self.paged.second.pages().after_frame(&console, self.last as f64 / 1000.0);
        if self.paged.second.pages().wants_copy() {
            let state = self.console.save_state();
            self.paged.second.pages().take_copy(self.console.board.mem.rom(), &state);
        }
    }

    /// Writes what the pages keep to its record when that is due: seldom while the game runs, and at the end.
    pub(super) fn keep_pages(&mut self, now: f64) {
        let Some(book) = &self.paged.book else { return };
        if let Some(text) = self.paged.second.pages().kept().due(now) {
            book.keep_note(RECORD, text.into_bytes());
        }
    }

    /// Before a frame: passes what was asked for on a page to the game's touch controls.
    pub(super) fn pass_wishes(&mut self) {
        while let Some(wish) = self.paged.second.pages().wish() {
            self.paged.waits = true;
            self.touch(wish.into());
        }
    }

    /// Passes the messages of the game's touch controls to the page that asked, or shows them over the picture if none
    /// did.
    pub(super) fn pass_answers(&mut self) {
        let game = &mut self.console.game;
        let (lines, busy) = (std::iter::from_fn(|| game.said()).collect::<Vec<_>>(), game.busy());
        self.paged.second.pages().told(&lines, busy);
        if !self.paged.waits {
            self.said.extend(lines);
        }
        self.paged.waits &= busy;
    }

    /// The console's own number of the last frame, and whether several are run for each picture.
    pub fn frame_number(&self) -> (u64, bool) {
        (self.console.frame, self.speed() > 1.0)
    }
}
