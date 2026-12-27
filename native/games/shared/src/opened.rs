// SPDX-License-Identifier: GPL-3.0-only
//! What the player has expanded on the pages, such as how to reach a goal. It is stored as names with spaces between.

use crate::serde_json::{self, Value};
use mdpages::Kept;

/// Its name in `Kept`.
const OPENED: &str = "opened";

pub trait Opened: Default {
    fn all(&mut self) -> Vec<(&'static str, &mut bool)>;

    fn from_kept(kept: &Kept) -> Self {
        let words = kept.get(OPENED).unwrap_or("");
        let mut opened = Self::default();
        opened.all().into_iter().for_each(|(name, on)| *on = words.split(' ').any(|word| word == name));
        opened
    }

    fn keep(&mut self, kept: &mut Kept) {
        kept.set(OPENED, &self.names());
    }

    fn names(&mut self) -> String {
        self.all().into_iter().filter(|(_, on)| **on).map(|(name, _)| name).collect::<Vec<_>>().join(" ")
    }

    /// Adds what earlier versions kept in a record of its own.
    fn earlier(record: &mut dyn FnMut(&str) -> Option<Vec<u8>>, kept: &mut Kept) {
        let Some(was) = record("guide.json").and_then(|bytes| serde_json::from_slice::<Value>(&bytes).ok()) else { return };
        let mut opened = Self::default();
        opened.all().into_iter().for_each(|(name, on)| *on = was[name].as_bool().unwrap_or(false));
        kept.fill(OPENED, &opened.names());
    }
}
