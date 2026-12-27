// SPDX-License-Identifier: GPL-3.0-only
//! The Weapons and Raptor pages in plain pixels, and the Map page's marks and buttons.

use super::Ask;
use crate::level::{needed, Place, Raptor, Weapons, DINOSAURS, STUN_GUN, WEAPON_NAMES};
use crate::memory::BAR;
use crate::pictures::{Picture, Pictures};
use mdpages::map::At;
use mdpages::sheet::{fitting, letters, width, Rect, Sheet};
use mdpages::ui::Pen;
use mdpages::{Act, Room};
use mdpages::ui::{Colour, SMALL_HIGH as HIGH};

pub const BACK: u32 = 0x0c0f0b;
const BOX: u32 = 0x1b231a;
const LINE: u32 = 0x47593f;
const FAINT: u32 = 0x87997f;
const TEXT: u32 = 0xffffff;
const CHOSEN: u32 = 0xffd21e;
const CHOSEN_BOX: u32 = 0x4a3c00;
const HERE: u32 = 0x2c4a63;
const DOWN: u32 = 0x1d5a2f;
const LOW: u32 = 0xff9a5a;
const GOOD: u32 = 0x79e08a;
const WARN: u32 = 0xffa040;
/// The dinosaur whose body takes darts and bolts from behind only.
const TRIKE: usize = 4;

/// The shelf's name of a picture: the dark ones are the weapons with nothing left.
pub fn picture_name(kind: &str, n: usize) -> String {
    format!("jp-{kind}{n}")
}

/// Draws a picture from the shelf `k` times its size, its top left at `x`, `y`.
fn stamp(s: &mut Sheet, room: Room, name: &str, p: &Picture, [x, y]: [f32; 2], k: f32) {
    if let Some(picture) = room.picture(name) {
        s.picture(picture, [x.round() as i32, y.round() as i32, (p.w as f32 * k).round() as i32, (p.h as f32 * k).round() as i32]);
    }
}

/// The line under the table: the weapon in hand and what there is to know of it.
fn line_of(v: &Weapons) -> &'static str {
    let left = usize::try_from(v.chosen - 1).ok().and_then(|i| v.counts.get(i)).copied().unwrap_or(0);
    let trike = v.near.get(TRIKE).copied().flatten().is_some_and(|n| !n.down);
    if trike && (1..=STUN_GUN).contains(&v.chosen) {
        return "Shoot the Trike from behind. In front it does nothing.";
    }
    match v.chosen {
        1 => "Light darts. The number is how many it takes.",
        2 => "Strong darts. One is worth three light ones.",
        3 if left >= 5 => "Stun gun. Hold fire for 1 second: it takes 5.",
        3 => "Stun gun. A full charge needs 5.",
        4 => "Gas. One cloud does for most of them.",
        5 => "Flash. It stuns, and it turns the T-Rex back.",
        6 => "Rockets. One does for any of them.",
        7 => "Blast. It does nothing to the Brachio.",
        _ => "Nothing left. Pick up a weapon.",
    }
}

