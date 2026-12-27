// SPDX-License-Identifier: GPL-3.0-only
//! Implements the host's `Program`: which cartridge is played and whether it runs, what each screen shows, where input
//! goes, and when things are saved.

mod report;
mod saves;

use self::report::Report;
use self::saves::Saves;
use crate::beside::Beside;
use crate::buttons::{self, Buttons};
use crate::carrying;
use crate::desk::Desk;
use crate::find::{Found, Wanted};
use crate::notes::Notes;
use crate::over::{self, Over, Pressed};
use crate::page::{screen_size, Brush};
use crate::panels::Panels;
use crate::play::{Begin, Play, Saved, Start, Unreadable};
use crate::pads::{Controllers, Held, Keys};
use crate::record::{self, Record};
use crate::roms::{place_name, News, Roms};
use crate::games::title;
use crate::{clock, earlier, log, pads};
use mdhost::look::{Effect, Filter, Look};
use mdhost::sleep::Choice;
use mdhost::{About, Area, Ask, Canvas, Event, Next, Program, Screen, Shell, Size, Step, Touch};
use mdmenus::facts::{self, Chosen};
use mdmenus::{Answer, Facts, Menus, Seen};
use mdpages::Key;
use mdprogram::disk::{now, Folder};
use mdprogram::gamelist::PlayClock;
use mdprogram::keeper::Keeper;
use mdprogram::keys::{key_name, pad_name, Nav, Pad, PanelButtons, System, SELECT};
use mdprogram::saves::{Place, DAMAGED, UNREADABLE};
use mdprogram::settings::{Device, Settings, Shape};
use mdprogram::store::Store;
use mdprogram::carry;
use shared::touch::{Finger, Fingers, BACKSPACE, ENTER};
use std::sync::mpsc::{channel, Receiver};
use std::sync::Arc;
use std::time::{Duration, Instant};

/// How long leaving waits for pending writes. The host waits four seconds for `sleep`; writes that take longer continue
/// for as long as the system keeps the app alive.
const PATIENCE: Duration = Duration::from_secs(3);
/// How often an idle program checks whether its saves were written.
const LOOK: Duration = Duration::from_millis(500);
/// How often the program wakes while a flung list scrolls, and while a button is held.
const GLIDE: Duration = Duration::from_millis(8);
const HOLD: Duration = Duration::from_millis(16);
/// Frames between two updates of the time played.
const COUNT_EVERY: u32 = 300;

/// The folder picked for ROMs. `Settings::take_in` leaves keys like this one out, so it never goes to another device.
pub(crate) const ROM_FOLDER: &str = "device.romFolder";
/// The folder that saves are also kept in.
pub(crate) const SAVES_FOLDER: &str = "device.savesFolder";
/// Devices with a controller of their own, which Android may list late or not at all.
const OWN_PAD: [&str; 3] = ["Retroid Pocket Duo", "Retroid Pocket Flip2", "Retroid Pocket Flip2 (D1100)"];

/// Menu rows that this program does not implement: it always fills the screen, paces the frames by vsync and draws with the
/// GPU. Android has the first two.
const WITHOUT: &[&str] =
    &["refreshRate", "screenSleep", "fullScreen", "evenScroll", "gpu", "secondScreenWay", "secondScreenEdgeCheck"];

/// The triggers, by their numbers in the standard layout (`pads::common`).
const L2: u32 = 6;
const R2: u32 = 7;

/// Tags for the system's file and folder pickers.
const PICK_ROMS: u16 = 1;
const PICK_ONCE: u16 = 2;
const PICK_EXPORT: u16 = 3;
const PICK_IMPORT: u16 = 4;
const PICK_SAVES: u16 = 5;
const PICK_REPORT: u16 = 6;

/// The numbers of the program's own questions, which come back with `Chosen::Answer`.
const ASK_OTHER_COPY: u32 = 1;
const ASK_UNREADABLE: u32 = 2;
const ASK_WITHOUT_SAVING: u32 = 3;
const ASK_NOT_SAVED: u32 = 4;
const ASK_NEWER: u32 = 5;
const ASK_INCOMPLETE: u32 = 6;
const ASK_NO_IMPORT: u32 = 8;
const ASK_NEW_GAME: u32 = 7;

pub fn make(about: About, shell: Arc<dyn Shell>) -> Box<dyn Program> {
    Box::new(App::new(about, shell))
}

/// The state that the menus and pages were last refreshed for.
#[derive(Default, PartialEq)]
struct Shown {
    playing: bool,
    saved: Saved,
    slot: u8,
    paused: bool,
}

pub struct App {
    shell: Arc<dyn Shell>,
    keeper: Arc<Keeper>,
    desk: Desk,
    version: String,
    roms: Arc<Roms>,
    news: Receiver<News>,
    begun: Instant,
    awake: bool,

    play: Option<Play>,
    /// The cartridge in the console, to start it again.
    current: Option<Found>,
    /// Another app opened it: there is no list to go back to.
    launched: bool,
    /// Paused by the player, not by an open menu.
    paused: bool,
    /// No frame was drawn yet: `make_ready` runs first.
    fresh: bool,
    /// The ROM folders were scanned at least once since the start.
    scanned: bool,
    /// The line under the list is about the scan of the folders.
    looking: bool,
    /// The line under the list is from the start of the program. It stays until the player has seen it in a game.
    first: bool,
    /// The ticket of the cartridge being opened.
    coming: Option<u32>,
    tickets: u32,
    /// A cartridge whose save cannot be read, until the player answers.
    refused: Option<Found>,
    /// What to do if the player leaves although something is not saved.
    leaving: Option<Chosen>,
    saves: Saves,

    menus: Option<Menus>,
    brush: Brush,
    notes: Option<Notes>,
    /// The game's pages, on the second screen or over the game.
    panels: Option<Panels>,
    /// Opens the pages over the game on a device with one screen.
    over: Option<Over>,
    /// The column of pages beside the game is hidden for now.
    folded: bool,
    /// The small box beside the game's own lists, on such a device.
    beside: Option<Beside>,
    /// When the pages were last updated.
    pages_updated: Instant,
    /// Something on the pages is animated while the game is paused.
    gliding: bool,
    look: Look,
    /// The number of the graphics context that has the console's current picture as a texture.
    uploaded_to: Option<u32>,
    sizes: [Option<Size>; 2],
    /// The size the menus were last laid out for.
    laid_out: Option<Size>,
    changed: [bool; 2],
    shown: Shown,

    /// The host's buttons that are down, by controller.
    held: Vec<(i32, u32)>,
    panel_buttons: PanelButtons,
    /// The finger that is on the menus.
    finger: Option<i32>,
    fingers: Fingers,
    /// The menus need another update soon.
    busy: bool,
    ticked: Instant,

    clock: PlayClock,
    record: Record,
    report: Report,
    controllers: Controllers,
    keys: Keys,
    /// The on-screen controls, while a game is played.
    buttons: Option<Buttons>,
    /// A controller or a keyboard is in use, which hides the on-screen controls until the next tap.
    in_hand: bool,
    /// The system's on-screen keyboard is open.
    typing: bool,
    /// It writes into the text box on the pages.
    typing_pages: bool,
    /// The text box for a name was open at the last check.
    asked_name: bool,
}

