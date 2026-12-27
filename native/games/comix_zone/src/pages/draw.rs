// SPDX-License-Identifier: GPL-3.0-only
//! Writes the three pages. Page is laid out by numbers: the sheet and the three item slots come first and are always
//! whole, whatever the screen; the health bar, the hints' switch, the heading and lines of words follow only where
//! they fit.

use super::sheet::{self, mark_spot, MARGIN};
use super::{Ask, P};
use crate::card::{moves as all_moves, share, Card, COSTS};
use crate::view::Sight;
use mdpages::ui::{when, Land, Own, Pen};
use mdpages::ui::Colour;
use mdpages::Act;
use std::sync::Arc;

const PAPER: Colour = sheet::PAPER;
const INK: Colour = sheet::INK;
const WHITE: Colour = sheet::WHITE;
const YELLOW: Colour = sheet::YELLOW;
const GREEN: Colour = [34, 160, 74, 255];
const RED: Colour = [214, 40, 30, 255];

/// The sheet's size: a page is 832 by 960 with the paper's margin round it.
const SHEET: [f32; 2] = [856.0, 984.0];
/// A letter's width as a share of its size, taken on the wide side so that a word said to fit does.
const LETTER: f32 = 0.62;
/// No letters smaller than this many units.
const SMALLEST: f32 = 3.7;
const MAX_LINES: usize = 4;

#[derive(Clone, Copy)]
pub struct Shown<'a> {
    pub sight: &'a Sight,
    pub land: Option<&'a Arc<Land>>,
    pub hints: bool,
    pub hint: Option<((i32, i32, usize), &'static str, &'static str)>,
    pub opened: i32,
}

type Box4 = [f32; 4];

struct Layout {
    stacked: bool,
    sheet: Box4,
    slots: [Box4; 3],
    health: Option<Box4>,
    toggle: Option<Box4>,
    hint: Option<Box4>,
    heading: Option<Box4>,
    lines: Vec<Box4>,
}

/// Where everything goes on a screen of `width` by `height` pixels, `u` pixels to a unit. With `hint` the Hint button
/// takes the room of the lines. Of the two arrangements the one that gives the bigger sheet is taken.
fn layout(width: f32, height: f32, u: f32, hint: bool) -> Layout {
    let (pad, gap, tap, line) = (u, u, 12.0 * u, 6.5 * u);
    let (inner_w, inner_h) = ((width - pad * 2.0).max(0.0), (height - pad * 2.0).max(0.0));
    let aspect = SHEET[0] / SHEET[1];
    // Lays what comes after the sheet and the slots into a column, `rest` high.
    let column = |mut l: Layout, x: f32, mut y: f32, w: f32, mut rest: f32| {
        let mut take = |high: f32| {
            let fits = rest >= high + gap;
            if fits {
                rest -= high + gap;
            }
            fits
        };
        let health = take(6.0 * u);
        let toggle = take(tap);
        let (heading, lines, hint_high) = if hint && toggle && rest >= tap {
            // The heading too if a good box is left beside it, and all the rest for the hint's words.
            let heading = rest >= 8.5 * u + gap + tap * 2.0;
            (heading, 0, rest - if heading { 8.5 * u + gap } else { 0.0 })
        } else {
            // The first line says the way on: it comes before the heading.
            let first = rest >= line;
            if first {
                rest -= line;
            }
            let heading = first && rest >= 8.5 * u + gap;
            if heading {
                rest -= 8.5 * u + gap;
            }
            let more = ((rest / line).floor().max(0.0) as usize).min(MAX_LINES - 1);
            (heading, usize::from(first) + more, 0.0)
        };
        let mut place = |high: f32| {
            let at = [x, y, w, high];
            y += high + gap;
            at
        };
        l.health = health.then(|| place(6.0 * u));
        l.heading = heading.then(|| place(8.5 * u));
        l.toggle = toggle.then(|| place(tap));
        l.hint = (hint_high > 0.0).then(|| place(hint_high));
        l.lines = (0..lines).map(|i| [x, y + i as f32 * line, w, line]).collect();
        l
    };
    let empty = |stacked, sheet, slots| Layout {
        stacked,
        sheet,
        slots,
        health: None,
        toggle: None,
        hint: None,
        heading: None,
        lines: Vec::new(),
    };
    let beside = {
        let sheet_w = (inner_h * aspect).floor();
        let x = pad + sheet_w + gap * 2.0;
        let w = width - pad - x;
        (w >= 22.0 * u).then(|| {
            let slot = (12.0 * u).min((inner_h - gap * 2.0) / 3.0);
            let slots = [0.0, 1.0, 2.0].map(|i| [x, pad + i * (slot + gap), w, slot]);
            let under = pad + (slot + gap) * 3.0;
            let rest = inner_h - slot * 3.0 - gap * 3.0;
            column(empty(false, [pad, pad, sheet_w, inner_h], slots), x, under, w, rest)
        })
    };
    let slot = (12.0 * u).min(inner_h * 0.3);
    let mut sheet_h = inner_w / aspect;
    let mut sheet_w = inner_w;
    if sheet_h > inner_h - slot - gap {
        sheet_h = inner_h - slot - gap;
        sheet_w = sheet_h * aspect;
    }
    let (sheet_w, sheet_h) = (sheet_w.floor(), sheet_h.floor());
    let y = pad + sheet_h + gap;
    let w = (inner_w - gap * 2.0) / 3.0;
    let slots = [0.0, 1.0, 2.0].map(|i| [pad + i * (w + gap), y, w, slot]);
    let left = pad + ((inner_w - sheet_w) / 2.0).floor();
    let stacked = column(empty(true, [left, pad, sheet_w, sheet_h], slots), pad, y + slot + gap, inner_w, inner_h - sheet_h - gap - slot);
    match beside {
        Some(b) if b.sheet[2] * b.sheet[3] >= stacked.sheet[2] * stacked.sheet[3] => b,
        _ => stacked,
    }
}

