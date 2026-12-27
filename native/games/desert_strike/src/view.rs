// SPDX-License-Identifier: GPL-3.0-only
//! What the pages read, every few frames.

use crate::map::{Book, LevelView};
use crate::status::StatusView;
use crate::tactics::{self, Tactics};
use crate::wideview::Game;
use shared::View;
use std::marker::PhantomData;

pub struct StrikeViews {
    pub status: StatusView,
    pub map: LevelView,
    pub tactics: Tactics,
}
say::fields!(StrikeViews { status, map, tactics });

pub struct Reader<G> {
    game: PhantomData<G>,
    book: Book,
    tactics: Option<tactics::Reader>,
    frame: u64,
}

impl<G: Game> Default for Reader<G> {
    fn default() -> Self {
        Reader { game: PhantomData, book: Book::new(G::STRIKE), tactics: None, frame: 0 }
    }
}

impl<G: Game> View for Reader<G> {
    type Seen = StrikeViews;

    fn read(&mut self, rom: &[u8], ram: &[u8], frame: u64) -> StrikeViews {
        let status = StatusView::read(rom, ram, G::STRIKE);
        if frame < self.frame || !status.on {
            self.book.reset();
        }
        self.frame = frame;
        let map = if status.on { self.book.read(rom, ram, frame, status.lives) } else { LevelView::default() };
        let reader = self.tactics.get_or_insert_with(|| tactics::Reader::new(rom, G::STRIKE, G::TACTICS));
        let tactics = reader.read(rom, ram, &status);
        StrikeViews { status, map, tactics }
    }
}