impl App {
    pub fn new(about: About, shell: Arc<dyn Shell>) -> App {
        let folder = |name: &str| Box::new(Folder::new(about.data.join(name)));
        let mut store = Store::new(folder("saves"), folder("own"));
        let mut said = Vec::new();
        // Before any save is read.
        match carry::recover(&mut store) {
            Ok(true) => said.push("An import of saves was cut short. Your saves are as they were before it.".into()),
            Ok(false) => {}
            Err(why) if store.holds() => {
                said.push(format!("An import of saves was cut short: a save {why}. {}", carrying::not_back(store.held(), &|id| title(id).into())));
            }
            Err(_) => said.push("An import of saves was cut short, and its list of what it replaced is damaged. Some saves may be those of the file.".into()),
        }
        let (mut settings, troubles) = Settings::load(&store);
        let android = about.system.starts_with("Android");
        let came = if android { earlier::bring(&about.data, &about.version, &mut store, &mut settings) } else { Default::default() };
        said.extend(came.lines);
        said.extend(troubles.iter().map(|(file, why)| {
            let now = if settings.locked(file) { "It stays as it is." } else { "What the version before kept takes its place." };
            format!("{file} {why}. {now}")
        }));

        // On these a second screen is built into the device.
        let own_screens = android || about.handheld;
        let own_pad = about.handheld || OWN_PAD.iter().any(|model| model.eq_ignore_ascii_case(&about.model));
        let starting = Device { handheld: true, touch_first: true, second_display: about.two_screens, a_right: about.handheld };
        if !came.settings_wait {
            settings.first_start(starting, own_screens);
        }
        let device = facts::Device {
            starting,
            android: own_screens,
            touch: true,
            own_pad,
            pad_only: own_pad,
            shape: Shape::Handheld,
            full_screen: true,
            types: android,
            picks: about.pickers,
            without: if android { &WITHOUT[2..] } else { WITHOUT },
            version: about.version.clone(),
            ..Default::default()
        };

        let slow = shell.clone();
        let keeper = Arc::new(Keeper::new(store, move || slow.give_way()));
        let (tell, news) = channel();
        let mut own = about.roms.clone();
        if own.is_empty() {
            own.push(about.files.as_ref().unwrap_or(&about.data).join("roms"));
        }
        // Its last two names, as in `roms/megadrive`.
        let own_name = own[0].iter().rev().take(2).map(|name| name.to_string_lossy()).collect::<Vec<_>>();
        let own_name = own_name.into_iter().rev().collect::<Vec<_>>().join("/");
        let picked = settings.raw(ROM_FOLDER).map(String::from);
        let roms = Roms::new(own, about.data.join("export.tmp"), picked, shell.clone(), keeper.clone(), about.version.clone(), tell);

        let mut app = App {
            keeper,
            desk: Desk::new(Facts { device, ..Default::default() }, settings),
            version: about.version,
            roms,
            news,
            begun: Instant::now(),
            awake: false,
            play: None,
            current: None,
            launched: false,
            paused: false,
            fresh: false,
            scanned: false,
            looking: false,
            first: !said.is_empty(),
            coming: None,
            tickets: 0,
            refused: None,
            leaving: None,
            saves: Saves::default(),
            menus: None,
            brush: Brush::default(),
            notes: None,
            panels: None,
            over: None,
            folded: false,
            beside: None,
            pages_updated: Instant::now(),
            gliding: false,
            look: Look::default(),
            uploaded_to: None,
            sizes: [None; 2],
            laid_out: None,
            changed: [true; 2],
            shown: Shown::default(),
            held: Vec::new(),
            panel_buttons: PanelButtons::default(),
            finger: None,
            fingers: Fingers::default(),
            busy: false,
            ticked: Instant::now(),
            clock: PlayClock::default(),
            record: Record::new(),
            report: Report::new(format!("{}, {}", about.model, about.system)),
            controllers: Controllers::default(),
            keys: Keys::default(),
            buttons: None,
            in_hand: false,
            typing: false,
            typing_pages: false,
            asked_name: false,
            shell,
        };
        app.desk.facts.list.line = said.join(" ");
        app.desk.facts.carry.undo = carry::can_undo(&app.keeper.store());
        app.roms.share(app.desk.settings.raw(SAVES_FOLDER).map(String::from), false);
        app.desk.facts.folder.name = own_name;
        app.name_folder();
        app.list_games();
        app.tell_device();
        app.keep_settings();
        app
    }

    fn now(&self) -> u64 {
        self.begun.elapsed().as_millis() as u64
    }

    fn seconds(&self) -> f64 {
        self.begun.elapsed().as_secs_f64()
    }

    /// Passes on the settings that the system applies.
    fn tell_device(&self) {
        self.shell.ask(Ask::SecondScreen(self.desk.get("secondScreen") == "auto"));
        self.shell.ask(Ask::Sixty(self.desk.get("refreshRate") == "60"));
        self.shell.ask(Ask::ScreenSleep(match self.desk.get("screenSleep").as_str() {
            "auto" => Choice::Auto,
            "never" => Choice::Never,
            minutes => minutes.parse().map_or(Choice::Device, Choice::Minutes),
        }));
    }

    fn keep_settings(&mut self) {
        for (file, bytes) in self.desk.settings.to_write() {
            self.keeper.keep(file, bytes, None);
        }
    }

    /// A line for the player: over the game, or under the list.
    fn say(&mut self, line: impl Into<String>) {
        let line = line.into();
        self.record.event(&line);
        match &mut self.notes {
            Some(notes) if self.play.is_some() => notes.say(line),
            _ => {
                self.looking = false;
                self.desk.facts.list.line = line;
                self.refresh_menus();
            }
        }
    }

    fn name_folder(&mut self) {
        let picked = self.desk.settings.raw(ROM_FOLDER).map(place_name);
        let folder = &mut self.desk.facts.folder;
        folder.opens_files = self.desk.facts.device.picks;
        if !folder.opens_files {
            return;
        }
        folder.name = picked.unwrap_or(if folder.files.is_empty() { String::new() } else { "MD Companion's own folder".into() });
        self.desk.facts.carry.folder = Some(self.desk.settings.raw(SAVES_FOLDER).map(place_name).unwrap_or_default());
    }

    fn list_games(&mut self) {
        let line = std::mem::take(&mut self.desk.facts.list.line);
        self.desk.facts.list = facts::List { line, ..self.roms.list(&self.desk.settings) };
    }

    fn refresh_menus(&mut self) {
        if let Some(menus) = &mut self.menus {
            menus.facts_changed(&self.desk);
        }
    }

    /// Opens the game list, or its page that exports and imports saves.
    fn open_list(&mut self, saves: bool) {
        self.list_games();
        let Some(menus) = &mut self.menus else { return };
        if saves { menus.open_saves(&self.desk) } else { menus.open_list(&self.desk) }
        self.opened();
        if self.scanned {
            // Files may have come meanwhile.
            self.roms.scan();
        }
    }

    /// Tells the menus what is held as a page opens, so that it does not act on the page.
    fn opened(&mut self) {
        let (pad, now) = (self.pad(), self.now());
        if let Some(menus) = &mut self.menus {
            menus.pad(&pad, now, &mut self.desk);
        }
        self.finger = None;
        self.busy = true;
        self.changed[0] = true;
    }

    fn take_news(&mut self) {
        while let Ok(news) = self.news.try_recv() {
            let facts = &mut self.desk.facts;
            match news {
                News::Games(line) => {
                    // An empty line clears only the scan's own message.
                    if !self.first && (!line.is_empty() || self.looking) {
                        self.looking = !line.is_empty();
                        facts.list.line = line;
                    }
                    self.list_games();
                }
                News::Files(files) => {
                    self.scanned = true;
                    facts.folder.files = files;
                    self.name_folder();
                }
                News::Adding(adding) => {
                    if adding.is_some() {
                        facts.folder.report.clear();
                    }
                    facts.folder.adding = adding;
                }
                News::Report(report) => facts.folder.report = report,
                News::Found(ticket, found) if self.coming == Some(ticket) => {
                    self.coming = None;
                    let first = std::mem::take(&mut facts.list.line);
                    let first = Some(first).filter(|_| std::mem::take(&mut self.first));
                    match found {
                        Ok(found) => {
                            // The menu may still be open over the previous game.
                            if let Some(menus) = self.menus.as_mut().filter(|menus| menus.seen() == Seen::Menu) {
                                menus.close();
                            }
                            self.start(found, Begin::Usual);
                            first.into_iter().for_each(|line| self.say(line));
                        }
                        Err(line) => self.say(line),
                    }
                }
                News::Found(..) => {}
                News::Synced(done) => self.synced(done),
                News::Said(line) => self.say(line),
                News::Carried(said, taken) => self.carried(said, taken),
                News::Newer(waiting, games) => self.ask_newer(waiting, &games),
                News::Incomplete(place, missing) => self.ask_incomplete(place, &missing),
            }
        }
        self.refresh_menus();
    }

    /// The ticket for opening a cartridge. Answers to earlier tickets are ignored.
    fn new_ticket(&mut self) -> u32 {
        self.tickets += 1;
        self.coming = Some(self.tickets);
        self.tickets
    }

    /// Starts a cartridge in place of the current one, once everything of that one is written.
    fn start(&mut self, found: Found, begin: Begin) {
        if self.saves.importing {
            return self.say("Saves are being imported. Start the game when that is done.");
        }
        self.refused = None;
        if self.play.is_some() && !self.leave() {
            return self.say("The other game was not started: this one could not be saved. Check free space.");
        }
        self.play = None;
        // Its question closes with the list, so the file there stays.
        self.export_answered(false);
        let holds = self.keeper.store().holds();
        // If this fails, the game's save cannot be read, and the player is asked.
        let recovered = holds && carry::recover(&mut self.keeper.store()).is_ok();
        self.buttons = None;
        self.roms.plays(Some(&found.copy.id));
        let start = Start {
            copy: &found.copy,
            rom: &found.rom,
            keeper: &self.keeper,
            settings: &self.desk.settings,
            device: self.desk.facts.device.starting,
            version: &self.version,
            begin,
        };
        match Play::start(start) {
            Ok(mut play) => {
                play.set_screen(self.sizes[Screen::Main as usize]);
                self.desk.settings.started(&play.id, now());
                self.record.event(&format!("started: {}", play.title));
                self.play = Some(play);
                self.current = Some(found);
                (self.paused, self.folded) = (false, false);
                self.fresh = true;
                self.fingers = Fingers::default();
                self.settings_changed();
                self.changed = [true; 2];
                self.begin_pages();
                if recovered {
                    self.desk.facts.carry.undo = carry::can_undo(&self.keeper.store());
                    self.say("The saves an import had replaced are back.");
                }
            }
            Err(Unreadable { damaged }) => {
                self.refused = Some(found);
                self.clear_game();
                self.ask_unreadable(damaged);
            }
        }
    }

