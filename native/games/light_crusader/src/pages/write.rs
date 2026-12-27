// SPDX-License-Identifier: GPL-3.0-only
//! The pages of figures and words: what David has, the next goal with this room's puzzle, and the mixes of elements.

use super::P;
use crate::compare::MagicView;
use crate::status::StatusView;
use crate::story::{Spot, StoryView};
use crate::view::Guide;
use mdpages::ui::{Colour, Own};
use shared::writer::{Para, Writer, GAIN, GOLD, LOSS, SKY};

pub fn status(p: &mut P, v: &StatusView, goal: &str) {
    let casts = if v.spell_casts == 1 { "cast" } else { "casts" };
    let held: Vec<String> = v.items.iter().map(|i| if i.count > 1 { format!("{} x{}", i.name, i.count) } else { i.name.clone() }).collect();
    let lines = [
        format!("{} GP · Atk {} · Def {}", v.gold, v.attack, v.defence),
        format!("Gear: {} · {} · {}", v.sword, v.armour, v.gloves),
        if v.spell_mask == 0 { format!("Magic: {}", v.spell_name) } else { format!("Magic: {} ({} {casts})", v.spell_name, v.spell_casts) },
    ];
    p.el("div", &["lc lines"], |p| {
        p.say("div", &["place"], &if v.paused { format!("{} (Paused)", v.room_code) } else { v.room_code.clone() });
        if !goal.is_empty() {
            p.say("div", &["gold"], goal);
        }
        p.el("div", &["life"], |p| {
            p.say("span", &[], "Life");
            let full = if v.hp_max > 0 { (100.0 * v.hp as f32 / v.hp_max as f32).round() } else { 0.0 };
            p.el("div", &["meter"], |p| p.sized("div", &[], Own::percent(full), |_| {}));
            p.say("span", &[], &format!("{} / {}", v.hp, v.hp_max));
        });
        lines.iter().for_each(|words| p.say("div", &[], words));
        p.el("div", &["four"], |p| {
            for (name, uses) in v.element_names.iter().zip(v.elements) {
                p.el("div", &["stat"], |p| {
                    p.say("span", &[], name);
                    p.say("span", &["gold"], &uses.to_string());
                });
            }
        });
        let held = if held.is_empty() { "none".into() } else { held.join(", ") };
        p.say("div", &[], &format!("Items ({}): {held}", v.item_count));
    });
}

const BLACK: Colour = [0, 0, 0, 255];
const WHITE: Colour = [255; 4];
const STONE: Colour = [0x33, 0x3d, 0x52, 255];

/// The things of a puzzle where they stand in the room, each with its number or mark.
fn draw_spots(p: &mut Writer, spots: &[Spot], top: f32, height: f32) {
    let ends = |f: fn(&Spot) -> f32| spots.iter().map(f).fold((f32::MAX, f32::MIN), |(a, b), n| (a.min(n), b.max(n)));
    // In stones, which are 32 apart in the room's own measure.
    let (left, right) = ends(|s| (s.x - s.y) as f32 / 32.0);
    let (high, low) = ends(|s| (s.x + s.y) as f32 / 64.0);
    let body = p.body();
    // Half a stone's width: as wide as its words need, or as a full grid whose stones touch.
    let longest = spots.iter().map(|s| p.measure(&s.label)).fold(0.0, f32::max);
    let words = longest / 2.0 + body * 0.8;
    let some = |n: f32| if n == 0.0 { 1.0 } else { n };
    let step = ((height - words) / some(low - high)).min((p.width() - 2.0 * words) / some(right - left)).min(body * 2.6);
    let stone = words.max(step.min(height / (low - high + 1.0)));
    for s in spots {
        let x = p.width() / 2.0 + ((s.x - s.y) as f32 / 32.0 - (left + right) / 2.0) * step;
        let y = top + height / 2.0 + ((s.x + s.y) as f32 / 64.0 - (high + low) / 2.0) * step;
        let r = stone * 0.92;
        let plain = s.label.is_empty() || s.label == "X";
        if !p.trial {
            p.pen.polygon(&[[x, y - r / 2.0], [x + r, y], [x, y + r / 2.0], [x - r, y]], if plain { STONE } else { GOLD });
        }
        let long = p.measure(&s.label);
        p.text(&s.label, x - long / 2.0, y - body * 0.35, Some(if plain { WHITE } else { BLACK }));
    }
}