/// The table: a column for each weapon, a row for each dinosaur. A column is pressed to take its weapon.
pub fn weapons(s: &mut Sheet, room: Room, v: &Weapons, place: &str, art: Option<&Pictures>) {
    let pad = ((room.unit * 0.75).round() as i32).max(2);
    let named = DINOSAURS.iter().map(|d| width(d.name, 1)).max().unwrap_or(0);
    let widest = width("Stuns", 1).max(1) + 4;
    // The name, a picture beside it, and seven columns that hold a word.
    let mut word = letters(room.unit);
    while word > 1 && (named as f32 * word as f32 * 1.75) as i32 + pad * 3 + 7 * widest * word > s.w {
        word -= 1;
    }
    let first = (named as f32 * word as f32 * 1.75 + pad as f32 * 3.0).round() as i32;
    let each = (s.w - first - pad) / WEAPON_NAMES.len() as i32;
    let foot_high = HIGH * word + pad * 3;
    let count = word.max((word as f32 * 1.5).round() as i32);
    let head = ((s.h - foot_high) * 26 / 100).min(each * 4 / 5 + count * HIGH + pad * 3);
    let high = (s.h - foot_high - head) / DINOSAURS.len() as i32;
    let table = first + each * WEAPON_NAMES.len() as i32;
    let row = |i: usize| -> Rect { [0, head + i as i32 * high, table, high] };
    let thin = ((word + 1) / 2).max(2);

    // The place, a word on a line.
    let names: Vec<&str> = place.split(' ').collect();
    let longest = names.iter().copied().max_by_key(|n| width(n, 1)).unwrap_or("");
    let k = fitting(longest, first - word * 6, (word as f32 * 1.25).round() as i32);
    let step = HIGH * k + (k as f32 * 2.5).round() as i32;
    let top = (head - step * names.len() as i32 + (k as f32 * 2.5).round() as i32) >> 1;
    for (i, name) in names.iter().enumerate() {
        s.centred(name, [0, 0, first, head], top + i as i32 * step, k, TEXT);
    }

    for (i, d) in DINOSAURS.iter().enumerate() {
        let [x, y, w, h] = row(i);
        let ground = match v.near.get(i).copied().flatten() {
            Some(near) if near.down => DOWN,
            Some(_) => HERE,
            None if i % 2 != 0 => BACK,
            None => BOX,
        };
        s.fill([x, y + thin, w, h - thin], ground);
        let side = first - width(d.name, word) - word * 5;
        if let Some(p) = art.and_then(|a| a.dinosaurs.get(i)).filter(|p| p.w > 0) {
            let k = (side as f32 / p.w as f32).min((h - thin * 2) as f32 / p.h as f32).min(word as f32 * 0.75);
            let at = [(word * 2) as f32 + (side as f32 - p.w as f32 * k) / 2.0, (y + thin) as f32 + ((h - thin) as f32 - p.h as f32 * k) / 2.0];
            stamp(s, room, &picture_name("d", i), p, at, k);
        }
        s.text(d.name, first - width(d.name, word) - word * 2, y + ((h - HIGH * word) >> 1) + (thin >> 1), word, TEXT);
    }

    for (i, name) in WEAPON_NAMES.iter().enumerate() {
        let weapon = i as i32 + 1;
        let left = v.counts.get(i).copied().unwrap_or(0);
        let chosen = v.chosen == weapon;
        let column: Rect = [first + i as i32 * each, 0, each, head + high * DINOSAURS.len() as i32];
        let x = column[0];
        if chosen {
            // Drawn under the figures, so that a dinosaur's row can still be seen through the column.
            s.fill([x, 0, each, head], CHOSEN_BOX);
            for (n, near) in v.near.iter().enumerate() {
                if near.is_none() {
                    let [_, y, _, h] = row(n);
                    s.fill([x, y + thin, each, h - thin], CHOSEN_BOX);
                }
            }
        }
        let room_high = head - count * HIGH - word * 5;
        if let Some(p) = art.and_then(|a| a.weapons.get(i)).filter(|p| p.h > 0) {
            let k = ((room_high.min(each - word * 4) as f32 / p.h as f32 * 4.0).floor() / 4.0).max(1.0);
            let at = [x as f32 + (each as f32 - p.w as f32 * k) / 2.0, (word * 2) as f32 + (room_high as f32 - p.h as f32 * k) / 2.0];
            stamp(s, room, &picture_name(if left == 0 { "dark" } else { "w" }, i), p, at, k);
        } else {
            s.centred(name, [x, 0, each, head], word * 4, fitting(name, each - word * 2, word), TEXT);
        }
        let ink = if left == 0 { LOW } else if chosen { CHOSEN } else { TEXT };
        s.centred(&left.to_string(), [x, 0, each, head], head - count * HIGH - word, count, ink);
        for (n, d) in DINOSAURS.iter().enumerate() {
            let near = v.near.get(n).copied().flatten().filter(|near| !near.down);
            let strength = near.map_or(d.strength, |near| near.strength);
            // With nothing left, what a full stun gun would do.
            let charged = if weapon == STUN_GUN && left > 0 { left } else { 5 };
            let (words, k, ink) = match needed(d, weapon, strength, charged) {
                Ok(times) => (times.to_string(), (word as f32 * 1.25).round() as i32, if chosen { CHOSEN } else { TEXT }),
                Err(what) => (what.to_string(), word, if what == "Stuns" { WARN } else { LOW }),
            };
            let [_, y, _, h] = row(n);
            s.centred(&words, [x, y, each, h], y + ((h - HIGH * k) >> 1) + (thin >> 1), k, if left == 0 { FAINT } else { ink });
        }
        s.fill([x, 0, thin, column[3]], LINE);
        if chosen || v.wanted == weapon {
            s.frame(column, thin * 2, if chosen { CHOSEN } else { TEXT });
        }
        s.spot(i, column);
    }
    let words = line_of(v);
    let below = head + high * DINOSAURS.len() as i32;
    let k = fitting(words, s.w - word * 4, word);
    s.centred(words, [0, below, s.w, s.h - below], below + ((s.h - below - HIGH * k) >> 1), k, CHOSEN);
}

