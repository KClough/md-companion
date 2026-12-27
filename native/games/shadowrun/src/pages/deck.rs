// SPDX-License-Identifier: GPL-3.0-only
//! What the pages share: the terminal they stand in, its lines and buttons, lists with pages, and a character's card.

use super::{picture_name, Ask, Rows, Sight, P};
use crate::offer::yen;
use crate::party::{is_low, Picture, Profile, Status, ATTRIBUTE_NAMES};
use mdpages::ui::{when, Pen};
use mdpages::Act;
use std::rc::Rc;

pub fn deck<'a>(p: &mut P<'a>, s: Sight<'a>, inside: impl FnOnce(&mut P<'a>)) {
    let pairs = s.room.units() >= 57.0;
    p.el("div", &["deck", when(s.narrow(), "skinny"), when(s.narrow() && pairs, "pairs")], inside);
}

pub fn line<'a>(p: &mut P<'a>, inside: impl FnOnce(&mut P<'a>)) {
    p.el("div", &["line"], inside);
}

/// Two words at the ends of a line.
pub fn pair(p: &mut P, [left, a]: [&str; 2], [right, b]: [&str; 2]) {
    line(p, |p| {
        p.say("div", &[left], a);
        p.say("div", &[right], b);
    });
}

pub fn button(p: &mut P, names: &[&str], ask: Ask, words: &str) {
    p.button(names, Act::Do(ask), |p| p.text(words));
}

/// A pointed button, to the left or right.
fn turner(p: &mut P, back: bool, ask: Ask) {
    p.button(&["turner"], Act::Do(ask), |p| p.ornament(&["point"], move |pen| pen.arrow(back)));
}

/// The name of one thing out of several, between the buttons to the one before and the next.
pub fn nav<'a>(p: &mut P<'a>, back: Ask, next: Ask, middle: impl FnOnce(&mut P<'a>)) {
    p.el("div", &["nav"], |p| {
        turner(p, true, back);
        p.el("div", &["middle"], middle);
        turner(p, false, next);
    });
}

/// A list of `count` rows, `most` on each page; at first the one with row `first`.
pub fn pages<'a>(p: &mut P<'a>, s: Sight<'a>, rows: Rows, [count, most, first]: [usize; 3], label: &str, row: impl Fn(&mut P<'a>, usize)) {
    let all = count.div_ceil(most).max(1);
    let at = s.pages.turned.get(&rows).copied().unwrap_or(first / most).min(all - 1);
    p.el("div", &["rows"], |p| (at * most..count.min((at + 1) * most)).for_each(|n| row(p, n)));
    if all > 1 {
        let to = |by| Ask::Turn(rows, super::step(at, by, all) as i32);
        nav(p, to(-1), to(1), |p| p.say("div", &["tag"], &format!("{label}   {} / {all}", at + 1)));
    }
}

/// A picture of the game's, this many units wide.
pub fn photo(p: &mut P, s: Sight, picture: Option<&Rc<Picture>>, units: f32) {
    let Some(picture) = picture else { return };
    let Some(id) = s.room.picture(&picture_name(picture)) else { return };
    // Whole pixels to a dot, so that the dots stay square.
    let wide = picture.wide as f32 * 8.0;
    let dot = (units * s.room.unit / wide).round().max(1.0);
    p.picture(&["photo"], id, wide * dot, picture.high() as f32 * 8.0 * dot);
}

fn meter(pen: &mut Pen, value: i32, on: [u8; 3]) {
    let gap = (pen.height / 8.0).round().max(1.0);
    let wide = (pen.width + gap) / 10.0;
    for n in 0..10 {
        let (from, to) = ((n as f32 * wide).round(), ((n + 1) as f32 * wide - gap).round());
        let [r, g, b] = if n < value { on } else { [0x24, 0x33, 0x3b] };
        pen.fill(from, 0.0, to - from, pen.height, [r, g, b, 255]);
    }
}

const BODY: [u8; 3] = [0x69, 0xd9, 0x85];
const MIND: [u8; 3] = [0x80, 0xbb, 0xfa];
const LOW: [u8; 3] = [0xff, 0x72, 0x68];

fn vital(p: &mut P, label: &str, value: i32) {
    let colour = match label {
        _ if value <= 3 => LOW,
        "Mental" => MIND,
        _ => BODY,
    };
    p.el("div", &["vital"], |p| {
        p.say("div", &["name"], label);
        p.ornament(&["meter"], move |pen| meter(pen, value, colour));
        p.say("div", &["num", when(value <= 3, "danger")], &format!("{}%", value * 10));
    });
}

/// The small meter of the line that warns.
pub fn small_meter(p: &mut P, value: i32, mind: bool) {
    let colour = if is_low(value) { LOW } else if mind { MIND } else { BODY };
    p.ornament(&["meter"], move |pen| meter(pen, value, colour));
}

pub fn stats(p: &mut P, values: &[i32], member: Option<&Status>) {
    let more = member.iter().flat_map(|m| [("Essence", tenths(m.essence_tenths)), ("Magic", m.magic.to_string())]);
    let all = ATTRIBUTE_NAMES.into_iter().zip(values.iter().map(|n| n.to_string())).chain(more);
    p.el("div", &["stats"], |p| all.for_each(|(name, value)| pair(p, ["", name], ["num", &value])));
}

pub fn tenths(n: i32) -> String {
    format!("{:.1}", f64::from(n) / 10.0)
}

/// What is in the weapon; empty for one without ammunition.
fn ammo(who: &Profile) -> String {
    match (who.weapon.rounds, who.weapon.clips) {
        (Some(rounds), Some(clips)) => {
            let of = who.capacity.map_or(String::new(), |most| format!("/{most}"));
            format!("{rounds}{of} rounds  {clips} clip{}", if clips == 1 { "" } else { "s" })
        }
        (Some(left), None) => format!("{left} left"),
        _ => String::new(),
    }
}

/// A character's card; `member` for one in the party.
pub fn person(p: &mut P, s: Sight, who: &Profile, member: Option<&Status>, face: f32) {
    let health = member.map_or(10, |m| m.physical.min(m.mental));
    p.el("div", &["person"], |p| {
        photo(p, s, who.face.as_ref(), face);
        p.el("div", &["details"], |p| {
            let state = match health {
                0 => ["danger", "Down"],
                1..=3 => ["danger", "Low"],
                _ => ["price", who.term],
            };
            pair(p, ["title", &who.name], state);
            if let Some(member) = member {
                vital(p, "Physical", member.physical);
                vital(p, "Mental", member.mental);
            }
            p.say("div", &["note"], &who.weapon.name);
            let ammo = ammo(who);
            if member.is_some() && !ammo.is_empty() {
                p.say("div", &[if who.weapon.rounds == Some(0) { "danger" } else { "price" }], &ammo);
            }
            if health <= 3 && !who.term.is_empty() {
                p.say("div", &["tag"], who.term);
            }
        });
    });
}

/// What is left of the money after a purchase, or how much is missing.
pub fn wallet(p: &mut P, held: i64, asked: i64, after: &str) {
    if held < asked {
        p.say("div", &["danger"], &format!("{} short", yen(asked - held)));
    } else {
        p.say("div", &["note"], &format!("{} {after}", yen(held - asked)));
    }
}
