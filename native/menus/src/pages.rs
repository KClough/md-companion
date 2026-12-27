// SPDX-License-Identifier: GPL-3.0-only
//! The contents of each page of the menu, built from the facts whenever it is drawn. A game's own rows are last on their
//! page, under the game's name.

mod advanced;
mod controls;
mod display;

pub use advanced::about;
pub use controls::fixed_note;
pub use display::fills_of;

use crate::facts::{Facts, Program, State};
use crate::menu::{Asking, Waiting};
use crate::rows::{under_game, Block, Do, Kind, Page, PageId, Row, RowId};
use crate::words::{key_for, pad_for, saved_when};
use mdprogram::keys;
use mdprogram::saves::{Place, Undo, OTHER_COPY_PAUSED, OTHER_COPY_TAG};
use mdprogram::settings::{setting, When};
use mdprogram::tweaks::{self, Choosing as _};

/// What the pages are made from.
pub struct View<'a> {
    pub program: &'a dyn Program,
    pub facts: &'a Facts,
    pub asking: Option<&'a Asking>,
    pub waiting: Option<&'a Waiting>,
    /// Size in pixels of the screen the game is on.
    pub screen: (i32, i32),
}

const OFF_ON: [(&str, &str); 2] = [("off", "Off"), ("on", "On")];

