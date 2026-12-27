// SPDX-License-Identifier: GPL-3.0-only
//! The Weapons page, in plain pixels: what is in hand, what the one on the ground would make of it, and a table of all
//! ten pairs. Also the colours and helpers it shares with foes.rs.

use crate::weapons::{name_of, Arms, Figure, Hand, Room, COLOURS, NAMES, SHOTS};
use mdpages::sheet::{fitting, letters, lines, part, step, width, Rect, Sheet};
use mdpages::ui::{Pen, SMALL_HIGH};

/// The top strip's blue, made dark enough to read on.
pub const BACK: u32 = 0x112244;
pub const BAND: u32 = 0x1a3260;
pub const LINE: u32 = 0x5f86d8;
pub const TEXT: u32 = 0xffffff;
const HAND_BACK: u32 = 0x5a4600;
pub const YELLOW: u32 = 0xffd84a;
pub const GOOD: u32 = 0x79e08a;
const BAD: u32 = 0xff9a5a;
const BUTTON: u32 = 0x224488;
const BUTTON_ON: u32 = 0x7a5c00;

/// `n` layout units in whole pixels.
pub fn units(unit: f32, n: f32) -> i32 {
    (unit * n).round() as i32
}

/// A share of a length, cut to whole pixels.
pub fn share(long: i32, of: f32) -> i32 {
    (f64::from(long) * f64::from(of)) as i32
}

pub fn button(s: &mut Sheet, at: Rect, words: &[&str], k: i32, on: bool) {
    let [_, y, w, h] = at;
    s.fill(at, if on { BUTTON_ON } else { BUTTON });
    s.frame(at, part(k, 0.5).max(2), if on { YELLOW } else { LINE });
    let top = y + ((h - step(k) * words.len() as i32 + part(k, 2.5)) >> 1);
    for (i, line) in (0..).zip(words) {
        s.centred(line, at, top + i * step(k), fitting(line, w - 4 * k, k), if on { YELLOW } else { TEXT });
    }
}

/// Two small squares in the colours of the marks in the strip.
fn marks(s: &mut Sheet, of: &[i32], x: i32, y: i32, k: i32) {
    for (i, &w) in (0..).zip(of) {
        s.fill([x + i * 5 * k, y + k, 4 * k, 5 * k], COLOURS[w as usize] as u32);
    }
}

/// The table at the foot of the page. Returns its top.
fn table(s: &mut Sheet, figures: &[Figure], k: i32, pad: i32, unit: f32, [now, after, picked]: [Option<usize>; 3]) -> i32 {
    let count = SHOTS.len() as i32;
    let named: Vec<String> = SHOTS.iter().map(|shot| shot.of.iter().map(|&w| NAMES[w as usize]).collect::<Vec<_>>().join("+")).collect();
    let name = pad + 11 * k;
    let name_end = name + named.iter().map(|n| width(n, k)).max().unwrap_or(0);
    let heads = ["Hit", "Hits/s", "Harm/s", "Reach", "Seek", "Wall"];
    let wide = heads.map(|head| width(head, k));
    let gap = ((s.w - pad - name_end - wide.iter().sum::<i32>()) / heads.len() as i32).max(k);
    /// What stands in a column: words, or a square for yes.
    enum Cell {
        Words(String),
        Yes(bool),
    }
    let cells = |s: &mut Sheet, all: [Cell; 6], y: i32, rgb: u32| {
        let mut end = name_end;
        for (cell, wide) in all.into_iter().zip(wide) {
            end += wide + gap;
            match cell {
                Cell::Words(words) => s.text(&words, end - width(&words, k), y, k, rgb),
                Cell::Yes(true) => s.fill([end - (wide >> 1) - 3 * k, y + (k >> 1), 6 * k, 6 * k], rgb),
                Cell::Yes(false) => {}
            }
        }
    };
    let row = units(unit, 5.2).min(share(s.h, 0.68) / (count + 1)).max(step(k));
    let top = s.h - row * (count + 1);
    let in_row = |y: i32| y + ((row - SMALL_HIGH * k) >> 1);
    s.fill([0, top, s.w, row], BAND);
    s.text("Shot", pad, in_row(top), k, YELLOW);
    cells(s, heads.map(|head| Cell::Words(head.into())), in_row(top), YELLOW);
    for (i, (shot, f)) in SHOTS.iter().zip(figures).enumerate() {
        let y = top + row * (i as i32 + 1);
        let at = [0, y, s.w, row];
        let is = |of: Option<usize>| of == Some(i);
        // The first three actions of the page are the buttons'.
        s.spot(3 + i, at);
        if is(now) {
            s.fill(at, HAND_BACK);
        } else if i % 2 == 1 {
            s.fill(at, BAND);
        }
        if is(after) && !is(now) {
            s.frame(at, (k >> 1).max(2), GOOD);
        } else if is(picked) {
            s.frame(at, (k >> 1).max(2), LINE);
        }
        let ink = if is(now) { YELLOW } else if is(after) { GOOD } else { TEXT };
        marks(s, shot.of, pad, in_row(y), k);
        s.text(&named[i], name, in_row(y), k, ink);
        let reach = if shot.reach >= 320 { "Far" } else if shot.reach > 140 { "Half" } else { "Short" };
        let figure = |n: i32| Cell::Words(n.to_string());
        let all = [figure(f.hit), figure(f.hits), figure(f.near), Cell::Words(reach.into()), Cell::Yes(shot.seeks), Cell::Yes(shot.walls)];
        cells(s, all, in_row(y), ink);
    }
    top
}