/// The letter size at which a line fits its width: `size`, or smaller down to the smallest.
fn fit(words: &str, width: f32, size: f32, u: f32, letter: f32) -> f32 {
    size.min(width / (words.chars().count().max(1) as f32 * letter)).max(size.min(SMALLEST * u))
}

/// Writes a line centred on the height of a box.
fn line(pen: &mut Pen, words: &str, x: f32, [_, y, _, h]: Box4, size: f32, colour: Colour) -> f32 {
    pen.text(words, x, y + h / 2.0 + size * 0.35, size, colour)
}

/// `words` in lines no wider than `width`.
fn wrap(pen: &mut Pen, words: &str, width: f32, size: f32) -> Vec<String> {
    let mut lines: Vec<String> = Vec::new();
    for word in words.split(' ') {
        match lines.last_mut() {
            Some(last) if pen.width_of(&format!("{last} {word}"), size) <= width => {
                last.push(' ');
                last.push_str(word);
            }
            _ => lines.push(word.to_string()),
        }
    }
    lines
}

fn boxed(pen: &mut Pen, [x, y, w, h]: Box4, back: Colour, thick: f32) {
    pen.fill(x, y, w, h, back);
    pen.edge(x, y, w, h, thick, INK);
}

/// What the ways on from a panel are, in a few words.
fn ways_on(sight: &Sight) -> String {
    let exits = sight.layout.as_ref().and_then(|l| l.panels.get(sight.page.here as usize)).map_or(&[][..], |p| &p.exits);
    let ways: Vec<&str> = exits.iter().map(|e| e.way).collect();
    match ways.first() {
        None => "No way on yet".to_string(),
        Some(first) if exits.iter().any(|e| e.to.is_none()) => format!("Page ends: {first}"),
        Some(first) if ways.len() == 1 => format!("Way on: {first}"),
        _ => format!("Split: {}", ways.join(" or ")),
    }
}