    fn ask_unreadable(&mut self, damaged: bool) {
        self.show_list();
        let answer = |number, yes, words: &str, detail: &str| Answer { number, yes, words: words.into(), detail: detail.into() };
        let mut answers = vec![answer(ASK_UNREADABLE, true, "Try again", "")];
        if damaged {
            answers.push(answer(ASK_NEW_GAME, true, "Start a new game", "The damaged save is kept."));
        }
        answers.push(answer(ASK_WITHOUT_SAVING, true, "Play without saving", "Progress won't be saved."));
        answers.push(answer(ASK_UNREADABLE, false, "Back to games", ""));
        let title = self.refused.as_ref().map_or(String::new(), |f| f.copy.title.clone());
        if let Some(menus) = &mut self.menus {
            menus.ask_for_one(&title, if damaged { DAMAGED } else { UNREADABLE }, answers, &self.desk);
        }
        self.opened();
    }

    /// Opens the list, unless it is open already.
    fn show_list(&mut self) {
        if let Some(menus) = self.menus.as_mut().filter(|menus| menus.seen() != Seen::List) {
            // The game's menu would stay open over the list.
            menus.close();
            self.open_list(false);
        }
    }

    fn ask(&mut self, title: impl Into<String>, body: &str, yes: &str, no: &str, number: u32) {
        if let Some(menus) = &mut self.menus {
            menus.ask(&title.into(), body, yes, no, number, &self.desk);
        }
        self.opened();
    }

    /// Saves everything that is not saved yet, the most valuable first. False when something could not be written in
    /// time.
    fn leave(&mut self) -> bool {
        if let Some(play) = &mut self.play {
            play.leave();
        }
        self.count_time(false);
        self.keep_settings();
        self.keeper.flush(PATIENCE)
    }

    /// Leaves the game for `what`. False when the player is asked first; then nothing has changed.
    fn left(&mut self, what: Chosen, anyway: bool) -> bool {
        if self.play.is_some() {
            let written = self.leave();
            let refused = self.keeper.refused();
            if !anyway && (refused || !written) {
                self.leaving = Some(what);
                let why = if written { "A newer version of MD Companion made some of this game's files. Update the app." } else { "Check free space." };
                self.ask("Leave the game?", &format!("Not everything could be saved. {why}"), "Leave anyway", "Stay", ASK_NOT_SAVED);
                return false;
            }
        }
        self.clear_game();
        self.sync_folder();
        self.desk.facts.list.line.clear();
        true
    }

    /// Clears everything about the game that was played, on both screens too.
    fn clear_game(&mut self) {
        self.play = None;
        self.buttons = None;
        self.roms.plays(None);
        self.current = None;
        self.fresh = false;
        self.paused = false;
        self.desk.facts.game = facts::Game::default();
        self.desk.facts.play = facts::Play::default();
        self.desk.facts.states = facts::States::default();
        self.read_buttons();
        self.changed = [true; 2];
        self.begin_pages();
    }

    /// Sets up the pages for the current game, or for none: on the second screen, or over the game.
    fn begin_pages(&mut self) {
        let [main, second] = self.sizes;
        let (shortcuts, stays, docked) = (self.shortcuts(), self.pad_on_screen(), self.docked());
        self.apply_room();
        (self.panels, self.over) = match (second, main, &mut self.play) {
            (Some(size), ..) => (self.panels.take().filter(|panels| panels.is_for(size, None)).or_else(|| Some(Panels::new(size, None))), None),
            (None, Some(size), Some(play)) if play.has_pages() => {
                let mut over = Over::new(size, shortcuts, docked, play);
                over.stays = stays;
                (Some(Panels::new(over.room(), Some(over.page))), Some(over))
            }
            _ => (None, None),
        };
        if let Some(panels) = &mut self.panels {
            panels.begin(self.play.as_mut(), second.is_none() && !docked);
        }
        self.beside = match (second, main) {
            (None, Some(size)) if self.over.is_some() && !docked => self.beside.take().filter(|beside| beside.is_for(size)).or_else(|| Some(Beside::new(size))),
            _ => None,
        };
    }

    /// Lays out the pages over the game again if the size of the only screen or the shortcut buttons changed.
    fn lay_out_over(&mut self) {
        let [Some(size), None] = self.sizes else { return };
        let clear = self.play.as_ref().map_or([0.0; 2], |play| play.displays_at_shortcuts(size));
        if !self.over.as_ref().is_some_and(|over| over.is_for(size, &self.shortcuts(), self.docked(), clear)) {
            self.begin_pages();
        }
    }

    /// The setting for opening the pages by touch. The shortcut buttons are off while the on-screen controls are shown, because
    /// they would overlap.
    fn shortcuts(&self) -> String {
        let chosen = self.desk.get("overTabs");
        if chosen == "on" && self.pad_on_screen() { "off".into() } else { chosen }
    }

    /// Whether the player wants the pages in a column beside the game, on a device with one screen.
    fn has_column(&self) -> bool {
        let Some(play) = self.play.as_ref().filter(|play| play.has_pages()) else { return false };
        let layout = self.desk.settings.layout(&play.id, self.desk.facts.device.shape);
        self.sizes[Screen::Second as usize].is_none() && matches!(layout, "beside" | "third")
    }

    fn docked(&self) -> bool {
        self.has_column() && !self.folded
    }

    /// The size of the part of the main screen that the game has.
    fn room(&self) -> Option<Size> {
        self.sizes[Screen::Main as usize].map(|size| if self.docked() { over::beside_game(size).0 } else { size })
    }

    fn apply_room(&mut self) {
        let room = self.room();
        self.play.iter_mut().for_each(|play| play.set_screen(room));
    }

    /// Handles the button for the panels: shows or hides that column, or opens or closes the pages over the
    /// game.
    fn turn_panels(&mut self) {
        if self.over_open() {
            self.close_over();
        } else if self.has_column() {
            self.folded = !self.folded;
            self.layout_changed();
        } else {
            self.open_over();
        }
    }

    /// To be called when the layout of the only screen has changed.
    fn layout_changed(&mut self) {
        self.lay_out_over();
        self.update_buttons();
        if let Some(play) = &mut self.play {
            play.redraw();
            self.beneath_changed();
        }
    }

    fn over_open(&self) -> bool {
        self.over.as_ref().is_some_and(|over| over.open)
    }

    /// Opens the pages over the game, which pauses meanwhile unless the player chose otherwise.
    fn open_over(&mut self) {
        if self.over_open() || self.menus_open() || self.play.is_none() || self.over.is_none() {
            return;
        }
        let holds = self.desk.get("overPause") != "run" && !self.paused;
        if holds {
            self.stop();
        }
        self.release_all();
        let pad = self.pad();
        if let (Some(over), Some(panels)) = (&mut self.over, &mut self.panels) {
            (over.open, over.holds) = (true, holds);
            over.navigator.reset(&pad);
            panels.invalidate();
        }
        self.changed[0] = true;
    }

    fn close_over(&mut self) {
        let Some(over) = self.over.as_mut().filter(|over| over.open) else { return };
        (over.open, over.holds) = (false, false);
        if let Some(play) = &mut self.play {
            play.pages().nav().list = false;
            // The press that closed them must not reach the game.
            play.await_release();
        }
        self.changed[0] = true;
    }

    /// Handles a press on a shortcut button or on the single button. The shortcut of the page already shown closes the pages.
    fn press_over(&mut self, what: Pressed) {
        let (open, now) = (self.over_open(), self.seconds());
        self.open_over();
        let Some(play) = self.play.as_mut().filter(|_| self.over.as_ref().is_some_and(|over| over.open)) else { return };
        let nav = play.pages().nav();
        let close = match what {
            Pressed::Page(page) if open && nav.shown() == page && !nav.list => true,
            Pressed::Page(page) => {
                nav.open(page, now);
                false
            }
            Pressed::All => {
                nav.list = !(open && nav.back(now));
                false
            }
            Pressed::One => false,
        };
        if close {
            return self.close_over();
        }
        self.refresh_pages();
        self.changed[0] = true;
    }

    /// Handles a touch on the only screen for the pages over the game. False when the touch is for the game.
    fn touched_over(&mut self, finger: i32, touch: Touch, x: f32, y: f32) -> bool {
        let now = self.seconds();
        let (Some(over), Some(panels), Some(play)) = (&mut self.over, &mut self.panels, &mut self.play) else { return false };
        over.touched(now);
        if touch == Touch::Down && !over.on_page(x, y) {
            if !over.open && over.at(x, y).is_none() {
                return false;
            }
            over.beside.push(finger);
            return true;
        }
        if let Some(n) = over.beside.iter().position(|f| *f == finger) {
            if matches!(touch, Touch::Up | Touch::Cancel) {
                over.beside.remove(n);
            }
            if touch == Touch::Up {
                match over.at(x, y) {
                    Some(what) => self.press_over(what),
                    // The game beside the page was touched.
                    None => self.close_over(),
                }
            }
            return true;
        }
        if !over.shows() {
            return false;
        }
        let at = [x - over.page.x as f32, y - over.page.y as f32];
        if panels.touch(finger, touch, at, now, play, &mut self.desk) {
            self.close_over();
        }
        self.act();
        true
    }

    /// Moves the on-screen controls if the picture has moved.
    fn follow_picture(&mut self) {
        let (Some(play), Some(room)) = (&self.play, self.room()) else { return };
        if !self.buttons.as_ref().is_some_and(|buttons| buttons.is_by(play.area(room))) {
            self.update_buttons();
        }
        self.show_buttons();
    }

