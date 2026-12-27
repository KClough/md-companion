// SPDX-License-Identifier: GPL-3.0-only
//! The frame rate, the lines at the bottom of the game, and what `App` adds to the test report.

use super::App;
use crate::play::Play;
use crate::record::{Rate, Second};
use mdhost::Size;

/// Lines of the log over the game.
const LOG_SHOWN: usize = 7;

pub(super) struct Report {
    /// Frames played since the start.
    pub frames: u32,
    pub rate: Rate,
    /// The line of the last second, while Frame rate is on.
    pub rated: String,
    /// `Record::lines` when the log was last shown.
    pub logged: u64,
    /// Input display and Log are on.
    pub tells_input: bool,
    pub tells_log: bool,
    /// Model and system.
    pub device: String,
    /// The report, until its place is chosen.
    pub text: String,
}

impl Report {
    pub fn new(device: String) -> Report {
        Report {
            frames: 0,
            rate: Rate::new(),
            rated: String::new(),
            logged: u64::MAX,
            tells_input: false,
            tells_log: false,
            device,
            text: String::new(),
        }
    }
}

impl App {
    pub(super) fn mark(&mut self) {
        let words = |key: &str| format!("{key} {}", self.desk.get(key));
        let mut settings: Vec<String> = ["view", "zoom", "filter", "effect", "shape", "gameSpeed"].map(words).into();
        if self.paused {
            settings.push("paused".into());
        }
        let tweaks = self.play.as_ref().map(Play::tweaks_on).unwrap_or_default();
        settings.push(format!("tweaks: {}", if tweaks.is_empty() { "none".into() } else { tweaks.join(", ") }));
        let number = self.record.mark(self.report.frames, &settings.join(", "));
        self.desk.facts.play.marks = number;
        self.refresh_menus();
        if let Some(notes) = &mut self.notes {
            notes.say(format!("Marked {number}"));
        }
    }

    pub(super) fn count_second(&mut self, second: &Second) {
        let Some(play) = &self.play else { return };
        let size = play.shown_size();
        let zoom = match self.desk.get("zoom").as_str() {
            "0" => format!("Auto ({}x)", play.moment_of_play().auto_zoom),
            zoom => format!("{zoom}x"),
        };
        let kind = format!("{} | {} | {zoom} | {} x {}", play.title, self.desk.get("view"), size.0, size.1);
        self.record.second(self.report.frames, &kind, second);
        if self.desk.get("fps") == "on" {
            self.report.rated = second.words(size);
        }
    }

    /// The head of the report: a name and a value each.
    pub(super) fn about(&self) -> Vec<(&'static str, String)> {
        let size = |size: Option<Size>| size.map_or("none".into(), |s| format!("{} x {}, {:.1} pixels a millimetre", s.width, s.height, s.per_mm));
        let copy = self.current.as_ref().map(|found| &found.copy);
        let game = copy.map_or("none".into(), |copy| {
            let words = [&*copy.title, &copy.version, &copy.note];
            words.into_iter().filter(|words| !words.is_empty()).collect::<Vec<_>>().join(", ")
        });
        let own = self.play.as_ref().map(|play| format!(".{}", play.id));
        let settings = self.desk.settings.all().iter().filter(|(name, value)| {
            // The settings for this game and for all games, without those that hold a JSON table.
            let of_all = name.starts_with("sfp.") && name.matches('.').count() == 1;
            (of_all || own.as_ref().is_some_and(|own| name.contains(own))) && !value.starts_with('{')
        });
        let settings: Vec<String> = settings.map(|(name, value)| format!("{name} {value}")).collect();
        vec![
            ("App", format!("MD Companion {}", self.version)),
            ("Device", self.report.device.clone()),
            ("Screen", size(self.sizes[0])),
            ("Second screen", size(self.sizes[1])),
            ("Game", game),
            ("Settings", if settings.is_empty() { "all as they start".into() } else { settings.join("; ") }),
        ]
    }

    /// Updates the line at the bottom of the game and the log above it, if they are on.
    pub(super) fn tell_info(&mut self) {
        let (Some(notes), Some(play)) = (&mut self.notes, &self.play) else { return };
        let input = if self.report.tells_input { self.controllers.words(play.received()) } else { String::new() };
        let between = if input.is_empty() || self.report.rated.is_empty() { "" } else { " · " };
        notes.info(input + between + &self.report.rated);
        if self.report.logged != self.record.lines {
            self.report.logged = self.record.lines;
            notes.log(if self.report.tells_log { self.record.log_end(LOG_SHOWN) } else { Vec::new() });
        }
    }
}
