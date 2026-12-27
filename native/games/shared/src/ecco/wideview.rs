// SPDX-License-Identifier: GPL-3.0-only
//! Widescreen: while Ecco swims in a level, both planes go on past the console's picture from the level's map, with the far
//! animals and objects (`objects`). Everything else keeps the console's picture.

use super::objects::Watch;
use super::{in_play, layout_row, shown, Ecco, SCREEN_HEIGHT, SCREEN_WIDTH};
use mdengine::game::Watches;
use mdengine::genesis::{Board, Mem};
use mdengine::m68k::M68k;
use mdengine::state::Stream;
use std::marker::PhantomData;
use widescreen::{is_dark, Grow, Layer, Machine, Margins, Place, Round, Scene};

pub struct Level<E> {
    grow: Grow<60>,
    objects: Watch,
    /// For each plane `shown` before the frame.
    seen: [[i32; 2]; 2],
    game: PhantomData<E>,
}

impl<E> Default for Level<E> {
    fn default() -> Self {
        Level { grow: Grow::default(), objects: Watch::default(), seen: Default::default(), game: PhantomData }
    }
}

impl<E: Ecco> Scene for Level<E> {
    fn before_frame(&mut self, m: &Machine, round: &mut Round) -> Option<Margins> {
        let good = round.asked.beyond(SCREEN_WIDTH, SCREEN_HEIGHT) && in_play::<E>(m);
        let on = self.grow.step(good, is_dark(m.vdp), || true);
        self.objects.before_frame::<E>(m.ram);
        if !on {
            return None;
        }
        for plane in 0..2 {
            self.seen[plane] = shown::<E>(m, plane);
            let [x, y] = E::position(m.ram, plane);
            round.layers[plane] = Layer::at(x, y);
        }
        self.objects.place(m.rom, m.ram, round);
        Some(round.asked.centred(SCREEN_WIDTH, SCREEN_HEIGHT))
    }

    fn ready(&mut self, m: &Machine, round: &mut Round) -> bool {
        round.sprites.fill(Place::Game);
        if round.asked.displays_at_edges {
            E::move_display(m, round);
        }
        true
    }

    fn cells(&mut self, m: &Machine, _round: &Round, layer: usize, x: i32, y: i32, row: &mut [i32]) {
        layout_row::<E>(m.rom, m.ram, layer, self.seen[layer], x, y, row);
    }

    fn power_on(&mut self, mem: &Mem, watches: &mut Watches) {
        self.objects.power_on::<E>(mem, watches);
    }

    fn reached(&mut self, cpu: &M68k, board: &Board) {
        self.objects.reached::<E>(cpu, board);
    }

    fn keep(&mut self, s: &mut Stream) {
        if s.reading() {
            self.objects.forget();
        }
    }
}