    /// Passes the controller to the pages over the game.
    fn work_over(&mut self) {
        let (pad, ms, now) = (self.pad(), self.now(), self.seconds());
        let Some(over) = &mut self.over else { return };
        for nav in over.navigator.update(&pad, ms) {
            let (Some(panels), Some(play)) = (&mut self.panels, &mut self.play) else { return };
            if panels.press(nav, now, play, &mut self.desk) {
                return self.close_over();
            }
            self.act();
            if !self.over_open() {
                return;
            }
        }
    }

    /// Has the pages laid out again, because something they may show changed outside the game.
    fn refresh_pages(&mut self) {
        if let Some(panels) = &mut self.panels {
            panels.invalidate();
        }
    }

    fn count_time(&mut self, visible: bool) {
        let seconds = self.clock.tick(self.now(), visible);
        if let Some(play) = self.play.as_ref().filter(|_| seconds > 0.0) {
            self.desk.settings.add_played(&play.id, seconds);
        }
    }

    fn menus_open(&self) -> bool {
        self.menus.as_ref().is_some_and(|menus| menus.seen() != Seen::Nothing)
    }

    fn running(&self) -> bool {
        let held = self.paused || self.fresh || self.over.as_ref().is_some_and(|over| over.holds);
        self.awake && self.play.is_some() && !held && !self.menus_open()
    }

    /// To be called whenever the game stops running: autosaves, and saves the settings and the time played.
    fn stop(&mut self) {
        self.release_all();
        if let Some(play) = &mut self.play {
            play.pause();
        }
        self.report.rate.last = None;
        self.count_time(false);
        self.keep_settings();
        self.changed[0] = true;
    }

    fn open_menu(&mut self) {
        if self.play.is_none() || self.menus_open() {
            return;
        }
        self.close_over();
        self.release_all();
        if !self.paused {
            self.stop();
        }
        self.sync();
        if let Some(menus) = &mut self.menus {
            menus.open_menu();
        }
        self.opened();
    }

    fn pause(&mut self, on: bool) {
        if on && !self.paused {
            self.stop();
        }
        if !on {
            if let Some(menus) = self.menus.as_mut().filter(|menus| menus.seen() == Seen::Menu) {
                menus.close();
            }
        }
        self.paused = on;
        self.changed[0] = true;
    }

    fn settings_changed(&mut self) {
        let look = Look {
            filter: match self.desk.get("filter").as_str() {
                "sharp-bilinear" => Filter::SharpBilinear,
                "bilinear" => Filter::Bilinear,
                "scale2x" => Filter::Scale2x,
                "xbr" => Filter::Xbr,
                _ => Filter::Sharp,
            },
            effect: match self.desk.get("effect").as_str() {
                "scanlines" => Effect::Scanlines,
                "crt" => Effect::Crt,
                "fast-crt" => Effect::FastCrt,
                _ => Effect::None,
            },
            strong: self.desk.get("strength") == "strong",
        };
        if look != self.look {
            self.look = look;
            self.beneath_changed();
        }
        if self.desk.get("fps") != "on" {
            self.report.rated.clear();
        }
        self.report.tells_input = self.desk.get("input") == "on";
        self.report.tells_log = self.desk.get("log") == "on";
        self.report.logged = u64::MAX;
        self.tell_info();
        if let Some(play) = &mut self.play {
            play.settings_changed(&self.desk.settings, self.desk.facts.device.starting);
        }
        self.read_game();
        self.refresh_pages();
        self.lay_out_over();
        self.update_buttons();
    }

    /// Reads the game's facts and button layouts again. The Tweaks that are on can change both.
    fn read_game(&mut self) {
        self.desk.facts.game = self.play.as_mut().map(Play::game).unwrap_or_default();
        self.read_buttons();
        self.refresh_menus();
    }

    fn read_buttons(&mut self) {
        self.desk.read_buttons(&self.play.as_ref().map(Play::own_places).unwrap_or_default());
        self.name_buttons();
    }

    /// The still picture under the menu has changed.
    fn beneath_changed(&mut self) {
        self.brush.forget();
        self.changed[0] = true;
    }

    /// Does what was chosen in the menus and on the second screen, in order.
    fn act(&mut self) {
        while let Some(what) = self.desk.queue.pop_front() {
            self.carry_out(what);
        }
        self.keep_settings();
    }

    fn carry_out(&mut self, what: Chosen) {
        match what {
            Chosen::Setting("secondScreen" | "refreshRate" | "screenSleep") => self.tell_device(),
            Chosen::Layout => {
                self.tell_device();
                self.folded = false;
                self.layout_changed();
            }
            Chosen::Setting("console") => {
                // The console of another region is another machine: the game starts again.
                if !self.leave() {
                    return self.say("The game was not started again: it could not be saved. Check free space.");
                }
                if let Some(found) = self.current.take() {
                    self.start(found, Begin::OtherRegion);
                }
            }
            Chosen::Setting(_) | Chosen::Own(_) => {
                self.record.event(&match &what {
                    Chosen::Setting(key) => format!("setting {key} = {}", self.desk.get(key)),
                    Chosen::Own(name) => format!("setting {name} = {}", self.desk.settings.raw(name).unwrap_or("off")),
                    _ => String::new(),
                });
                if matches!(what, Chosen::Setting("overTabs")) {
                    self.lay_out_over();
                }
                self.settings_changed();
                if let Some(play) = &mut self.play {
                    play.redraw();
                    self.beneath_changed();
                }
            }
            Chosen::Buttons => self.settings_changed(),
            Chosen::FullScreen(_) => {}
            Chosen::Type(text) => {
                self.typing = true;
                self.shell.ask(Ask::Type(Some(text)));
            }
            Chosen::Resume => self.paused = false,
            Chosen::Pause(on) => {
                // The player decided: closing the pages no longer changes it.
                self.over.iter_mut().for_each(|over| over.holds = false);
                self.pause(on);
            }
            Chosen::ChangeGame if self.left(Chosen::ChangeGame, false) => self.open_list(false),
            Chosen::CarrySaves if self.left(Chosen::CarrySaves, false) => self.open_list(true),
            Chosen::Quit if self.left(Chosen::Quit, false) => self.quit(),
            Chosen::ChangeGame | Chosen::CarrySaves | Chosen::Quit => {}
            Chosen::Play(game, copy) => {
                let title = self.desk.facts.list.games.iter().find(|g| g.id == game).map_or("", |g| &g.title);
                self.desk.facts.list.line = format!("Starting {title}");
                self.refresh_menus();
                self.launched = false;
                let ticket = self.new_ticket();
                self.roms.open(ticket, &game, copy);
            }
            Chosen::Remove { .. } if self.saves.importing => self.say("Saves are being imported. Remove the game when that is done."),
            Chosen::Remove { game, saves_too } => {
                self.roms.remove(game, saves_too);
                self.list_games();
                self.refresh_menus();
            }
            Chosen::ChooseFolder => self.shell.ask(Ask::PickFolder { tag: PICK_ROMS, write: false }),
            Chosen::PlayOnce => self.shell.ask(Ask::PickFile { tag: PICK_ONCE }),
            Chosen::Add(files) => self.roms.add(files),
            Chosen::StopAdding => self.roms.stop_adding(),
            Chosen::ExportSaves if !self.desk.facts.carry.working => {
                let name = carry::backup_name(&clock::date(now()));
                self.shell.ask(Ask::SaveAs { tag: PICK_EXPORT, name, kind: "application/json".into() });
            }
            Chosen::ImportSaves if !self.desk.facts.carry.working => self.shell.ask(Ask::PickFile { tag: PICK_IMPORT }),
            Chosen::UndoImport if !self.desk.facts.carry.working => self.undo_import(),
            Chosen::ExportSaves | Chosen::ImportSaves | Chosen::UndoImport => {}
            Chosen::Answer(number, yes) => self.answered(number, yes),
            Chosen::Mark => self.mark(),
            Chosen::SaveReport => {
                self.report.text = self.record.text(&self.about(), &clock::iso(now()));
                self.shell.ask(Ask::SaveAs { tag: PICK_REPORT, name: record::file_name(now()), kind: "text/plain".into() });
            }
            Chosen::SavesFolder(true) => self.shell.ask(Ask::PickFolder { tag: PICK_SAVES, write: true }),
            Chosen::SavesFolder(false) => {
                self.share(None);
                self.refresh_menus();
            }
            Chosen::MovePlace(_) | Chosen::OpenPlaces => {}
            state => {
                let slot = self.play.as_ref().map_or(0, Play::slot);
                let Some(play) = &mut self.play else { return };
                match state {
                    Chosen::SaveState => play.save(),
                    Chosen::LoadState => play.load(Place::Slot(slot)),
                    Chosen::LoadAuto(n) => play.load(Place::Auto(n)),
                    Chosen::LoadExit => play.load(Place::Exit),
                    Chosen::UndoLoad => play.undo_load(),
                    Chosen::UndoSave => play.undo_save(),
                    Chosen::ResetGame => play.reset(),
                    _ => return,
                }
                // A paused game needs a new picture of the moment it is at now.
                if !self.running() {
                    self.play.iter_mut().for_each(Play::redraw);
                    self.beneath_changed();
                }
            }
        }
    }

