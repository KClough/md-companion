// SPDX-License-Identifier: GPL-3.0-only
//! The Advanced pages: help, About, folders, the console and diagnostics.

use super::View;
use crate::licences::WORKS;
use crate::rows::{Block, Do, Page, PageId, Row};
use crate::words::strong;

/// The text of the About page.
pub fn about(version: &str) -> Vec<Block> {
    [
        strong("MD Companion"),
        format!("Version {version}"),
        "Licence: GNU General Public License, version 3 (GPLv3)".into(),
        "Its full text, and the licences and notices of what others made that is in the app, are under Licences.".into(),
        "No games are included. Play with your own Mega Drive / Genesis ROM files.".into(),
    ]
    .map(Block::Words)
    .to_vec()
}

impl View<'_> {
    pub(super) fn advanced(&self) -> Page {
        let mut rows = vec![Row::open(PageId::Help, "Help", "How the app works."), Row::open(PageId::About, "About", "App name, version and licence.")];
        if self.facts.device.places.is_some() {
            rows.push(Row::open(PageId::Folders, "Folders", "Where ROMs, saves and settings are kept."));
        }
        rows.extend([
            self.setting("console").under("Console"),
            self.setting("cpuSpeed"),
            self.setting("log").under("Diagnostics"),
            self.setting("input"),
            self.setting("fps"),
        ]);
        rows.extend(self.setting_if("gpu"));
        rows.push(Row::open(PageId::TestReport, "Test report", "Mark glitches as you play, then save a report to share."));
        rows.extend(["secondScreenWay", "secondScreenEdgeCheck"].into_iter().filter_map(|key| self.setting_if(key)));
        Page::new("Advanced", rows)
    }

    pub(super) fn about(&self) -> Page {
        let licences = Row::open(PageId::Licences, "Licences", "The app's own, and those of what it is built with: every text, whole.");
        Page::new("About", vec![licences, Row::back()]).says(about(&self.facts.device.version))
    }

    pub(super) fn licences(&self) -> Page {
        let row = |(n, work): (usize, &crate::licences::Work)| Row::open(PageId::Licence(n), work.name, "Read it.").with(work.licence);
        Page::new("Licences", WORKS.iter().enumerate().map(row).chain([Row::back()]).collect())
    }

    pub(super) fn licence(&self, n: usize) -> Page {
        WORKS.get(n).map_or_else(Page::default, |work| Page::new(work.name, vec![Row::back()]).says(work.words()))
    }

    pub(super) fn folders(&self) -> Page {
        let empty = Default::default();
        let places = self.facts.device.places.as_ref().unwrap_or(&empty);
        let fixed = self.pad_words();
        let names = [
            ("ROMs", "Where your ROM files are."),
            ("Saves", "Saves, save states, autosaves and panel records."),
            ("Settings", "Settings, window position and layouts."),
        ];
        let mut rows: Vec<Row> = Vec::new();
        for (n, (name, what)) in names.into_iter().enumerate() {
            let move_it = ". Choose to move it: files are copied to an empty new folder, and the old one keeps its copy.";
            let hint = format!("{what} {}{}", places[n], if fixed { "" } else { move_it });
            rows.push(Row::action(Do::MovePlace(n), name, &hint).with(places[n].clone()).greyed(fixed));
        }
        let file = strong(&places[3]);
        let text = if fixed {
            format!("To change a folder, edit {file} on a PC or in desktop mode; it is read at every start.")
        } else {
            let hint = "Edit mdcompanion.cfg (folders and default settings). Changes apply at the next start.";
            rows.push(Row::action(Do::OpenPlaces, "Open the settings file", hint));
            format!("Kept beside the program in {file}.")
        };
        Page::new("Folders", rows).says(vec![Block::Words(text)])
    }

    pub(super) fn test_report(&self) -> Page {
        let marks = self.facts.play.marks;
        let mark = if self.pad_words() { "Press when you see a glitch." } else { "Press when you see a glitch. While playing, F6 marks too." };
        let save = if self.facts.device.picks { "Save it as a text file in a folder you choose." } else { "Save it as a text file in the app's own folder." };
        let rows = vec![
            Row::action(Do::Mark, "Mark this moment", mark).with(if marks > 0 { format!("{marks} so far") } else { String::new() }),
            Row::action(Do::SaveReport, "Save report", save),
            self.setting("markbutton"),
            Row::back(),
        ];
        let text = "A short text file of this session: device, settings, speed, your marks with the fifteen seconds before each, and recent events. No game data or saves. Folder names are taken out, but a game file's name can be in it: read it before you share it.";
        Page::new("Test report", rows).says(vec![Block::Words(text.into())])
    }
}