/// The next goal with its how, and the puzzle of this room. False when something found no room; `less` leaves out the
/// detours (1), and what to do at the goal while an answer stands here (2).
pub fn goals(p: &mut Writer, v: &StoryView, guide: Guide, less: i32) -> bool {
    let body = p.body();
    let foot = p.height() - body * 1.1;
    let inside = Para { x: body * 0.7, floor: Some(foot), ..Para::default() };
    let gold = Para { colour: Some(GOLD), ..Para::default() };
    let coloured = |colour| Para { colour: Some(colour), ..inside };
    let mut whole = true;
    p.para(&if v.part.is_empty() { "Next".into() } else { format!("Next, {} done", v.part) }, gold);
    p.heading(v.aim);
    p.gap(0.2);
    if guide.how {
        if !v.way.is_empty() {
            whole &= p.para(&v.way, coloured(SKY));
        }
        if less < 2 || v.help.is_none() || !guide.answer {
            for line in &v.how {
                whole &= p.para(line, inside);
            }
        }
    } else {
        whole &= p.para("Tap Show how for the way there and what to do.", inside);
    }
    if let Some(help) = &v.help {
        p.gap(0.4);
        p.para("This room", Para { floor: Some(foot), ..gold });
        // A hint is a help too: it waits for its tap like the rest.
        let hint = match (guide.how || guide.answer, help.answer.is_empty()) {
            (true, _) => &help.help,
            (false, false) => "A puzzle. Show how gives a hint, Show answer the answer.",
            (false, true) => "A puzzle. Show how gives a hint.",
        };
        whole &= p.para(hint, inside);
        if !help.answer.is_empty() && guide.answer {
            whole &= p.para(&help.answer, coloured(GAIN));
            if let Some(spots) = &help.spots {
                let room = foot - p.y - body * 0.4;
                if room < body * 4.0 {
                    whole = false;
                } else {
                    let height = room.min(body * 8.0);
                    draw_spots(p, spots, p.y + body * 0.2, height);
                    p.y += height + body * 0.4;
                }
            }
        } else if !help.answer.is_empty() && guide.how {
            whole &= p.para("Tap Show answer for the answer.", inside);
        }
    }
    if guide.how && less == 0 && !v.detours.is_empty() && p.y + p.line() * 2.4 < foot {
        p.gap(0.4);
        p.para("Worth a detour on this floor", gold);
        let _ = v.detours.iter().all(|detour| p.para(detour, inside));
    }
    let y = p.height() - body * 0.75;
    p.text(&format!("More life found: {} of 10", v.lives), 0.0, y, Some(GOLD));
    whole
}

/// Air, Fire, Earth and Water.
const ELEMENTS: [Colour; 4] = [[0x8f, 0xd0, 0xff, 255], [0xff, 0x8a, 0x6a, 255], [0xe0, 0xb0, 0x70, 255], [0x7a, 0xa8, 0xff, 255]];
const CHOSEN: Colour = [0x4f, 0x62, 0x88, 255];

/// The four elements held, and all fifteen mixes. False when it ran past the foot.
pub fn elements(p: &mut Writer, v: &MagicView, guide: Guide) -> bool {
    let body = p.body();
    let gap = body * 0.5;
    let held: Vec<String> = v.elements.iter().map(|e| format!("{} {}", e.name, e.uses)).collect();
    let long: f32 = held.iter().map(|words| p.measure(words)).sum();
    let between = gap.max((p.width() - long) / (held.len() - 1) as f32);
    let mut x = 0.0;
    for ((words, e), colour) in held.iter().zip(&v.elements).zip(ELEMENTS) {
        x = p.text(words, x, 0.0, Some(if e.uses > 0 { colour } else { LOSS })) + between;
    }
    p.y = p.line();

    let is_known = |mask: i32, tried: bool| tried || guide.spells || mask == v.chosen;
    let letters: Vec<String> = v.elements.iter().map(|e| e.name.chars().take(1).collect()).collect();
    let cell = letters.iter().map(|l| p.measure(l)).fold(0.0, f32::max) + body * 0.25;
    let names: Vec<&str> = v.mixes.iter().map(|m| if is_known(m.mask, m.tried) { &m.name } else { "not tried" }).collect();
    let name_at = cell * 4.0 + gap * 0.6;
    let does_at = name_at + names.iter().map(|n| p.measure(n)).fold(0.0, f32::max) + gap;
    let end = p.width() - gap * 0.3;
    p.text("Mix", 0.0, p.y, Some(GOLD));
    p.text(&format!("Your sword: {}", v.sword), does_at, p.y, Some(GOLD));
    p.right("Casts", end, p.y, Some(GOLD));
    p.y += p.line();
    let mut fits = true;
    let figures = p.measure("99");
    for (m, name) in v.mixes.iter().zip(names) {
        if m.mask == v.chosen {
            p.fill(0.0, p.y - body * 0.11, p.width(), p.line(), CHOSEN);
        }
        for (i, letter) in letters.iter().enumerate().filter(|(i, _)| m.mask & 1 << i != 0) {
            p.text(letter, cell * i as f32 + gap * 0.2, p.y, Some(ELEMENTS[i]));
        }
        p.text(name, name_at, p.y, None);
        if is_known(m.mask, m.tried) {
            fits &= p.text(&m.does, does_at, p.y, None) <= end - figures;
        }
        p.right(&m.casts.to_string(), end, p.y, Some(if m.casts > 0 { GAIN } else { LOSS }));
        p.y += p.line();
    }
    p.say("Life off a goblin from the front. One use of each element a cast.") && fits
}