    fn answered(&mut self, number: u32, yes: bool) {
        match number {
            ASK_OTHER_COPY => {
                if let Some(play) = &mut self.play {
                    play.answer(yes);
                }
            }
            ASK_UNREADABLE | ASK_NEW_GAME | ASK_WITHOUT_SAVING => {
                let begin = match number {
                    ASK_NEW_GAME => Begin::NewGame,
                    ASK_WITHOUT_SAVING => Begin::WithoutSaving,
                    _ => Begin::Usual,
                };
                if let Some(found) = self.refused.take().filter(|_| yes) {
                    self.start(found, begin);
                }
            }
            ASK_NOT_SAVED => match self.leaving.take().filter(|_| yes) {
                Some(Chosen::Quit) if self.left(Chosen::Quit, true) => self.quit(),
                Some(what) if self.left(what.clone(), true) => self.open_list(what == Chosen::CarrySaves),
                _ => {}
            },
            ASK_NEWER => self.import_answered(yes),
            ASK_NO_IMPORT => self.import_dropped(),
            ASK_INCOMPLETE => self.export_answered(yes),
            _ => {}
        }
    }

    fn quit(&mut self) {
        if let Some(menus) = &mut self.menus {
            menus.close();
        }
        self.shell.ask(Ask::Quit);
    }

    fn picked(&mut self, tag: u16, place: Option<String>) {
        let Some(place) = place else {
            // The player cancelled the picker.
            if tag == PICK_REPORT {
                self.say("Report not saved.");
            }
            return;
        };
        match tag {
            PICK_ROMS => {
                let in_use = [Some(&*place), self.desk.settings.raw(SAVES_FOLDER)];
                if let Some(old) = self.desk.settings.raw(ROM_FOLDER).filter(|old| !in_use.contains(&Some(old))) {
                    self.shell.ask(Ask::Forget { folder: old.into() });
                }
                self.desk.settings.set_raw(ROM_FOLDER, Some(&place));
                self.keep_settings();
                self.name_folder();
                self.desk.facts.folder.report.clear();
                self.roms.pick(place);
                self.roms.scan();
            }
            PICK_SAVES => self.share(Some(&place)),
            PICK_REPORT => self.roms.write_text(place, std::mem::take(&mut self.report.text)),
            PICK_ONCE => {
                let ticket = self.new_ticket();
                self.roms.open_place(ticket, place);
            }
            // Another app may have opened a file here, or a cartridge be on its way, while the picker was open.
            PICK_EXPORT | PICK_IMPORT if self.desk.facts.carry.working => {}
            PICK_IMPORT => self.import(place),
            PICK_EXPORT => self.export(place),
            _ => {}
        }
        self.refresh_menus();
    }

    /// All controllers merged into one, as the menus take it.
    fn pad(&self) -> Pad {
        pads::common(self.held.iter().fold(0, |all, (_, bits)| all | bits))
    }

    /// Releases all keys, on-screen controls and touches, so that a menu that opens now does not react to their release.
    fn release_all(&mut self) {
        self.keys.release();
        self.buttons.iter_mut().for_each(Buttons::release);
        if let Some(play) = &mut self.play {
            self.fingers.let_go(&mut |touch| play.touch(touch));
        }
    }

    /// Notes whether the player uses a controller or keyboard, or touches the screen.
    fn hold(&mut self, in_hand: bool) {
        if self.in_hand != in_hand {
            self.in_hand = in_hand;
            self.lay_out_over();
            self.update_buttons();
        }
    }

    fn pad_on_screen(&self) -> bool {
        match self.desk.get("touch").as_str() {
            "on" => true,
            "off" => false,
            _ => !self.desk.facts.device.own_pad && !self.in_hand,
        }
    }

    /// Updates the on-screen controls for the game's picture and the settings.
    fn update_buttons(&mut self) {
        let (Some(play), Some(screen)) = (&self.play, self.room()) else { return };
        let game = &self.desk.facts.game;
        let setup = buttons::Setup {
            screen,
            picture: play.area(screen),
            six_button: game.six_button,
            pad: self.pad_on_screen(),
            mark: self.desk.get("markbutton") == "on",
            touches: play.takes_touches(),
            words: game.button_names.clone(),
        };
        self.over.iter_mut().for_each(|over| over.stays = setup.pad);
        self.notes.iter_mut().for_each(|notes| notes.aside(setup.pad));
        match &mut self.buttons {
            Some(buttons) => buttons.update(setup),
            None => self.buttons = Some(Buttons::new(setup)),
        }
    }

    /// Tells the game's pages the names of the console's buttons on the controller or keyboard in use. The on-screen controls
    /// have the console's own names.
    fn name_buttons(&mut self) {
        let Some(play) = &mut self.play else { return };
        let (keys, pad) = mdmenus::Program::maps(&self.desk);
        let name = |button: &str| {
            let own = match self.controllers.other() {
                Some("Screen") => None,
                Some(_) => keys.codes(button).next().map(key_name),
                None => pad.codes(button).next().map(pad_name),
            };
            own.filter(|own| !own.is_empty()).unwrap_or_else(|| button.into())
        };
        play.name_buttons(&["A", "B", "C", "Start"].map(name).join("|"));
    }

    /// The player uses another input device now: `other` is the keyboard or the on-screen controls.
    fn now_used(&mut self, other: &'static str) {
        if self.controllers.other() != Some(other) {
            self.controllers.used(other);
            self.name_buttons();
        }
    }

    /// Handles a touch on the on-screen controls. False when it is for the game.
    fn touched_buttons(&mut self, finger: i32, touch: Touch, x: f32, y: f32) -> bool {
        let now = self.seconds();
        let Some(buttons) = &mut self.buttons else { return false };
        let Some(pressed) = buttons.touch(finger, touch, x, y, now) else { return false };
        self.now_used("Screen");
        match pressed {
            Some(buttons::Pressed::Menu) => self.open_menu(),
            Some(buttons::Pressed::Mark) => self.mark(),
            None if self.paused && touch == Touch::Down => self.pause(false),
            None => {}
        }
        true
    }

    fn key(&mut self, name: &'static str, text: Option<char>, [down, alone, again]: [bool; 3]) {
        if !down {
            return self.keys.change(name, false);
        }
        if self.menus_open() {
            if let Some(menus) = &mut self.menus {
                let mut letters = [0; 4];
                menus.key(name, text.map(|sign| &*sign.encode_utf8(&mut letters)), alone, again, &mut self.desk);
            }
            self.busy = true;
            return self.act();
        }
        if self.writes() {
            let key = match (name, text) {
                ("Enter" | "NumpadEnter", _) => Key::Done,
                ("Escape", _) => Key::Cancel,
                ("Backspace", _) => Key::Delete,
                (_, Some(letter)) if alone => Key::Letter(letter),
                _ => return,
            };
            self.play.iter_mut().for_each(|play| play.pages().write(key));
            return self.refresh_pages();
        }
        if again || !alone || self.play.is_none() {
            return;
        }
        self.hold(true);
        self.record.log(&format!("Keyboard: {}", key_name(name)));
        self.now_used("Keyboard");
        let action = mdmenus::Program::maps(&self.desk).0.action(name).map(String::from);
        let shift = self.keys.holds("ShiftLeft") || self.keys.holds("ShiftRight");
        let now = self.seconds();
        if self.over_open() {
            if name == "F9" || action.as_deref() == Some("companion") {
                self.close_over();
            } else if let (Some(nav), Some(panels), Some(play)) = (mdmenus::key_nav(name), &mut self.panels, &mut self.play) {
                if panels.press(nav, now, play, &mut self.desk) {
                    self.close_over();
                }
                self.act();
            }
            return;
        }
        if !shift && !self.paused {
            let digit = name.strip_prefix("Digit").or(name.strip_prefix("Numpad")).and_then(|digit| digit.parse::<u8>().ok());
            let key = match (name, text) {
                ("Enter" | "NumpadEnter", _) => Some(ENTER),
                ("Backspace", _) => Some(BACKSPACE),
                ("NumpadDecimal", _) | (_, Some('.' | ',')) if action.is_none() => Some('.'),
                _ if action.is_none() => digit.map(|digit| (b'0' + digit) as char),
                _ => None,
            };
            if key.is_some_and(|key| self.play.as_mut().is_some_and(|play| play.key(key))) {
                return;
            }
        }
        match (name, action.as_deref()) {
            ("Escape", _) => self.open_menu(),
            ("F9", _) => self.open_over(),
            (_, Some("companion")) => self.turn_panels(),
            (_, Some("pause")) => self.pause(!self.paused),
            (_, Some("save")) => self.carry_out(Chosen::SaveState),
            (_, Some("load")) => self.carry_out(Chosen::LoadState),
            (_, Some(step @ ("panelPrev" | "panelNext"))) => {
                if !self.docked() {
                    self.open_over();
                }
                if let (Some(panels), Some(play)) = (&mut self.panels, &mut self.play) {
                    panels.step(if step == "panelNext" { 1 } else { -1 }, play, now);
                }
            }
            (_, Some("fast")) if shift => self.play.iter_mut().for_each(Play::keep_fast),
            ("F6", None) => self.mark(),
            ("F7", None) => {
                let step = if shift { -1 } else { 1 };
                self.play.iter_mut().for_each(|play| play.change_slot(step, &mut self.desk.settings));
            }
            (_, action) => {
                if self.paused && matches!(action, Some("A" | "B" | "C" | "Start")) {
                    self.pause(false);
                }
                self.keys.change(name, true);
            }
        }
    }