/// What the Weapons page's columns ask for, in their order.
pub fn weapon_actions() -> Vec<Act<Ask>> {
    (1..=WEAPON_NAMES.len() as i32).map(|w| Act::Do(Ask::Weapon(w))).collect()
}

/// What the raptor's energy goes by, by difficulty from 0: the guards' weapons and meat, from its own hit routine.
const FIGURES: [(&str, Result<usize, usize>, [i32; 3]); 4] = [
    ("A guard's rocket", Ok(6), [-2, -4, -6]),
    ("A guard's stun gun", Ok(3), [-1, -2, -4]),
    ("A guard's gas", Ok(4), [-4, -6, -8]),
    ("Meat", Err(8), [3, 2, 1]),
];

pub fn raptor(s: &mut Sheet, room: Room, v: &Raptor, place: &str, art: Option<&Pictures>) {
    let word = letters(room.unit);
    let big = (word as f32 * 1.5).round() as i32;
    let pad = (room.unit * 1.5).round() as i32;
    s.text(place, pad, pad, big, TEXT);
    let top = pad * 2 + HIGH * big;
    let low = v.energy <= BAR;
    let ink = if low { LOW } else { GOOD };
    s.text(&format!("Energy {} of {}", v.energy, BAR * 3), pad, top, big, ink);
    let [x, y, w, h] = [pad, top + HIGH * big + pad, s.w - pad * 2, (room.unit * 7.0).round() as i32];
    let each = (w - pad * 2) / 3;
    for i in 0..3 {
        let x = x + i * (each + pad);
        let share = (v.energy - i * BAR).clamp(0, BAR);
        s.fill([x, y, each, h], BOX);
        s.fill([x, y, each * share / BAR, h], ink);
        s.frame([x, y, each, h], (word >> 1).max(2), LINE);
    }
    let from = y + h + pad;
    let high = (s.h - from - pad) / FIGURES.len() as i32;
    for (i, &(name, picture, by)) in FIGURES.iter().enumerate() {
        let y = from + i as i32 * high;
        if i % 2 == 0 {
            s.fill([0, y, s.w, high], BOX);
        }
        let room_high = high - word * 3;
        let (kind, n) = match picture {
            Ok(weapon) => ("w", weapon - 1),
            Err(supply) => ("s", supply),
        };
        let p = art.and_then(|a| if kind == "w" { a.weapons.get(n) } else { a.supplies.get(n) });
        if let Some(p) = p.filter(|p| p.w > 0) {
            let k = (room_high as f32 / p.w.max(p.h) as f32).min(word as f32 * 1.25);
            let at = [pad as f32 + (room_high as f32 - p.w as f32 * k) / 2.0, y as f32 + (high as f32 - p.h as f32 * k) / 2.0];
            stamp(s, room, &picture_name(kind, n), p, at, k);
        }
        let middle = y + ((high - HIGH * big) >> 1);
        s.text(name, pad * 2 + room_high, middle, big, TEXT);
        let by = by[v.difficulty.clamp(0, 2) as usize];
        let amount = if by < 0 { format!("takes {}", -by) } else { format!("gives {by}") };
        s.text(&amount, s.w - pad - width(&amount, big), middle, big, if by < 0 { LOW } else { GOOD });
    }
}

fn solid(rgb: u32) -> Colour {
    [(rgb >> 16) as u8, (rgb >> 8) as u8, rgb as u8, 255]
}