fn words(sight: &Sight) -> Vec<String> {
    let card = &sight.card;
    let mut words = vec![ways_on(sight)];
    if sight.page.hidden {
        words.push("A hidden item here".to_string());
    }
    words.push(format!("Continues: {}", card.continues));
    words.push(match card.pad {
        "six" => "Items: stand still".to_string(),
        _ => format!("Items: {}", card.items.first().map_or("", |i| &i.r#use)),
    });
    words
}

/// A shorter name for a slot too narrow for the whole one.
fn short(name: &str) -> &str {
    match name {
        "Super-hero fist" => "Fist",
        "Mystery item" => "Mystery",
        "Iced tea" => "Tea",
        name => name,
    }
}

fn slot(pen: &mut Pen, at: Box4, stacked: bool, size: f32, key: &str, name: &str, can: bool) {
    let [x, y, w, h] = at;
    boxed(pen, at, if can { WHITE } else { PAPER }, size * 0.12);
    let room = w - size * if stacked { 1.0 } else { 1.3 + 0.9 * (key.len() as f32 * LETTER + 0.5).max(1.5) };
    let fits = |name: &str, pen: &mut Pen| pen.width_of(name, size) <= room;
    let name = if fits(name, pen) { name } else { short(name) };
    // A cut word says less than a small one.
    let named = size.min(room / (name.len().max(1) as f32 * LETTER)).max(size.min(12.0));
    let colour = if can { INK } else { [110, 106, 100, 255] };
    if stacked {
        line(pen, key, x + size * 0.4, [x, y, w, h / 2.0], size * 0.8, colour);
        line(pen, name, x + size * 0.4, [x, y + h / 2.0, w, h / 2.0], named, colour);
    } else {
        let wide = pen.width_of(key, size).max(size * 1.0) + size * 0.5;
        boxed(pen, [x + size * 0.4, y + h / 2.0 - size * 0.75, wide, size * 1.5], WHITE, size * 0.1);
        line(pen, key, x + size * 0.65, at, size, INK);
        line(pen, name, x + size * 0.8 + wide, at, named, colour);
    }
}

pub fn page<'a>(p: &mut P<'a>, shown: Shown<'a>, u: f32) {
    let Shown { sight, land, hints, hint, opened } = shown;
    let (card, page) = (&sight.card, &sight.page);
    let (Some(frame), true) = (&sight.layout, page.index >= 0) else {
        p.el("div", &["cz"], |p| {
            p.say("h3", &[], "Page");
            p.say("div", &["note"], "Start a game to see the comic page.");
        });
        return;
    };
    // A slot can only be tapped on the six-button pad, which has X, Y and Z.
    let can = |i: usize| card.pad == "six" && card.items.get(i).is_some_and(|item| item.name != "Empty");
    let actions = [Ask::Item(0), Ask::Item(1), Ask::Item(2), Ask::Hints, Ask::More].map(Act::Do);
    p.board(&["czpage"], actions, move |pen| {
        let at = layout(pen.width, pen.height, u, hint.is_some());
        let size = 5.0 * u;
        pen.fill(0.0, 0.0, pen.width, pen.height, sheet::DESK);
        let [x, y, w, h] = at.sheet;
        if let Some(land) = land {
            pen.land(land, None, at.sheet, sheet::DESK);
        }
        let k = w / SHEET[0];
        let spot = |px: i32, py: i32| [x + (px + MARGIN) as f32 * k, y + (py + MARGIN) as f32 * h / SHEET[1]];
        if let Some(panel) = frame.panels.get(page.here as usize) {
            for item in page.floor.iter().take(3) {
                let (ix, iy) = mark_spot(panel, item.x, item.y);
                let [cx, cy] = spot(ix, iy);
                let r = w * 0.011;
                let diamond = |r: f32| [[cx, cy - r], [cx + r, cy], [cx, cy + r], [cx - r, cy]];
                pen.polygon(&diamond(r * 1.3), INK);
                pen.polygon(&diamond(r), sheet::ITEM);
            }
        }
        if let Some(me) = page.hero {
            let [cx, cy] = spot(me.x, me.y - 24);
            for (r, colour) in [(0.015, INK), (0.012, WHITE), (0.008, sheet::HERO)] {
                pen.circle(cx, cy, w * r, w * r, colour);
            }
        }
        for (i, &at_slot) in at.slots.iter().enumerate() {
            let item = card.items.get(i);
            let (key, name) = item.map_or(("", "Empty"), |item| (item.r#use.as_str(), item.name));
            slot(pen, at_slot, at.stacked, size, key, name, can(i));
            if can(i) {
                pen.spot(i, at_slot);
            }
        }
        if let Some([x, y, w, h]) = at.health {
            let percent = (f64::from(card.health) / f64::from(card.full.max(1)) * 100.0).round() as i32;
            pen.fill(x, y, w, h, PAPER);
            let figure = format!("{percent}%");
            let wide = pen.width_of(&figure, size) + size;
            let bar = [x + size * 0.4, y + h * 0.22, w - wide - size * 0.4, h * 0.56];
            boxed(pen, bar, WHITE, size * 0.12);
            let [bx, by, bw, bh] = bar;
            let fill = if percent <= 20 { RED } else { GREEN };
            pen.fill(bx + size * 0.12, by + size * 0.12, (bw - size * 0.24) * percent as f32 / 100.0, bh - size * 0.24, fill);
            line(pen, &figure, x + w - wide + size * 0.5, [x, y, w, h], size, INK);
        }
        if let Some([x, y, w, h]) = at.heading {
            let title = format!("Episode {}, page {}", page.index / 2 + 1, page.index % 2 + 1).to_uppercase();
            // Bold capitals are wide: reckoned at 0.72 of their size.
            let size = fit(&title, w - size * 1.2, size * 1.25, u, 0.72);
            let wide = (pen.width_of(&title, size) + size * 0.9).min(w);
            boxed(pen, [x, y, wide, h], YELLOW, size * 0.12);
            line(pen, &title, x + size * 0.45, [x, y, w, h], size, INK);
        }
        if let Some(at_toggle @ [x, _, w, h]) = at.toggle {
            boxed(pen, at_toggle, WHITE, size * 0.12);
            line(pen, "Hints", x + size * 0.5, at_toggle, size, INK);
            let state = if hints { "On" } else { "Off" };
            let wide = pen.width_of(state, size) + size * 0.8;
            let mark = [x + w - wide - size * 0.4, at_toggle[1] + h / 2.0 - size * 0.75, wide, size * 1.5];
            boxed(pen, mark, if hints { YELLOW } else { PAPER }, size * 0.1);
            line(pen, state, mark[0] + size * 0.4, at_toggle, size, INK);
            pen.spot(3, at_toggle);
        }
        if let (Some(at_hint @ [x, y, w, h]), Some((_, nudge, answer))) = (at.hint, hint) {
            boxed(pen, at_hint, YELLOW, size * 0.12);
            if opened == 0 {
                let wide = pen.width_of("HINT", size);
                line(pen, "HINT", x + (w - wide) / 2.0, at_hint, size, INK);
            } else {
                let said = if opened >= 2 { [nudge, answer] } else { [nudge, ""] };
                // The usual letters if the words fit the box, else smaller down to the smallest.
                let mut letters = size;
                let lines = loop {
                    let lines: Vec<Vec<String>> = said.iter().map(|s| wrap(pen, s, w - letters * 1.3, letters)).collect();
                    let high = lines.concat().len() as f32 * letters * 1.25 + letters * 0.3;
                    if high <= h - letters * 0.6 || letters <= SMALLEST * u {
                        break lines;
                    }
                    letters -= (size / 20.0).max(0.5);
                };
                let mut base = y + letters * 1.2;
                for paragraph in lines {
                    for words in paragraph.iter().filter(|l| !l.is_empty()) {
                        pen.text(words, x + letters * 0.5, base, letters, INK);
                        base += letters * 1.25;
                    }
                    base += letters * 0.3;
                }
            }
            pen.spot(4, at_hint);
        }
        for (at_line, words) in at.lines.iter().zip(words(sight)) {
            let [x, y, w, h] = *at_line;
            pen.fill(x, y, w, h, PAPER);
            let size = fit(&words, w - size * 0.4, size, u, LETTER);
            line(pen, &words, x + size * 0.2, *at_line, size, INK);
        }
    });
}

fn row(p: &mut P, left: &str, right: &str, class: &str) {
    p.el("div", &["row"], |p| {
        p.say("span", &[], left);
        p.say("b", &[class], right);
    });
}

/// Rows of three: a button and what it does.
fn keys(p: &mut P, keys: &[(&str, &str)]) {
    for three in keys.chunks(3) {
        p.el("div", &["keys"], |p| {
            for &(button, does) in three {
                p.el("div", &["key"], |p| {
                    p.say("kbd", &[], button);
                    p.say("span", &[], does);
                });
            }
        });
    }
}

pub fn moves(p: &mut P, card: &Card) {
    let six = card.pad == "six";
    p.el("div", &["cz"], |p| {
        p.say("h3", &[], if six { "Six-button pad" } else { "Three-button pad" });
        keys(p, &card.buttons.iter().map(|b| (b.button, b.does)).collect::<Vec<_>>());
        if six {
            keys(p, &card.items.iter().map(|i| (i.r#use.as_str(), i.name)).collect::<Vec<_>>());
        } else {
            let names: Vec<&str> = card.items.iter().map(|i| i.name).collect();
            let how = card.items.first().map_or("", |i| &i.r#use);
            p.say("div", &["note"], &format!("Items ({}): {how}.", names.join(", ")));
        }
        p.say("h3", &[], "Moves and their cost in health");
        for m in all_moves(card.attack, six) {
            let cost = if m.cost == 0 { "free".to_string() } else { format!("-{}", share(m.cost)) };
            let taken = match (m.on_solid, m.when) {
                (true, _) => "free*".to_string(),
                (false, "") => cost,
                (false, when) => format!("{cost} {when}"),
            };
            row(p, &format!("{}: {}", m.does, m.press), &taken, when(m.cost != 0, "cost"));
        }
        p.say("div", &["note"], "* Costs health on solid things: drums, the cage.");
    });
}

pub fn health(p: &mut P, card: &Card) {
    p.el("div", &["cz"], |p| {
        if !card.playing {
            p.say("h3", &[], "Health");
            p.say("div", &["note"], "Start a game to see your health, continues and items.");
            return;
        }
        let percent = (f64::from(card.health) / f64::from(card.full.max(1)) * 100.0).round();
        row(p, "Health", &format!("{percent}%"), "");
        p.el("div", &["bar"], |p| {
            p.sized("i", &[when(percent <= 20.0, "low")], Own::percent(percent as f32), |_| {});
        });
        row(p, "Continues", &card.continues.to_string(), "");
        p.say("h3", &[], "What takes health");
        for (what, cost) in COSTS {
            let (sign, class) = if cost < 0 { ("+", "gain") } else { ("-", "cost") };
            row(p, what, &format!("{sign}{}", share(cost)), class);
        }
        p.say("div", &["note"], "Measured on the first page, without Tweaks.");
    });
}