/// The two ways of shooting, before the first stage. Returns how high they are.
fn ways(s: &mut Sheet, room: &Room, y: i32, k: i32, pad: i32) -> i32 {
    let half = (s.w - 3 * pad) / 2;
    let big = part(k, 1.4);
    let all = [
        (false, "Free shot", "You run on while you fire. You shoot the way you go."),
        (true, "Fixed shot", "You stand still while you fire and aim all round."),
    ];
    let deep = all.iter().map(|way| lines(way.2, k, half - 2 * pad).len() as i32).max().unwrap_or(0);
    let h = pad * 2 + step(big) + deep * step(k);
    for (i, (fixed, head, text)) in (0..).zip(all) {
        let at = [pad + i * (half + pad), y, half, h];
        let on = room.fixed == fixed;
        s.fill(at, if on { HAND_BACK } else { BAND });
        s.frame(at, (k >> 1).max(2), if on { YELLOW } else { LINE });
        s.text(head, at[0] + pad, y + pad, big, if on { YELLOW } else { TEXT });
        s.write(text, at[0] + pad, y + pad + step(big), half - 2 * pad, k, TEXT);
    }
    h
}

/// Its actions are the three buttons, then a row for each shot.
pub fn weapons(pen: &mut Pen, a: &Arms, figures: &[Figure], picked: Option<usize>, unit: f32) {
    let s = &mut Sheet::new(pen, BACK);
    let pad = units(unit, 1.2);
    // 260 letter pixels are what the table's widest names and its headings take.
    let k = letters(unit).min((s.w - 2 * pad) / 260).max(1);
    let now = a.hand.shot();
    let next = (a.lies != 0).then(|| a.hand.take(a.lies));
    let after = next.as_ref().and_then(|(hand, _)| hand.shot());
    // The table takes what it needs from the bottom up; what is above it is for the moment.
    let top = table(s, figures, k, pad, unit, [now, after, picked]);

    let near = |shot: Option<usize>| shot.map_or(0, |n| figures[n].near);
    let mut y = pad;
    let wide = s.w - 2 * pad;
    if let Some(room) = &a.room {
        y += ways(s, room, y, k, pad) + pad;
    } else if a.hand.first != 0 && a.hand.second != 0 {
        let w = (s.w - 4 * pad) / 3;
        let h = (step(k) * 2 + pad).max(units(unit, 11.0));
        for firing in 1..=3 {
            let at = [pad + (firing - 1) * (w + pad), y, w, h];
            let shot = Hand { firing, ..a.hand }.shot();
            let name = shot.map_or(String::new(), name_of);
            button(s, at, &[&name, &format!("{} a second", near(shot))], k, firing == a.hand.firing);
            s.spot(firing as usize - 1, at);
        }
        y += h + pad;
    } else if let Some(now) = now {
        s.text(&name_of(now), pad, y, part(k, 1.6), YELLOW);
        y += step(part(k, 1.6));
        if next.is_none() {
            y = s.write("One weapon. Pick up a second to fire both as one.", pad, y, wide, k, TEXT) + (pad >> 1);
        }
    } else {
        y = s.write("Nothing in hand. You can still throw and slide.", pad, y, wide, k, TEXT);
    }

    if let (Some((_, left)), Some(after)) = (&next, after) {
        // Damage a second before and after taking it, instead of the description.
        let harm = [near(now), near(Some(after))];
        s.text(&format!("On the ground: {}", NAMES[a.lies as usize]), pad, y, k, GOOD);
        let how = format!("Take it: Down and {}", a.shot_button);
        s.text(&how, s.w - pad - width(&how, k), y, k, TEXT);
        y += step(k);
        let (name, change) = (name_of(after), format!("{} > {} a second", harm[0], harm[1]));
        let big = fitting(&format!("{name}  {change}"), wide, part(k, 1.3));
        s.text(&name, pad, y, big, TEXT);
        let rgb = if harm[1] > harm[0] { GOOD } else if harm[1] < harm[0] { BAD } else { TEXT };
        s.text(&change, s.w - pad - width(&change, big), y, big, rgb);
        y += step(big);
        let leaves = if *left != 0 { format!("You leave {}.", NAMES[*left as usize]) } else { "You leave nothing.".into() };
        s.write(&leaves, pad, y, wide, k, TEXT);
        return;
    }
    let Some(about) = picked.or(now).filter(|_| y < top) else { return };
    let f = &figures[about];
    let mut words = picked.map_or(String::new(), |n| format!("{}: ", name_of(n)));
    words += SHOTS[about].does;
    if f.far == 0 {
        words += " Far away nothing.";
    } else if f.far != f.near {
        words += &format!(" Far away {} a second.", f.far);
    }
    let mut all = lines(&words, k, wide);
    all.extend(lines("Counted near by, on one that stands still.", k, wide));
    for line in all {
        if y + (SMALL_HIGH + 1) * k > top {
            break;
        }
        s.text(&line, pad, y, k, TEXT);
        y += step(k);
    }
}