    /// Follows the text box that the pages may have open.
    fn update_text_box(&mut self) {
        let types = self.desk.facts.device.types;
        let Some(play) = &mut self.play else {
            self.typing_pages = false;
            return;
        };
        let pages = play.pages();
        pages.has_system_keyboard(types);
        let writes = pages.writes().map(|(text, program, _)| (text.to_string(), program));
        let wanted = pages.wants_system_keyboard();
        match &writes {
            Some((text, _)) if wanted && types => {
                (self.typing, self.typing_pages) = (true, true);
                self.shell.ask(Ask::Type(Some(text.clone())));
            }
            Some(_) => {}
            None => self.typing_pages = false,
        }
        let name = writes.is_some_and(|(_, program)| program);
        if std::mem::replace(&mut self.asked_name, name) != name {
            self.refresh_pages();
            match &self.over {
                Some(over) if name && !over.shows() => self.say("Open the panels to type."),
                // The game enters it with its own buttons, and has to run for that.
                Some(over) if !name && over.open => self.close_over(),
                _ => {}
            }
        }
    }

    /// Whether a keyboard writes into that text box now, and not into the game.
    fn writes(&mut self) -> bool {
        let over = self.over.as_ref().filter(|over| over.open || !over.docked).map(|over| over.open);
        let writes = self.play.as_mut().and_then(|play| play.pages().writes().map(|(_, _, begun)| begun));
        match over {
            Some(true) => writes.is_some(),
            _ => writes == Some(true),
        }
    }

    /// Closes the system's on-screen keyboard once no text box needs it.
    fn update_keyboard(&mut self) {
        self.update_text_box();
        if self.typing && !self.typing_pages && !self.menus.as_ref().is_some_and(Menus::types) {
            self.typing = false;
            self.shell.ask(Ask::Type(None));
        }
    }

    fn button(&mut self, device: i32, button: u32, down: bool) {
        if down {
            self.hold(true);
        }
        let at = self.held.iter().position(|(d, _)| *d == device).unwrap_or_else(|| {
            self.held.push((device, 0));
            self.held.len() - 1
        });
        let other = self.controllers.other().is_some();
        self.record.log(&self.controllers.press(device, button, down));
        if other {
            self.name_buttons();
        }
        let bits = &mut self.held[at].1;
        *bits = if down { *bits | button } else { *bits & !button };
        if self.menus_open() {
            return self.work_menus();
        }
        if self.play.is_none() {
            return;
        }
        let pad = self.pad();
        let step = self.panel_buttons.update(pad.holds("panelPrev", &self.desk.pad), pad.holds("panelNext", &self.desk.pad));
        let both = [L2, R2].iter().all(|n| pad.down(*n));
        let own = |n: u32| self.desk.pad.action(&n.to_string()) == Some("companion");
        let fresh = pads::common(button);
        let own = !pad.down(SELECT) && (0..16).any(|n| fresh.down(n) && own(n));
        if down && own {
            self.turn_panels();
        } else if down && both && [L2, R2].iter().any(|n| fresh.down(*n)) {
            // L2 and R2 together open and close the pages over the game, or hand the controller to the column and back.
            if self.over_open() { self.close_over() } else { self.open_over() }
        }
        let shown = self.over.as_ref().is_none_or(Over::shows);
        if step != 0 && !shown {
            // The button for the previous or the next page opens them too.
            self.open_over();
        } else if let (true, Some(panels), Some(play)) = (step != 0, &mut self.panels, &mut self.play) {
            panels.step(step as isize, play, self.begun.elapsed().as_secs_f64());
        }
        if self.over_open() {
            return self.work_over();
        }
        // While the game runs, `Play::frame` reads the console's buttons and the combinations with Select.
        let pressed = pads::common(button).buttons;
        if !down || pressed == 0 || pad.down(SELECT) && !self.paused {
            return;
        }
        let number = pressed.trailing_zeros();
        match self.desk.pad.action(&number.to_string()) {
            Some("pause") => self.pause(!self.paused),
            Some("menu") if number != SELECT || self.paused => self.open_menu(),
            // A button of the game ends the pause.
            Some("A" | "B" | "C" | "Start") if self.paused => self.pause(false),
            _ => {}
        }
    }

    /// Passes the controller to the menus and carries out what was chosen.
    fn work_menus(&mut self) {
        let (pad, now) = (self.pad(), self.now());
        if let Some(menus) = &mut self.menus {
            menus.pad(&pad, now, &mut self.desk);
        }
        self.busy = true;
        self.act();
    }

    fn touched(&mut self, finger: i32, touch: Touch, x: f32, y: f32) {
        let seconds = self.seconds();
        if self.menus_open() {
            let Some(menus) = &mut self.menus else { return };
            match touch {
                Touch::Down if self.finger.is_none() => {
                    self.finger = Some(finger);
                    menus.down(x, y, seconds, false, &mut self.desk);
                }
                _ if self.finger != Some(finger) => {}
                Touch::Down => {}
                Touch::Move => menus.moves(x, y, seconds),
                Touch::Up => {
                    self.finger = None;
                    menus.up(x, y, seconds, &mut self.desk);
                }
                Touch::Cancel => {
                    self.finger = None;
                    menus.cancel();
                }
            }
            self.busy = true;
            return self.act();
        }
        if touch == Touch::Down && self.play.is_some() {
            self.hold(false);
        }
        if !self.over_open() && self.touched_buttons(finger, touch, x, y) || self.touched_over(finger, touch, x, y) {
            return;
        }
        if self.paused {
            if touch == Touch::Up {
                self.pause(false);
            }
            return;
        }
        let (now, size) = (self.now(), self.sizes[Screen::Main as usize]);
        let (Some(play), Some(size)) = (&mut self.play, size) else { return };
        let Some((pixel, inside)) = play.pixel_at(x, y) else { return };
        if touch == Touch::Down && !inside {
            return;
        }
        let (at, spot) = ((x / size.per_mm, y / size.per_mm), play.spot(pixel.0, pixel.1));
        let event = match touch {
            Touch::Down => Finger::Down(at, spot),
            Touch::Move => Finger::Move(at, spot),
            Touch::Up => Finger::Up(at, spot),
            Touch::Cancel => Finger::Cancel,
        };
        self.fingers.event(finger, event, now, &mut |touch| play.touch(touch));
    }

    /// Handles `Event::Time`, which comes while no frames run: held buttons repeat, and flung lists scroll.
    fn tick(&mut self) {
        let clock = self.seconds();
        let since = std::mem::replace(&mut self.ticked, Instant::now()).elapsed().as_secs_f32().min(0.05);
        if !self.menus_open() {
            self.busy = false;
            if self.over_open() {
                self.work_over();
            }
            return;
        }
        self.work_menus();
        if let Some(menus) = &mut self.menus {
            self.busy = menus.tick(since, clock, &mut self.desk);
        }
        self.act();
    }

    /// Updates the facts for the menus and the lines over the game. Runs every frame, so it does little when nothing
    /// changed.
    fn sync(&mut self) {
        let paused = !self.running();
        let mut shown = Shown::default();
        if let Some(play) = &mut self.play {
            for line in play.news() {
                self.record.event(&line);
                if let Some(notes) = &mut self.notes {
                    notes.say(line);
                }
            }
            shown = Shown { playing: true, saved: play.saved(), slot: play.slot(), paused };
            if self.menus.as_ref().is_some_and(|menus| menus.seen() == Seen::Menu) || shown != self.shown {
                self.desk.facts.play = facts::Play { paused, launched: self.launched, marks: self.record.marked(), ..play.moment_of_play() };
            }
            if let Some(notes) = &mut self.notes {
                notes.badge(if self.paused { "Paused".into() } else { play.badge() });
            }
        }
        if self.play.as_ref().is_some_and(|play| play.refused() != self.desk.facts.game.refused.len()) {
            self.read_game();
            self.refresh_pages();
        }
        if shown != self.shown {
            if shown.saved != self.shown.saved || shown.playing != self.shown.playing {
                self.desk.facts.states = self.play.as_ref().map(Play::states).unwrap_or_default();
            }
            self.shown = shown;
            self.refresh_menus();
            self.refresh_pages();
        }
        if let Some([title, text, yes, no]) = self.play.as_ref().and_then(Play::question).filter(|_| !self.menus_open()) {
            self.stop();
            self.ask(title, text, yes, no, ASK_OTHER_COPY);
        }
    }

    /// Runs after every event. Opens the list when no game is running or being opened.
    fn settle(&mut self) {
        // Before the first scan is done, an empty list does not mean that there are no games.
        let known = self.scanned || !self.desk.facts.list.games.is_empty();
        if self.awake && self.play.is_none() && self.coming.is_none() && known && !self.menus_open() {
            self.open_list(false);
        }
        self.update_keyboard();
        self.sync();
        if !self.running() {
            self.advance_pages(false);
            self.show_buttons();
        }
        self.update_over();
        self.tick_notes();
    }