impl View<'_> {
    pub fn page(&self, id: PageId) -> Page {
        let mut page = match id {
            PageId::Game => self.game(),
            PageId::Display => self.display(),
            PageId::Controls => self.controls(),
            PageId::Advanced => self.advanced(),
            PageId::States => self.states(),
            PageId::Slot => self.slot_page(),
            PageId::Autosave => self.autosaves(),
            PageId::Speed => self.speed(),
            PageId::Tweaks => self.tweaks(),
            PageId::SecondScreen => self.second_screen(),
            PageId::SingleScreen => Page::new("Single screen", self.single_screen()),
            PageId::Layout => self.layout(),
            PageId::GameButtons => self.game_buttons(),
            PageId::Shortcuts => self.shortcuts(),
            PageId::AllControls => self.all_controls(),
            PageId::Help => self.help(),
            PageId::Welcome => return self.welcome(),
            PageId::About => self.about(),
            PageId::Licences => self.licences(),
            PageId::Licence(n) => self.licence(n),
            PageId::Folders => self.folders(),
            PageId::TestReport => self.test_report(),
            PageId::Confirm => return self.question(),
        };
        page.leave = self.leave();
        page
    }

    /// The buttons at the foot of every page.
    fn leave(&self) -> Vec<Row> {
        let change = Row::action(Do::ChangeGame, "Change game", "Back to the game list.");
        let quit = Row::action(Do::Quit, "Quit app", "Close the app.");
        if self.facts.play.launched { vec![quit] } else { vec![change, quit] }
    }

    fn has(&self, when: When) -> bool {
        let device = &self.facts.device;
        match when {
            When::Always => true,
            When::Wide => self.facts.game.traits.wide,
            When::Touch => device.touch,
            When::Android => device.android,
            When::Panels => !self.facts.game.panels.is_empty(),
            _ => self.facts.game.has.contains(&when),
        }
    }

    pub fn value(&self, key: &str) -> String {
        self.program.settings().get(key, &self.facts.game.traits, self.facts.device.starting)
    }

    /// The row of a setting, with its label and choices from the settings table.
    fn setting(&self, key: &'static str) -> Row {
        let s = setting(key);
        Row::choice(RowId::Setting(s.key), s.label, s.choices, &self.value(key), &self.hint(key, s.hint))
    }

    fn setting_if(&self, key: &'static str) -> Option<Row> {
        (self.has(setting(key).when) && !self.without(key)).then(|| self.setting(key))
    }

    /// The setting or feature does nothing on this device.
    fn without(&self, what: &str) -> bool {
        self.facts.device.without.contains(&what)
    }

    /// Texts for a device with a built-in controller name buttons only, never a key.
    fn pad_words(&self) -> bool {
        self.facts.device.own_pad
    }

    fn key(&self, action: &str) -> String {
        key_for(action, self.program.maps().0)
    }

    fn button(&self, action: &str) -> String {
        pad_for(action, self.program.maps().1)
    }

    /// The buttons or keys that open the panels over the game.
    fn panel_keys(&self) -> &'static str {
        if self.pad_words() { "L2 + R2" } else { "L2 + R2 or F9" }
    }

    /// The help text of a setting. Most are the same on every device; these depend on the input device or on the current
    /// value.
    fn hint(&self, key: &str, usual: &str) -> String {
        let pad = self.pad_words();
        let (keys, buttons) = (|a| self.key(a), |a| self.button(a));
        match key {
            "slot" => format!(
                "The slot Save state and Load state use. While playing: {}.",
                if pad { "Select with D-pad left or D-pad right" } else { "F7 and Shift+F7" }
            ),
            "rewind" => {
                let how = match (pad, buttons("rewind")) {
                    (true, b) if b.is_empty() => return "How far back you can rewind. Set a Rewind button in Controls > Shortcuts to use it.".into(),
                    (true, b) => format!("Hold {b} to rewind"),
                    (false, b) if b.is_empty() => format!("Hold {} to rewind", keys("rewind")),
                    (false, b) => format!("Hold {} (on a controller, {b}) to rewind", keys("rewind")),
                };
                format!("How far back you can rewind. {how}; let go to play on.")
            }
            "fastButton" => {
                let held = match (pad, buttons("fast")) {
                    (true, b) if b.is_empty() => "the Fast forward button (none set: see Controls > Shortcuts)".into(),
                    (true, b) => b,
                    (false, b) if b.is_empty() => keys("fast"),
                    (false, b) => format!("{} or {b}", keys("fast")),
                };
                let long = if pad { String::new() } else { format!(" or Shift+{}", keys("fast")) };
                let normal = if self.facts.game.traits.speed_steps { " Steps is this game's default." } else { "" };
                format!("Hold: fast while {held} is held. Steps: each press goes up a step (2x, 4x, 8x, 16x, then normal); a long press{long} goes back to normal.{normal}")
            }
            "fastSpeed" if !pad => format!("The speed in Hold mode, held or kept on with Shift+{}. No sound while it runs.", keys("fast")),
            "zoom" if self.value("view") == "fill" => format!(
                "How big each game pixel is. Lower shows more of the map. Auto is {}x on this screen.",
                self.facts.play.auto_zoom.max(1)
            ),
            "zoom" => "How big each game pixel is. Auto fits the screen, as Scaling says.".into(),
            "filter" => match self.value("filter").as_str() {
                "sharp-bilinear" => "Sharp bilinear: crisp pixels with softened edges, so a stretched image does not shimmer.",
                "bilinear" => "Bilinear: the whole image smoothed. Soft, like an enlarged video.",
                "scale2x" => "Scale2x: each pixel split in four and the corners of staircases filled in. Crisp, a little rounder.",
                "xbr" => "xBR: slopes and curves drawn smooth, straight edges kept crisp. Can round off small lettering.",
                _ => "Sharp: crisp, hard-edged pixels, as the console drew them. Can look uneven when Scaling is Fit.",
            }
            .into(),
            "effect" => match self.value("effect").as_str() {
                "scanlines" => "Scanlines: dark lines between the rows of pixels, as on a television of the time.",
                "crt" => "CRT: scanlines, a picture tube's fine coloured stripes and a faint glow.",
                "fast-crt" => "Fast CRT: scanlines and a fine mask that fade in bright colours. Light work for the graphics chip.",
                _ => "None: the image as it is.",
            }
            .into(),
            "overTabs" => {
                let squares = if self.facts.game.traits.squares { "Squares: a button per panel where there is room. " } else { "" };
                format!("{squares}One button: a single Panels button. Hidden: none; {} still opens them.", self.panel_keys())
            }
            "typebar" if self.facts.game.types_text => "On: where the game asks for a name or an amount, tap the box at the top to type it with the device's keyboard. Done enters it; Cancel sends nothing. Touch screens and the app only.".into(),
            "markbutton" => format!(
                "Mark while playing: {}Select with Y on a controller.",
                if self.facts.device.touch { "a Mark button on the touch screen, or " } else { "" }
            ),
            _ => usual.replace("{panels}", self.panel_keys()),
        }
    }

    fn slot(&self) -> u8 {
        self.value("slot").parse().unwrap_or(0)
    }

    fn when(&self, state: &State) -> String {
        saved_when(self.program, state.time)
    }

    fn game(&self) -> Page {
        let Facts { game, states, play, .. } = self.facts;
        let mut rows = vec![Row::action(Do::Resume, "Resume", "Back to the game.")];
        // On the title screen, offer to continue from the latest autosave.
        if let Some((n, last)) = states.autos.iter().find(|(_, s)| !s.other).filter(|_| play.at_title) {
            let row = Row::action(Do::Continue, "Continue from autosave", "Load the latest autosave.");
            rows.push(row.with(self.when(last)).shows(Place::Auto(*n)));
        }
        let slot = self.slot();
        let held = states.slots[usize::from(slot.min(11))].is_some();
        let over = if held { ", over what it holds (Undo save state brings that back)" } else { "" };
        let while_playing = |action: &str, with_select: &str| match (self.pad_words(), self.button(action)) {
            (false, _) => self.key(action),
            (true, b) if b.is_empty() => format!("Select with {with_select}"),
            (true, b) => b,
        };
        let save = format!("Save to slot {slot}{over}. While playing: {}.", while_playing("save", "R1"));
        let load = format!("Load slot {slot}. Undo load state takes you back. While playing: {}.", while_playing("load", "L1"));
        let words = |n: usize| states.slots[n].as_ref().map_or("Empty".into(), |s| self.when(s));
        let slots: Vec<(String, String)> = (0..12).map(|n| (n.to_string(), format!("{n} · {}", words(n)))).collect();
        rows.extend([
            Row::action(Do::SaveState, "Save state", &save).with(format!("Slot {slot}")).under("Save states"),
            Row::action(Do::LoadState, "Load state", &load).with(format!("Slot {slot}")),
            Row::choice(RowId::Setting("slot"), "State slot", &slots, &slot.to_string(), &self.hint("slot", "")).shows(Place::Slot(slot)),
            Row::open(PageId::States, "All states", "Every saved slot with its picture, then Exit state and Autosave."),
        ]);
        rows.extend(states.undo.map(|undo| match undo {
            Undo::Load => Row::action(Do::UndoLoad, "Undo load state", "Back to where you were before the last load."),
            Undo::Save => Row::action(Do::UndoSave, "Undo save state", "Put back what the last save overwrote."),
        }));
        let speed = self.value("gameSpeed");
        let speed = setting("gameSpeed").choices.iter().find(|(v, _)| *v == speed).map_or("", |(_, words)| words);
        let no_tweaks = game.tweaks.is_empty();
        rows.extend([
            Row::open(PageId::Speed, "Speed and rewind", "Rewind, game speed, fast forward and skipping the opening.").with(speed).under("Play"),
            self.setting("volume"),
            Row::action(Do::ResetGame, "Reset game", "Restart the game. Saves and save states are kept."),
            Row::open(PageId::Tweaks, "Tweaks", "Changes to the original game, off by default.")
                .with(if no_tweaks { "None yet" } else { "" })
                .greyed(no_tweaks),
        ]);
        if let Some((label, hint)) = &game.slow_down {
            let row = Row::choice(RowId::Setting("slowdown"), label, &OFF_ON, &self.value("slowdown"), hint);
            rows.extend(under_game(vec![row], &game.title));
        }
        Page::new(&game.title, rows)
    }

    fn states(&self) -> Page {
        let states = &self.facts.states;
        let current = self.slot();
        let tag = |marks: &[(bool, &str)]| marks.iter().filter(|(on, _)| *on).map(|(_, words)| *words).collect::<Vec<_>>().join(" · ");
        let mut rows = Vec::new();
        for n in states.gallery(current) {
            let state = states.slots[usize::from(n)].as_ref();
            let hint = if state.is_some() { "Save over it or load it." } else { "Empty: save to it." };
            let mut row = Row::new(RowId::State(Place::Slot(n)), &format!("Slot {n}"), Kind::Do, hint).shows(Place::Slot(n));
            row.detail = state.map_or("Empty".into(), |s| self.when(s));
            row.tag = tag(&[(n == current, "Current"), (states.newest == Some(n), "Newest"), (state.is_some_and(|s| s.other), OTHER_COPY_TAG)]);
            rows.push(row);
        }
        let hint = "Made when you leave the game, if Auto save state on exit is on.";
        let mut exit = Row::new(RowId::State(Place::Exit), "Exit state", Kind::Do, hint).shows(Place::Exit).greyed(states.exit.is_none());
        exit.detail = states.exit.as_ref().map_or("Empty".into(), |s| self.when(s));
        exit.tag = tag(&[(states.exit.as_ref().is_some_and(|s| s.other), OTHER_COPY_TAG)]);
        let autosave = "A save state made every few minutes (the last 3 are kept). Set how often, or load one.";
        rows.extend([
            exit,
            Row::open(PageId::Autosave, "Autosave", autosave).with(states.autos.first().map_or(String::new(), |(_, s)| self.when(s))),
            self.setting("exitsave").under("Leaving and coming back"),
            self.setting("exitload"),
        ]);
        if !self.facts.play.launched && self.facts.device.picks {
            let hint = "Every game's saves, states and settings in one file, for a backup or another device. Leaves this game: unsaved progress will be lost.";
            rows.push(Row::action(Do::CarrySaves, "Export or import saves", hint));
        }
        Page::new("All states", rows)
    }

    fn slot_page(&self) -> Page {
        let slot = self.slot();
        let state = self.facts.states.slots[usize::from(slot.min(11))].as_ref();
        let when = state.map(|s| self.when(s));
        let over = if state.is_some() { ", over what it holds (Undo save state brings that back)" } else { "" };
        let save = Row::action(Do::SaveState, "Save state", &format!("Save to slot {slot}{over}.")).shows(Place::Slot(slot));
        let load = Row::action(Do::LoadState, "Load state", &format!("Load slot {slot}. Undo load state takes you back."));
        let rows = vec![
            save.with(when.as_ref().map_or(String::new(), |w| format!("over {w}"))),
            load.greyed(state.is_none()).with(when.unwrap_or("Empty".into())),
            Row::back(),
        ];
        Page::new(&format!("Slot {slot}"), rows)
    }

    fn autosaves(&self) -> Page {
        let states = &self.facts.states;
        let paused = states.paused && self.value("autosave") != "0";
        let mut rows: Vec<Row> = (!paused).then(|| self.setting("autosave")).into_iter().collect();
        for (n, state) in &states.autos {
            let hint = "Load this autosave. Undo load state takes you back.";
            let mut row = Row::new(RowId::State(Place::Auto(*n)), "Load autosave", Kind::Do, hint).shows(Place::Auto(*n));
            row.detail = self.when(state);
            row.tag = if state.other { OTHER_COPY_TAG.into() } else { String::new() };
            rows.push(row);
        }
        let mut text = Vec::new();
        if paused {
            text.push(Block::Words(OTHER_COPY_PAUSED.into()));
        }
        if states.autos.is_empty() {
            text.push(Block::Words("No autosave yet.".into()));
        }
        Page::new("Autosave", rows).says(text)
    }

    fn speed(&self) -> Page {
        let mut rows = ["rewind", "gameSpeed", "fastButton", "fastSpeed"].map(|key| self.setting(key)).to_vec();
        rows.extend(self.setting_if("skipOpening"));
        Page::new("Speed and rewind", rows)
    }

    fn tweaks(&self) -> Page {
        let game = &self.facts.game;
        if game.tweaks.is_empty() {
            return Page::new("Tweaks", Vec::new()).says(vec![Block::Words(tweaks::NONE_YET.into())]);
        }
        let mut rows = Vec::new();
        let mut refused = Vec::new();
        for (n, tweak) in game.tweaks.iter().enumerate() {
            let unfit = game.refused.contains(&tweak.id);
            if unfit {
                refused.push(tweak.label);
            }
            let hint = if unfit { tweaks::REFUSED.into() } else { self.tweak_hint(tweak.hint) };
            let value = if unfit { "off" } else { tweak.value(self.program.settings(), &game.traits) };
            rows.push(Row::choice(RowId::Tweak(n), tweak.label, &tweak.choices(), value, &hint).greyed(unfit));
        }
        let mut text = vec![Block::Words(tweaks::ABOUT.into())];
        if !refused.is_empty() {
            // Greyed rows cannot have the focus, which would show their help, so the reason is given here.
            let why = tweaks::REFUSED.trim_end_matches('.');
            text.push(Block::Words(format!("{why}: {}.", refused.join(", "))));
        }
        Page::new("Tweaks", under_game(rows, &game.title)).says(text)
    }

    /// A Tweak's hint with each "{X}" replaced by the key or button for X.
    fn tweak_hint(&self, hint: &str) -> String {
        let mut out = String::new();
        let mut rest = hint;
        while let Some((before, after)) = rest.split_once('{') {
            let Some((name, after)) = after.split_once('}') else { break };
            out += before;
            let pad = self.button(name);
            let own = self.program.maps().0.codes(name).next().map(keys::key_name).filter(|_| !self.pad_words());
            out += &match (own, pad.is_empty()) {
                (Some(key), true) => key,
                (Some(key), false) => format!("{key} (on a controller, {pad})"),
                (None, false) if self.pad_words() => pad,
                (None, false) => format!("{pad} on a controller"),
                (None, true) => format!("{name} (none set: see Controls > Game buttons)"),
            };
            rest = after;
        }
        out + rest
    }

    /// The open question, with the answer that changes nothing first.
    fn question(&self) -> Page {
        let Some(asking) = self.asking else { return Page::default() };
        let rows = vec![Row::action(Do::Cancel, &asking.no, ""), Row::action(Do::Yes, &asking.yes, "")];
        let text = if asking.body.is_empty() { Vec::new() } else { vec![Block::Words(asking.body.clone())] };
        Page::new(&asking.title, rows).says(text)
    }
}
