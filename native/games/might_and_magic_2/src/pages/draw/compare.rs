// SPDX-License-Identifier: GPL-3.0-only
//! The Before and after page, shown while something is being chosen: what each member has now and what it would
//! become. A tap shows or hides the bonus or curse that the game does not reveal of a carried item.

use super::style::{Sight, P, STYLE};
use crate::pages::Ask;
use mdpages::compare::{draw, Scales};
use mdpages::Act;

pub fn compare<'a>(p: &mut P<'a>, s: Sight<'a>) {
    let Some(v) = &s.pages.compare else { return };
    let table = v.table.table();
    let look = s.room.look;
    let accent = |name: &str| look?.accents.iter().find(|a| a.0 == name).map(|a| a.1);
    let (back, band) = (look.map_or([0x14, 0x18, 0x21, 255], |l| l.back), accent("wood"));
    let [body, head] = if look.is_some() { STYLE.letters } else { [5.2, 6.4] };
    let scales = Scales::of(s.room.unit, body, head).larger(1.0);
    let drawing = move |p: &mut P<'a>| p.drawing(&[], move |pen| draw(&table, scales, pen, back, band, 1.0));
    if v.secret {
        p.press("div", &["mm2-compare"], Act::Do(Ask::Secrets), drawing);
    } else {
        p.el("div", &["mm2-compare"], drawing);
    }
}