    /// Updates the pages, after a frame or while the game is paused.
    fn advance_pages(&mut self, frame: bool) {
        let now = self.seconds();
        let since = std::mem::replace(&mut self.pages_updated, Instant::now()).elapsed().as_secs_f32().min(0.05);
        self.gliding = false;
        let closed = self.over.as_ref().is_some_and(|over| !over.shows());
        let (false, Some(panels), Some(play)) = (closed, &mut self.panels, &mut self.play) else { return };
        if frame {
            panels.frame(play, &self.desk, now, since);
        } else {
            self.gliding = panels.idle_frame(play, &self.desk, now, since);
        }
    }

    fn update_over(&mut self) {
        let now = self.seconds();
        if let (Some(over), Some(play)) = (&mut self.over, &mut self.play) {
            over.update(play, now);
        }
        if let (Some(beside), Some(play)) = (&mut self.beside, &mut self.play) {
            beside.update(play, now);
        }
    }

    /// Shows or hides the on-screen menu button, by the time since the last touch.
    fn show_buttons(&mut self) {
        let now = self.seconds();
        self.buttons.iter_mut().for_each(|buttons| buttons.show(now));
    }

    /// Removes expired lines over the game. Returns when the next one expires, in milliseconds.
    fn tick_notes(&mut self) -> Option<u64> {
        let (now, seen) = (self.now(), self.play.is_some() && !self.menus_open());
        self.notes.as_mut().filter(|_| seen).and_then(|notes| notes.tick(now))
    }

    fn screen(&mut self, screen: Screen, size: Option<Size>) {
        self.sizes[screen as usize] = size;
        self.changed[screen as usize] = true;
        if screen == Screen::Second {
            return self.begin_pages();
        }
        self.uploaded_to = None;
        self.apply_room();
        let Some(size) = size else { return };
        self.lay_out_over();
        self.update_buttons();
        let view = screen_size(size);
        if self.laid_out.replace(size) == Some(size) {
            return;
        }
        let made = match &mut self.menus {
            Some(menus) => menus.resize(view, &self.desk),
            None => Menus::new(view, &self.desk).map(|menus| self.menus = Some(menus)),
        };
        made.expect("the styles are our own");
        match &mut self.notes {
            Some(notes) => notes.resize(view),
            None => self.notes = Some(Notes::new(view)),
        }
    }

    /// Prepares textures, shaders, glyphs and pages before a game's first frame, so that they do not delay it.
    fn make_ready(&mut self, canvas: &mut dyn Canvas) {
        self.fresh = false;
        self.sync();
        if let Some(play) = &self.play {
            let (width, height) = play.picture_size();
            canvas.prepare(width, height);
        }
        self.uploaded_to = None;
        if let Some(menus) = &mut self.menus {
            // Laid out once now, the menu opens without delay later. `close` also closes the list.
            if menus.seen() != Seen::Menu {
                menus.open_menu();
                menus.show(&self.desk);
                menus.close();
            }
            self.brush.ready(menus.drawn().1, canvas);
        }
        if let Some(notes) = &mut self.notes {
            notes.ready(canvas);
        }
        self.update_buttons();
        if let Some(buttons) = &mut self.buttons {
            buttons.ready(canvas);
        }
        let now = self.seconds();
        if let (Some(panels), Some(play)) = (&mut self.panels, &mut self.play) {
            panels.ready(play, &self.desk, now, canvas);
        }
        self.update_over();
        if let Some(over) = &mut self.over {
            over.ready(canvas);
        }
        self.changed[0] = true;
    }

    /// The shapes of a screen's page, for drawing without a GPU, and whether the console's picture shows
    /// beneath them. None on the main screen while the game has it: then `layers` lie over it.
    pub fn shapes(&mut self, screen: Screen) -> Option<(&mdui::List, &mut mdui::Atlas, bool)> {
        if screen == Screen::Second {
            let play = self.play.as_mut();
            return self.panels.as_mut().map(|panels| panels.drawn(play)).map(|(list, atlas)| (list, atlas, false));
        }
        match self.menus.as_ref()?.seen() {
            Seen::Nothing => None,
            seen => self.menus.as_mut().map(|menus| menus.drawn()).map(|(list, atlas)| (list, atlas, seen == Seen::Menu)),
        }
    }

    /// Draws what lies over the running game, the lowest layer first.
    pub fn layers(&mut self, draw: &mut dyn FnMut(&mdui::List, &mut mdui::Atlas)) {
        let open = self.over_open();
        let notes = self.notes.as_mut().map(Notes::drawn);
        let buttons = self.buttons.as_mut().filter(|_| !open).map(Buttons::drawn);
        let over = self.over.as_mut().map(Over::drawn);
        let beside = self.beside.as_mut().filter(|_| !open).map(Beside::drawn);
        for (list, atlas) in if open { [over, notes, None, None] } else { [notes, over, beside, buttons] }.into_iter().flatten() {
            draw(list, atlas);
        }
    }

    /// The page over the game or beside it, and its area. None under the menus.
    pub fn page_over(&mut self) -> Option<(&mdui::List, &mut mdui::Atlas, Area)> {
        if self.menus_open() {
            return None;
        }
        if !self.over.as_ref().is_some_and(Over::shows) {
            return self.beside.as_mut()?.strip.drawn(self.play.as_mut()?);
        }
        let at = self.over.as_ref()?.page;
        let (list, atlas) = self.panels.as_mut()?.drawn(self.play.as_mut());
        Some((list, atlas, at))
    }

    fn draw_main(&mut self, canvas: &mut dyn Canvas) {
        canvas.look(self.look);
        if self.fresh {
            self.make_ready(canvas);
        }
        let now = self.seconds();
        let room = self.room();
        let App { play, menus, brush, notes, uploaded_to, desk, over, beside, panels, buttons, .. } = self;
        if *uploaded_to != Some(canvas.context()) {
            *uploaded_to = None;
        }
        let mut game = |canvas: &mut dyn Canvas| {
            canvas.clear();
            let Some(play) = play.as_mut().filter(|play| play.has_picture()) else { return };
            let new = play.picture_changed() || uploaded_to.is_none();
            let (picture, area) = play.picture(room.unwrap_or(canvas.size()));
            if new {
                canvas.picture(&picture);
                *uploaded_to = Some(canvas.context());
            }
            canvas.show(area);
        };
        match menus.as_mut().map(|menus| (menus.seen(), menus)) {
            Some((seen, menus)) if seen != Seen::Nothing => {
                if menus.stale() {
                    menus.show(desk);
                }
                if seen == Seen::List { brush.page(menus.drawn(), canvas) } else { brush.over_still(menus.drawn(), canvas, game) }
            }
            _ => {
                brush.forget();
                game(canvas);
                let open = over.as_ref().is_some_and(|over| over.open);
                let mut notes = notes.as_mut().filter(|_| play.is_some());
                if !open {
                    // The log lies under the on-screen controls.
                    notes.take().into_iter().for_each(|notes| notes.draw(canvas));
                }
                if let Some(over) = over {
                    over.draw(canvas);
                    if let Some(panels) = panels.as_mut().filter(|_| over.shows()) {
                        panels.draw(play.as_mut(), desk, now, canvas);
                    }
                }
                if !open {
                    beside.iter_mut().for_each(|beside| beside.draw(play.as_mut(), canvas));
                    buttons.iter_mut().for_each(|buttons| buttons.draw(canvas));
                }
                if let Some(notes) = notes {
                    notes.draw(canvas);
                }
            }
        }
    }
}

impl Program for App {
    fn next(&mut self) -> Next {
        if !self.awake {
            return Next::Event;
        }
        if let Some(play) = self.play.as_ref().filter(|_| self.running()) {
            return Next::Frames(play.rate());
        }
        let mut wait: Option<Duration> = None;
        let mut sooner = |other: Duration| wait = Some(wait.map_or(other, |wait| wait.min(other)));
        if self.fresh && self.sizes[Screen::Main as usize].is_some() {
            sooner(Duration::ZERO);
        }
        if self.menus_open() {
            if self.busy {
                sooner(GLIDE);
            }
            if self.finger.is_some() || self.held.iter().any(|(_, bits)| *bits != 0) {
                sooner(HOLD);
            }
        }
        if self.gliding {
            sooner(GLIDE);
        }
        if self.over_open() && self.held.iter().any(|(_, bits)| *bits != 0) {
            sooner(HOLD);
        }
        if self.play.as_ref().is_some_and(Play::writing) {
            sooner(LOOK);
        }
        if let Some(until) = self.buttons.as_ref().filter(|_| self.paused).and_then(Buttons::until) {
            sooner(Duration::from_secs_f64((until - self.seconds()).max(0.001)));
        }
        if let Some(until) = self.tick_notes() {
            sooner(Duration::from_millis(until.saturating_sub(self.now()).max(1)));
        }
        wait.map_or(Next::Event, Next::After)
    }

