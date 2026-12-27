// SPDX-License-Identifier: GPL-3.0-only
//! What the choice on the console's screen changes: in the blue of the game's own windows, beside which it is read.

use super::style::{BODY, HEAD};
use super::{Ask, Sight, P};
use crate::offer::{Kind, Offer};
use mdpages::compare::{draw, Scales};
use mdpages::Act;

pub fn compare<'a>(p: &mut P<'a>, s: Sight<'a>, offer: &'a Offer) {
    let table = offer.table.table();
    let window = s.room.look.and_then(|look| look.accents.iter().find(|a| a.0 == "window")).map(|a| a.1);
    let (back, band) = (window.unwrap_or([0x14, 0x18, 0x21, 255]), window.map(|_| [0, 0, 0, 255]));
    let scales = Scales::of(s.room.unit, BODY, HEAD);
    let drawing = move |p: &mut P<'a>| {
        p.drawing(&["table"], move |pen| {
            pen.fill(0.0, 0.0, pen.width, pen.height, back);
            // The game writes nothing in fainter letters.
            draw(&table, scales, pen, back, band, 1.0);
        });
    };
    if offer.kind == Kind::Level {
        p.press("div", &["sov"], Act::Do(Ask::LevelSeen), drawing);
    } else {
        p.el("div", &["sov"], drawing);
    }
}
