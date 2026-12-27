// SPDX-License-Identifier: GPL-3.0-only
//! The saves folder, and all saves exported to a file, imported from it, or put back: what `App` starts, asks and tells
//! the player. The work is done by `roms` on background threads.

use super::{App, ASK_INCOMPLETE, ASK_NEWER, ASK_NO_IMPORT, ROM_FOLDER, SAVES_FOLDER};
use crate::carrying::{self, Taken, Waiting};
use mdhost::Ask;
use mdmenus::Answer;
use mdprogram::carry;
use mdprogram::settings::TIME_PLAYED;
use mdprogram::shared_folder::Synced;
use std::collections::BTreeMap;

#[derive(Default)]
pub(super) struct Saves {
    /// What went wrong at the last sync with the saves folder.
    apart: Option<String>,
    /// An import is running or being undone: no game starts, and none is removed.
    pub importing: bool,
    /// An import has just ended: the result of the next sync is added to its message instead of replacing it.
    carried: bool,
    /// An export has ended: its message stays until something else is done with the saves.
    exported: bool,
    /// The import, and the destination of the export, that wait for the player's answer.
    import: Option<Waiting>,
    pub export: Option<String>,
}

impl App {
    /// Syncs the saves folder, and the time played with it.
    pub(super) fn sync_folder(&self) {
        self.roms.sync(Some(self.desk.settings.raw(TIME_PLAYED).unwrap_or("{}").into()));
    }

    /// Sets the folder that saves are also kept in, or none.
    pub(super) fn share(&mut self, folder: Option<&str>) {
        let old = self.desk.settings.raw(SAVES_FOLDER).map(String::from);
        // The access is kept if the ROM folder is the same one.
        if let Some(old) = old.filter(|old| folder != Some(old) && self.desk.settings.raw(ROM_FOLDER) != Some(old)) {
            self.shell.ask(Ask::Forget { folder: old });
        }
        self.desk.settings.set_raw(SAVES_FOLDER, folder);
        self.keep_settings();
        self.saves.apart = None;
        (self.saves.carried, self.saves.exported) = (false, false);
        self.roms.share(folder.map(String::from), true);
        self.name_folder();
        self.desk.facts.carry.said = if folder.is_some() { "Looking at the folder" } else { "Your saves are kept on this device only." }.into();
        self.sync_folder();
    }

    pub(super) fn synced(&mut self, done: Result<Synced, String>) {
        let said = match &done {
            Err(why) => why.clone(),
            Ok(done) if done.failed > 0 => {
                format!("{} in your saves folder could not be read or written. The others are the same on both sides.", carrying::saves(done.failed))
            }
            Ok(Synced { taken: 0, sent: 0, .. }) => "The folder and this device have the same saves.".into(),
            Ok(done) => format!("The folder and this device have the same saves. Taken from the folder: {}. Put there: {}.", done.taken, done.sent),
        };
        let carry = &mut self.desk.facts.carry;
        match std::mem::take(&mut self.saves.carried) {
            // An export or import is running, or the player has not seen yet what became of the export.
            _ if carry.working || self.saves.exported => {}
            true => carry.said = format!("{} {said}", carry.said),
            false => carry.said.clone_from(&said),
        }
        let wrong = done.as_ref().map_or(true, |done| done.failed > 0);
        if wrong && self.saves.apart.as_ref() != Some(&said) {
            self.say(said.clone());
        }
        self.saves.apart = wrong.then_some(said);
        let Ok(done) = done else { return };
        if done.waiting && self.play.is_some() {
            self.say("Your saves folder has a newer save of this game, from another device. It comes when you leave the game and start it again.");
        }
        if let Some(played) = done.played {
            self.desk.settings.take_in(&BTreeMap::from([(TIME_PLAYED.into(), played)]));
            self.keep_settings();
        }
    }

    /// Marks an export or import as running.
    pub(super) fn carry(&mut self, said: &str, importing: bool) {
        let carry = &mut self.desk.facts.carry;
        (carry.working, carry.said) = (true, said.into());
        self.saves.importing = importing;
    }

    pub(super) fn export(&mut self, place: String) {
        self.carry("Exporting", false);
        self.roms.export(place, &self.desk.settings, false);
    }

    pub(super) fn import(&mut self, place: String) {
        if self.play.is_some() {
            self.desk.facts.carry.said = "Nothing was imported: leave the game first.".into();
            return;
        }
        self.carry("Importing", true);
        self.roms.import(place);
    }

    pub(super) fn undo_import(&mut self) {
        self.carry("Putting the saves back", true);
        self.roms.undo_import();
        self.refresh_menus();
    }

    /// An export or import is done.
    pub(super) fn carried(&mut self, said: String, taken: Option<Taken>) {
        let carry = &mut self.desk.facts.carry;
        carry.said = said;
        carry.working = false;
        carry.undo = carry::can_undo(&self.keeper.store());
        self.saves.carried = std::mem::take(&mut self.saves.importing);
        self.saves.exported = !self.saves.carried;
        if let Some(Taken { settings, .. }) = taken {
            self.desk.settings.take_in(&settings);
            self.read_buttons();
            self.tell_device();
            self.keep_settings();
            self.list_games();
        }
        if self.saves.carried {
            self.sync_folder();
        }
    }

    pub(super) fn ask_newer(&mut self, waiting: Waiting, games: &str) {
        self.saves.import = Some(waiting);
        let body = format!("Saves here are newer than those in the file, or may be: {games}. The rest of the file is taken in with both of the first two answers.");
        let answer = |number, yes, words: &str| Answer { number, yes, words: words.into(), detail: String::new() };
        let answers = vec![answer(ASK_NEWER, true, "Replace them"), answer(ASK_NEWER, false, "Keep the newer ones"), answer(ASK_NO_IMPORT, false, "Import nothing")];
        if let Some(menus) = &mut self.menus {
            menus.ask_for_one("Replace newer saves?", &body, answers, &self.desk);
        }
        self.opened();
    }

    pub(super) fn import_dropped(&mut self) {
        if self.saves.import.take().is_some() {
            self.roms.drop_import();
        }
        self.saves.importing = false;
        let carry = &mut self.desk.facts.carry;
        (carry.working, carry.said) = (false, "Nothing was imported.".into());
        self.refresh_menus();
    }

    pub(super) fn ask_incomplete(&mut self, place: String, missing: &str) {
        self.saves.export = Some(place);
        let body = format!("{missing} There is a file in that place already, and it may be a whole backup.");
        self.ask("Backup incomplete. Replace the file?", &body, "Replace it", "Keep the file there", ASK_INCOMPLETE);
    }

    pub(super) fn import_answered(&mut self, yes: bool) {
        if let Some(waiting) = self.saves.import.take() {
            self.roms.take_in(waiting, yes);
        }
    }

    pub(super) fn export_answered(&mut self, yes: bool) {
        let Some(place) = self.saves.export.take() else { return };
        if yes {
            return self.roms.export(place, &self.desk.settings, true);
        }
        let carry = &mut self.desk.facts.carry;
        (carry.working, carry.said) = (false, "Nothing was exported. The file in that place is as it was.".into());
        self.refresh_menus();
    }
}