fn frame(pen: &mut Pen, [x, y, w, h]: [f32; 4], thick: f32, rgb: u32) {
    pen.edge(x, y, w, h, thick, solid(rgb));
}

/// What the player asked to see on the map.
#[derive(Clone, Copy)]
pub struct Shown {
    pub supplies: bool,
    pub ways: bool,
}

/// The marks on the map: the console's picture, what is still lying in the level, the ways out, and the player over all.
pub fn marks(pen: &mut Pen, at: &At, room: Room, place: &Place, shown: Shown, art: Option<&Pictures>) {
    let u = room.unit;
    let [ax, ay] = at.to([place.screen_x as f32, place.screen_y as f32]);
    let [bx, by] = at.to([(place.screen_x + 320) as f32, (place.screen_y + 224) as f32]);
    frame(pen, [ax, ay, bx - ax, by - ay], (u * 0.25).max(2.0), TEXT);
    for one in place.supplies.iter().filter(|_| shown.supplies) {
        let kind = one.kind as usize;
        let Some(p) = art.and_then(|a| a.supplies.get(kind)).filter(|p| p.w > 0) else { continue };
        let k = (u * 5.0 / p.w.max(p.h) as f32).max(1.0);
        let [x, y] = at.to([one.x as f32, one.y as f32]);
        let (w, h) = (p.w as f32 * k + u, p.h as f32 * k + u);
        pen.fill(x - w / 2.0, y - h, w, h, solid(0x101510));
        frame(pen, [x - w / 2.0, y - h, w, h], (u * 0.2).max(1.0), CHOSEN);
        if let Some(picture) = room.picture(&picture_name("s", kind)) {
            pen.picture(picture, x - w / 2.0 + u / 2.0, y - h + u / 2.0, p.w as f32 * k, p.h as f32 * k);
        }
    }
    // A door in green, big enough to see at any size of the map.
    for one in place.ways.iter().filter(|_| shown.ways) {
        let [x, y] = at.to([one.x as f32, one.y as f32]);
        let (w, h) = (u * 5.0, u * 7.0);
        pen.fill(x - w / 2.0 - u / 2.0, y - h / 2.0 - u / 2.0, w + u, h + u, solid(0));
        pen.fill(x - w / 2.0, y - h / 2.0, w, h, solid(GOOD));
        pen.fill(x - w / 2.0 + u * 0.9, y - h / 2.0 + u * 0.9, w - u * 1.8, h - u * 0.9, solid(0));
        pen.fill(x + w / 2.0 - u * 2.0, y, u * 0.7, u * 0.7, solid(GOOD));
    }
    let [x, y] = at.to([place.x as f32, (place.y - 20) as f32]);
    pen.fill(x - u * 1.6, y - u * 1.6, u * 3.2, u * 3.2, solid(0));
    pen.fill(x - u * 1.25, y - u * 1.25, u * 2.5, u * 2.5, solid(0xff4a3d));
}

/// Under the map: the place's name, and a button for each thing that shows only when asked for.
pub fn bar(s: &mut Sheet, room: Room, place: &Place, shown: Shown) {
    let k = letters(room.unit);
    let pad = room.unit.round() as i32;
    let mut x = s.w;
    let meat = if place.raptor { "Meat" } else { "Supplies" };
    for (number, (what, on)) in [("Way out", shown.ways), (meat, shown.supplies)].into_iter().enumerate() {
        let wide = width(&format!("{what}: off"), k) + pad * 3;
        x -= wide + pad;
        let button = [x, pad, wide, s.h - pad * 2];
        s.fill(button, if on { CHOSEN_BOX } else { BOX });
        s.frame(button, ((room.unit * 0.35).round() as i32).max(2), if on { CHOSEN } else { LINE });
        let words = format!("{what}: {}", if on { "on" } else { "off" });
        s.centred(&words, button, pad + ((button[3] - HIGH * k) >> 1), k, if on { CHOSEN } else { TEXT });
        // The whole height of the bar takes the tap.
        s.spot(number, [x, 0, wide, s.h]);
    }
    let k = fitting(place.name, x - pad * 2, (k as f32 * 1.25).round() as i32);
    s.text(place.name, pad, (s.h - HIGH * k) >> 1, k, TEXT);
}