    fn event(&mut self, event: Event) {
        match event {
            Event::Button { pad, button, down } => self.button(pad, button, down),
            // The host reports any device that is gone, a keyboard or a mouse too.
            Event::Controller { pad, name: None } if !self.controllers.knows(pad) => {}
            Event::Controller { pad, name } => {
                let line = name.as_ref().map_or("a controller is gone".into(), |name| format!("controller: {name}"));
                self.record.event(&line);
                self.controllers.name(pad, name);
                self.hold(self.controllers.is_there());
            }
            Event::Key { name, text, down, alone, again } => self.key(name, text, [down, alone, again]),
            Event::Typed { text, done } => {
                self.typing &= !done;
                if self.typing_pages {
                    self.typing_pages = !done;
                    self.play.iter_mut().for_each(|play| play.pages().set_text(&text));
                    self.refresh_pages();
                } else if let Some(menus) = &mut self.menus {
                    menus.typed(&text, done);
                }
                self.busy = true;
            }
            Event::Touch { screen: Screen::Main, finger, touch, x, y } => self.touched(finger, touch, x, y),
            Event::Touch { finger, touch, x, y, .. } => {
                let seconds = self.seconds();
                if let (Some(panels), Some(play)) = (&mut self.panels, &mut self.play) {
                    panels.touch(finger, touch, [x, y], seconds, play, &mut self.desk);
                }
                self.act();
            }
            Event::Back if self.over_open() => {
                let now = self.seconds();
                if let (Some(panels), Some(play)) = (&mut self.panels, &mut self.play) {
                    if panels.press(Nav::Back, now, play, &mut self.desk) {
                        self.close_over();
                    }
                }
            }
            Event::Back if self.menus_open() => {
                if let Some(menus) = &mut self.menus {
                    menus.back(&mut self.desk);
                }
                self.busy = true;
                self.act();
            }
            // Interrupted: the headphones were unplugged, or another app took over the sound.
            Event::Back | Event::Interrupted => self.open_menu(),
            Event::Screen { screen, size } => self.screen(screen, size),
            Event::Named(name) => {
                self.launched = false;
                let ticket = self.new_ticket();
                self.roms.open_file(ticket, Wanted::Name(name));
            }
            Event::Opened { name, file: Some(file) } => {
                self.launched = true;
                let ticket = self.new_ticket();
                self.roms.open_file(ticket, Wanted::File { name, file });
            }
            Event::Opened { name, file: None } => self.say(format!("{name} could not be opened.")),
            Event::Picked { tag, place } => self.picked(tag, place),
            Event::Woken => self.take_news(),
            Event::Time => self.tick(),
        }
        self.settle();
    }

    fn frame(&mut self, step: &Step, sound: &mut Vec<[i16; 2]>) {
        // The host may run several frames at once, and one of them may have opened the menu.
        if !self.running() {
            return;
        }
        let now = self.now();
        let begun = Instant::now();
        let Some(play) = &mut self.play else { return };
        self.fingers.time(now, &mut |touch| play.touch(touch));
        // While the pages are open over the game, the controller is for them.
        let pads = if self.over.as_ref().is_some_and(|over| over.open) { &[] } else { step.pads };
        let screen = Held { console: self.buttons.as_ref().map_or(0, Buttons::held), ..Held::default() };
        let more = self.keys.read(mdmenus::Program::maps(&self.desk).0).and(screen);
        let asked = play.frame(pads, more, step.seen, now, sound);
        self.report.rate.frame(begun, play.picture_changed());
        match asked {
            Some(System::Menu) => self.open_menu(),
            Some(System::SlotBack) => play.change_slot(-1, &mut self.desk.settings),
            Some(System::SlotOn) => play.change_slot(1, &mut self.desk.settings),
            Some(System::Mark) => self.mark(),
            _ => {}
        }
        self.report.frames += 1;
        if let Some(second) = self.report.rate.second() {
            self.count_second(&second);
        }
        self.tell_info();
        if self.report.frames % COUNT_EVERY == 0 {
            self.count_time(true);
            self.keep_settings();
        }
        self.sync();
        self.advance_pages(true);
        self.update_over();
        self.follow_picture();
        if self.over_open() {
            self.work_over();
        }
        self.tick_notes();
    }

    fn changed(&mut self, screen: Screen) -> bool {
        if self.changed[screen as usize] {
            return true;
        }
        if screen == Screen::Second {
            return self.over.is_none() && self.panels.as_ref().is_some_and(Panels::stale);
        }
        let over = self.buttons.as_ref().is_some_and(Buttons::stale) || self.beside.as_ref().is_some_and(Beside::stale);
        let over = over || self.over.as_ref().is_some_and(|over| over.stale() || over.shows() && self.panels.as_ref().is_some_and(Panels::stale));
        match self.menus.as_ref().map(|menus| (menus.seen(), menus.stale())) {
            Some((Seen::Nothing, _)) | None => {
                self.play.as_ref().is_some_and(|play| play.has_picture() && play.picture_changed())
                    || self.play.is_some() && (over || self.notes.as_ref().is_some_and(Notes::stale))
            }
            Some((_, stale)) => stale,
        }
    }

    fn draw(&mut self, screen: Screen, canvas: &mut dyn Canvas) {
        self.changed[screen as usize] = false;
        if screen == Screen::Main {
            return self.draw_main(canvas);
        }
        let now = self.seconds();
        if let Some(panels) = &mut self.panels {
            panels.draw(self.play.as_mut(), &self.desk, now, canvas);
        }
    }

    fn sleep(&mut self) {
        self.awake = false;
        self.held.clear();
        self.release_all();
        self.finger = None;
        if let Some(menus) = &mut self.menus {
            menus.cancel();
        }
        if !self.leave() {
            log("not everything was written before the app went to the back");
        }
        // Other devices get the saves from there.
        self.sync_folder();
    }

    fn wake(&mut self) {
        self.awake = true;
        self.sync_folder();
        if self.play.is_none() {
            // Files may have come while the app was away.
            self.roms.scan();
        }
        self.settle();
    }
}

impl Drop for App {
    fn drop(&mut self) {
        self.leave();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::games::FACTS;
    use crate::play::tests::{cartridge, cartridge_that_saves};
    use mdprogram::rom;
    use std::path::{Path, PathBuf};

    struct Host;

    impl Shell for Host {
        fn ask(&self, _: Ask) {}
        fn wake(&self) {}
        fn give_way(&self) {}
    }

    /// The program with both screens, and its folder.
    fn app(name: &str) -> (App, PathBuf) {
        let data = std::env::temp_dir().join(format!("mdcompanion-{name}-{}", std::process::id()));
        let (model, system) = ("Test".into(), "Test".into());
        let about = About { data: data.clone(), files: None, model, system, version: "0".into(), two_screens: true, roms: Vec::new(), handheld: false, pickers: true };
        let mut app = App::new(about, Arc::new(Host));
        for screen in [Screen::Main, Screen::Second] {
            app.event(Event::Screen { screen, size: Some(Size { width: 1280, height: 960, per_mm: 14.0 }) });
        }
        (app, data)
    }

    fn found(rom: Vec<u8>) -> Found {
        Found { copy: rom::classify(&FACTS, &rom).unwrap(), rom: Arc::new(rom) }
    }

    /// A cartridge whose save is no save.
    fn damaged(data: &Path) -> Found {
        let found = found(cartridge_that_saves());
        let folder = data.join("saves/save").join(&found.copy.id);
        std::fs::create_dir_all(&folder).unwrap();
        std::fs::write(folder.join("battery.bin"), [1; 100]).unwrap();
        found
    }

    fn seen(app: &App) -> Seen {
        app.menus.as_ref().unwrap().seen()
    }

    #[test]
    fn a_start_that_fails_leaves_nothing_of_the_game_before() {
        let (mut app, data) = app("fails");
        app.start(found(cartridge()), Begin::Usual);
        assert!(app.play.is_some() && !app.desk.facts.game.title.is_empty());
        app.start(damaged(&data), Begin::Usual);
        assert!(app.refused.is_some() && app.play.is_none() && app.current.is_none());
        assert!(app.desk.facts.game.title.is_empty() && seen(&app) == Seen::List);
    }

    #[test]
    fn another_region_asks_again_about_a_damaged_save() {
        let (mut app, data) = app("asks");
        app.start(damaged(&data), Begin::WithoutSaving);
        assert!(app.play.is_some());
        app.open_menu();
        app.carry_out(Chosen::Setting("console"));
        assert!(app.refused.is_some() && app.play.is_none() && seen(&app) == Seen::List);
    }

    #[test]
    fn a_new_game_puts_a_damaged_save_aside_and_saves_again() {
        let (mut app, data) = app("anew");
        let found = damaged(&data);
        let (folder, key) = (data.join("saves/save").join(&found.copy.id), format!("save/{}/battery.bin", found.copy.id));
        // No copy is of use: one is cut short, the other damaged.
        std::fs::write(folder.join("battery.bin.kept1"), b"torn").unwrap();
        app.start(found, Begin::Usual);
        assert!(app.refused.is_some() && app.play.is_none());
        app.answered(ASK_NEW_GAME, true);
        assert!(app.play.is_some() && app.refused.is_none());
        assert_eq!(std::fs::read(folder.join("battery.bin.kept1.damaged")).unwrap(), b"torn");
        assert_eq!(std::fs::read(folder.join("battery.bin.damaged")).unwrap(), [1; 100]);
        app.keeper.store().set(&key, &[7; 0x2000]).unwrap();
        assert_eq!(app.keeper.store().get(&key).unwrap().unwrap().bytes, [7; 0x2000]);
    }

    #[test]
    fn a_game_that_starts_ends_the_question_of_an_export() {
        let (mut app, _) = app("export");
        app.carry("Exporting", false);
        app.saves.export = Some("backup.json".into());
        app.start(found(cartridge()), Begin::Usual);
        assert!(app.play.is_some() && app.saves.export.is_none() && !app.desk.facts.carry.working);
    }
}
