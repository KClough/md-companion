// SPDX-License-Identifier: GPL-3.0-only
//! The Battle page. While a battle is fought: who moves when along the top, the field with every unit on it, and beside it
//! the unit whose turn it is and what matters now. With no battle on, the battles fought so far.

use super::style::{ago, bar, button, figures, hp_bar, span, Sight, P};
use super::{Ask, Laid};
use crate::art::{Art, SPELL_ICONS};
use crate::companion::LiveBattle;
use crate::decode::{Area, Unit};
use crate::forecast::{Forecast, Strike, TERRAIN_NAMES};
use crate::model::Fought;
use crate::portraits::member_portrait;
use crate::ram::BLOCK_PIXELS;
use crate::romdata::{battle_name, class_name};
use mdpages::map::UNSEEN;
use mdpages::ui::{when, Colour, Gesture, Pen, PictureId};
use mdpages::Act;
use std::cell::RefCell;

const SIDE: f32 = BLOCK_PIXELS as f32;
/// The greatest side of a square in layout units: as the page chooses it, and pinched.
const LARGE: f32 = 11.0;
const LARGEST: f32 = 16.0;
/// Where a foe can strike, and where none can.
const RISKY: Colour = [0xff, 0x6a, 0x50, 255];
const SAFE: Colour = [0x82, 0xc8, 0xff, 255];
const WHITE: Colour = [255; 4];
const BLACK: Colour = [0, 0, 0, 255];
const YELLOW: Colour = [0xff, 0xd8, 0x4a, 255];
/// The ground in the order of `TERRAIN_NAMES`, until there is a picture of the field.
const GROUND: [Colour; 9] = [
    [0x40, 0x56, 0x6b, 255],
    [0x6f, 0x7d, 0x45, 255],
    [0x8a, 0x7a, 0x55, 255],
    [0x5d, 0x7a, 0x45, 255],
    [0x35, 0x56, 0x3a, 255],
    [0x6e, 0x5f, 0x45, 255],
    [0x9a, 0x86, 0x57, 255],
    [0x4a, 0x61, 0x78, 255],
    [0x2f, 0x55, 0x72, 255],
];

fn name_of(s: &Sight, u: &Unit) -> String {
    if u.is_enemy() { s.c.names.enemy(u.kind) } else { s.member(u.combatant) }
}

/// Each unit still to move this round and how many turns until it does: 0 moving now, 1 next.
fn turns_until(b: &LiveBattle) -> Vec<(i32, i32)> {
    let mut out: Vec<(i32, i32)> = Vec::new();
    if b.order_known {
        for turn in b.order.iter().filter(|t| !t.done && !t.fallen) {
            if !out.iter().any(|(c, _)| *c == turn.combatant) {
                out.push((turn.combatant, out.len() as i32 + b.turn.is_none() as i32));
            }
        }
    }
    out
}

fn turn_words(b: &LiveBattle, combatant: i32) -> String {
    if !b.order_known {
        return String::new();
    }
    match turns_until(b).iter().find(|(c, _)| *c == combatant) {
        None => "Has moved".into(),
        Some((_, 0)) => "Moving now".into(),
        Some((_, 1)) => "Moves next".into(),
        Some((_, n)) => format!("Moves in {n}"),
    }
}

/// What a hit leaves, in words and the least of it, and how sure the unit is to fall.
#[derive(Clone, Copy, PartialEq)]
enum Falls {
    Sure,
    Maybe,
    No,
}

fn outcome(hit: [i32; 2], hp: i32) -> (String, i32, Falls) {
    let left = [(hp - hit[1]).max(0), (hp - hit[0]).max(0)];
    let falls = if left[1] == 0 { Falls::Sure } else if left[0] == 0 { Falls::Maybe } else { Falls::No };
    (if falls == Falls::Sure { "Falls".into() } else { span(left) }, left[0], falls)
}

/// The part of the field that is shown, in squares.
#[derive(Clone, Copy, Debug, PartialEq)]
struct Part {
    x: i32,
    y: i32,
    w: i32,
    h: i32,
}

/// What of the field is shown: by itself every unit and where the moving one can go, or as it was dragged.
#[derive(Default)]
pub struct Field {
    state: RefCell<FieldState>,
}

#[derive(Default)]
struct FieldState {
    part: Option<Part>,
    /// Screen pixels to one of the field, and where its corner is.
    zoom: f32,
    at: [f32; 2],
    by_hand: bool,
    room: [f32; 2],
    unit: f32,
}

impl Field {
    pub fn reset(&self) {
        *self.state.borrow_mut() = FieldState::default();
    }

    pub fn by_hand(&self) -> bool {
        self.state.borrow().by_hand
    }

    pub fn moved(&self, g: Gesture) {
        let s = &mut *self.state.borrow_mut();
        let zoom = (s.zoom * g.zoom).clamp(0.3, (LARGEST * s.unit / SIDE).max(0.3));
        s.at = [0, 1].map(|i| g.at[i] - (g.at[i] - s.at[i]) / s.zoom * zoom + g.by[i]);
        (s.zoom, s.by_hand) = (zoom, true);
    }

    /// The square at a point of the drawing.
    pub fn square(&self, at: [f32; 2]) -> (i32, i32) {
        let s = self.state.borrow();
        let [x, y] = [0, 1].map(|i| ((at[i] - s.at[i]) / (SIDE * s.zoom)).floor() as i32);
        (x, y)
    }

    /// Settles what is shown in this room. Returns a square's side and the place of the field's corner, in whole pixels.
    fn lay(&self, b: &LiveBattle, room: [f32; 2], unit: f32) -> (f32, f32, f32) {
        let s = &mut *self.state.borrow_mut();
        (s.room, s.unit) = (room, unit);
        let whole = [b.area.width as f32 * SIDE, b.area.height as f32 * SIDE];
        if s.by_hand {
            // Some of the field stays in view.
            for i in 0..2 {
                let keep = 48f32.min(whole[i] * s.zoom / 2.0).min(room[i] / 2.0);
                s.at[i] = s.at[i].max(keep - whole[i] * s.zoom).min(room[i] - keep);
            }
        } else {
            let part = action(b, s.part);
            s.part = Some(part);
            let fit = (room[0] / (part.w as f32 * SIDE)).min(room[1] / (part.h as f32 * SIDE));
            s.zoom = fit.min(LARGE * unit / SIDE).max(0.05);
            let place = |i: usize, from: i32, long: i32| {
                let size = whole[i] * s.zoom;
                let at = room[i] / 2.0 - (from as f32 + long as f32 / 2.0) * SIDE * s.zoom;
                // Never past the field's edge, unless all of it is smaller than the room.
                if size <= room[i] { (room[i] - size) / 2.0 } else { at.max(room[i] - size).min(0.0) }
            };
            s.at = [place(0, part.x, part.w), place(1, part.y, part.h)];
        }
        ((SIDE * s.zoom).round().max(4.0), s.at[0].round(), s.at[1].round())
    }
}

/// Every living unit, the cursor and where the moving unit can go, with a square to spare. What is shown now stays while
/// everything is inside it and it is not much too large.
fn action(b: &LiveBattle, was: Option<Part>) -> Part {
    let Area { width, height, .. } = b.area;
    let units = b.living().map(|u| (u.x, u.y));
    let cursor = b.cursor.map(|c| ((c.x + 0.5).floor() as i32, (c.y + 0.5).floor() as i32));
    let reach = b.more.reach.iter().flatten().enumerate().filter(|(_, r)| **r != 0).map(|(i, _)| (i as i32 % width, i as i32 / width));
    let inside = |&(x, y): &(i32, i32)| (0..width).contains(&x) && (0..height).contains(&y);
    let points: Vec<(i32, i32)> = units.chain(cursor).chain(reach).filter(inside).collect();
    let (Some(x0), Some(y0)) = (points.iter().map(|p| p.0).min(), points.iter().map(|p| p.1).min()) else {
        return Part { x: 0, y: 0, w: width, h: height };
    };
    let x1 = points.iter().map(|p| p.0).max().unwrap_or(0);
    let y1 = points.iter().map(|p| p.1).max().unwrap_or(0);
    let (x, y) = ((x0 - 1).max(0), (y0 - 1).max(0));
    let new = Part { x, y, w: (x1 + 2).min(width) - x, h: (y1 + 2).min(height) - y };
    let holds = |was: &Part| {
        was.x <= new.x && was.y <= new.y && was.x + was.w >= new.x + new.w && was.y + was.h >= new.y + new.h
            && (was.w * was.h) as f32 <= (new.w * new.h) as f32 * 1.6
    };
    was.filter(holds).unwrap_or(new)
}

/// A number in white with a black edge.
fn number(pen: &mut Pen, n: i32, x: f32, top: f32, size: f32) {
    let (words, base) = (n.to_string(), top + size * 0.8);
    let edge = (size / 10.0).round().max(1.0);
    for (dx, dy) in [(-1.0, -1.0), (1.0, -1.0), (-1.0, 1.0), (1.0, 1.0), (0.0, -1.0), (0.0, 1.0), (-1.0, 0.0), (1.0, 0.0)] {
        pen.text(&words, x + dx * edge, base + dy * edge, size, BLACK);
    }
    pen.text(&words, x, base, size, WHITE);
}

fn draw_field(pen: &mut Pen, field: &Field, b: &LiveBattle, laid: &Laid, picked: Option<i32>, unit: f32, sprites: &[Option<PictureId>]) {
    let (s, ox, oy) = field.lay(b, [pen.width, pen.height], unit);
    let Area { width, height, .. } = b.area;
    pen.fill(0.0, 0.0, pen.width, pen.height, UNSEEN);
    let place = |x: f32, y: f32| (ox + x * s, oy + y * s);
    let squares = || (0..width * height).map(move |i| (i as usize, (i % width) as f32, (i / width) as f32));
    match laid.land.as_ref().filter(|_| laid.shown == Some(b.index)) {
        Some(land) => pen.land(land, None, [ox, oy, width as f32 * s, height as f32 * s], UNSEEN),
        None => {
            for (i, x, y) in squares() {
                let colour = b.terrain.get(i).and_then(|&t| GROUND.get(t as usize)).copied().unwrap_or(UNSEEN);
                let (x, y) = place(x, y);
                pen.fill(x, y, s, s, colour);
            }
        }
    }
    let line = (s / 24.0).round().max(1.0);
    if let Some(reach) = &b.more.reach {
        let danger = |i: usize| b.more.danger.as_ref().is_some_and(|d| d[i] == 1);
        let kind = |i: usize| (reach[i] == 1).then(|| danger(i));
        for (i, x, y) in squares() {
            let Some(risky) = kind(i) else { continue };
            let (px, py) = place(x, y);
            let edge = if risky { RISKY } else { SAFE };
            pen.fill(px, py, s, s, if risky { [255, 60, 30, 87] } else { [70, 150, 255, 97] });
            // A line where the area ends.
            let (w, t) = (width as usize, line * 2.0);
            let other = |on: bool, i: usize| !on || kind(i) != Some(risky);
            for (ends, [x, y, w, h]) in [
                (other(y > 0.0, i.wrapping_sub(w)), [px, py, s, t]),
                (other(y as i32 + 1 < height, i + w), [px, py + s - t, s, t]),
                (other(x > 0.0, i.wrapping_sub(1)), [px, py, t, s]),
                (other(x as i32 + 1 < width, i + 1), [px + s - t, py, t, s]),
            ] {
                if ends {
                    pen.fill(x, y, w, h, edge);
                }
            }
        }
    }
    let order = turns_until(b);
    let stand = |u: &Unit| b.more.stand.filter(|_| Some(u.combatant) == b.turn).map_or((u.x as f32, u.y as f32), |p| (p.x as f32, p.y as f32));
    // The unit whose turn it is goes on top: it may be walking through another.
    let mut units: Vec<(usize, &Unit)> = b.units.iter().enumerate().filter(|(_, u)| u.hp > 0).collect();
    units.sort_by_key(|(_, u)| Some(u.combatant) == b.turn);
    for (i, u) in units {
        let (x, y) = stand(u);
        let (x, y) = place(x, y);
        pen.fill(x, y, s, s, if u.is_enemy() { [225, 60, 20, 153] } else { [20, 90, 235, 153] });
        if let Some(sprite) = sprites[i] {
            pen.picture(sprite, x, y - (s / 12.0).round(), s, s);
        }
        let high = (s / 9.0).round().max(3.0);
        pen.fill(x, y + s - high, s, high, BLACK);
        let share = if u.hp_max > 0 { u.hp as f32 / u.hp_max as f32 } else { 0.0 };
        let tone = if share <= 0.25 { [0xff, 0x5a, 0x4a, 255] } else if share <= 0.5 { [0xee, 0xcc, 0x44, 255] } else { [0x56, 0xd3, 0x64, 255] };
        pen.fill(x + 1.0, y + s - high + 1.0, ((s - 2.0) * share).round().max(1.0), high - 2.0, tone);
        if let Some((_, n)) = order.iter().find(|(c, n)| *c == u.combatant && *n > 0) {
            number(pen, *n, x + 2.0, y + 1.0, ((s / 20.0).round() * 10.0).max(30.0));
        }
    }
    let mut frame = |(x, y): (f32, f32), colour: Colour, thick: f32| {
        let (x, y) = place(x, y);
        pen.edge(x, y, s, s, thick, colour);
    };
    let living = |c: Option<i32>| c.and_then(|c| b.unit(c)).filter(|u| u.hp > 0);
    if let Some(me) = living(b.turn) {
        frame(stand(me), YELLOW, line * 2.0);
    }
    if let Some(u) = living(picked) {
        frame((u.x as f32, u.y as f32), WHITE, line * 2.0);
    }
    if let Some(c) = b.cursor.filter(|_| b.acting.starts_with("target")) {
        frame((c.x as f32, c.y as f32), WHITE, line * 3.0);
    }
}

/// Picture, name, class and level, hit points; `full` adds magic points and the figures that decide a fight.
fn unit_card(p: &mut P, s: &Sight, b: &LiveBattle, u: &Unit, full: bool) {
    p.el("div", &["row"], |p| {
        if u.is_enemy() {
            s.art(p, Art::Sprite(u.sprite), 12.0);
        } else {
            s.art(p, Art::Portrait(member_portrait(u.combatant, u.kind)), 17.0);
        }
        p.el("div", &["grow id"], |p| {
            p.say("div", &["t5 cut", if u.is_enemy() { "foe" } else { "gold" }], &name_of(s, u));
            if !u.is_enemy() {
                p.say("div", &[], &format!("{} {}", class_name(u.kind), u.level));
            } else if u.level > 0 {
                p.say("div", &[], &format!("Level {}", u.level));
            }
            p.say("div", &["cut"], &format!("HP {}/{}", u.hp, u.hp_max));
            hp_bar(p, u.hp, u.hp_max, None);
        });
    });
    let ill = u.condition.words();
    if !ill.is_empty() {
        p.say("div", &["foe cut"], &ill);
    } else if Some(u.combatant) != b.turn {
        p.say("div", &["cut"], &turn_words(b, u.combatant));
    }
    if full {
        if u.mp_max > 0 {
            p.el("div", &["row"], |p| {
                p.say("span", &[], &format!("MP {}/{}", u.mp, u.mp_max));
                p.el("div", &["grow"], |p| bar(p, u.mp, u.mp_max, "mp"));
            });
        }
        let figure = |name, value: String| (name, value, "");
        figures(
            p,
            &[
                figure("ATT", u.attack.to_string()),
                figure("DEF", u.defence.to_string()),
                figure("AGI", u.agility.to_string()),
                figure("MOV", u.r#move.to_string()),
                figure("RNG", span(u.attack_reach)),
            ],
        );
    }
}

/// What an attack, a spell or an item would do, in figures to read at a glance.
fn forecast_card(p: &mut P, s: &Sight, b: &LiveBattle, f: &Forecast) {
    let (Some(to), Some(from)) = (b.unit(f.target), b.unit(f.attacker)) else { return };
    let what = f.what.map(|w| if f.kind == "spell" { format!("{} {}", s.c.names.spell(w.index), w.level) } else { s.c.names.item(w.index) });
    p.el("div", &["row"], |p| {
        s.art(p, Art::Sprite(to.sprite), 9.0);
        p.say("span", &["t5 cut grow", when(to.is_enemy(), "foe")], &name_of(s, to));
    });
    let points = |p: &mut P, left: &str, tone: &str, note: &str| {
        p.el("div", &["row"], |p| {
            p.say("span", &["t7"], &to.hp.to_string());
            super::style::arrow(p, "");
            p.say("span", &["t7", tone], left);
            p.say("span", &["push", tone], note);
        });
    };
    if let Some(heal) = f.heal {
        points(p, &(to.hp + heal).to_string(), "good", &format!("of {} HP", to.hp_max));
        hp_bar(p, to.hp + heal, to.hp_max, None);
        p.say("div", &[], what.as_deref().unwrap_or(""));
        return p.say("div", &[], &if heal > 0 { format!("Heals {heal}") } else { "Already at full health".into() });
    }
    let Some(hit) = f.hit else {
        p.say("div", &[], &format!("HP {}/{}", to.hp, to.hp_max));
        hp_bar(p, to.hp, to.hp_max, None);
        p.say("div", &[], what.as_deref().unwrap_or(""));
        return p.say("div", &[], "Does no damage");
    };
    let (words, left, falls) = outcome(hit, to.hp);
    let (tone, note) = match falls {
        Falls::Sure => ("good", ""),
        Falls::Maybe => ("gold", "May fall"),
        Falls::No => ("", "HP"),
    };
    points(p, &words, tone, note);
    hp_bar(p, to.hp, to.hp_max, Some(left));
    if let Some(what) = &what {
        p.say("div", &["cut"], what);
    }
    p.el("div", &[], |p| {
        p.text("Hits for ");
        p.say("b", &["gold"], &span(hit));
    });
    let chances = [("CRITICAL", f.critical.map_or(0, |c| c.one)), ("TWICE", f.double), ("MISS", f.dodge)];
    let chances: Vec<_> = chances.iter().filter(|(_, one)| *one > 0).map(|(name, one)| (*name, format!("1/{one}"), "")).collect();
    figures(p, &chances);
    if f.kind != "attack" {
        return;
    }
    match f.back {
        Some(back) => {
            let falls = outcome(back, from.hp).2 != Falls::No;
            let more = if falls { ", may fall" } else { "" };
            p.say("div", &[when(falls, "bad")], &format!("Hits back 1/{}: {}{more}", f.counter, span(back)));
        }
        None => p.say("div", &["good"], "Cannot hit back"),
    }
    let strike = b.more.strikes.iter().flatten().find(|q| q.combatant == f.target);
    for c in strike.iter().flat_map(|q| &q.casts) {
        p.el("div", &["row"], |p| {
            s.art(p, Art::Icon(SPELL_ICONS + c.index), 6.0);
            p.say("span", &["cut grow"], &format!("{} {}", s.c.names.spell(c.index), c.level));
            p.say("b", &["gold"], &span(c.hit));
        });
    }
}

/// How the battle is won and lost, and what the colours on the field say.
fn goal(p: &mut P, s: &Sight, b: &LiveBattle) {
    let boss = b.leader.and_then(|c| b.unit(c)).map_or("all foes".into(), |u| name_of(s, u));
    p.el("div", &[], |p| {
        p.say("span", &[], "Win: ");
        p.say("span", &["gold"], &format!("defeat {boss}"));
    });
    p.el("div", &[], |p| {
        p.say("span", &[], "Lose: ");
        p.text(&format!("{} falls", s.member(0)));
    });
    if b.more.reach.is_some() {
        for (key, words) in [("risky", "A foe can strike"), ("safe", "Out of their reach")] {
            p.el("div", &["row"], |p| {
                p.el("div", &["key", key], |_| {});
                p.text(words);
            });
        }
    }
}

/// How many plain attacks a foe stands.
fn blows(hit: [i32; 2], hp: i32) -> (String, Falls) {
    let needs = |hit: i32| (hp + hit.max(1) - 1) / hit.max(1);
    match outcome(hit, hp).2 {
        Falls::Sure => ("Falls".into(), Falls::Sure),
        Falls::Maybe => ("May fall".into(), Falls::Maybe),
        Falls::No => (format!("{} hits", span([needs(hit[1]), needs(hit[0])])), Falls::No),
    }
}

/// The foes the member can strike this turn, those already in reach first, then the surest to fall.
fn strikes(p: &mut P, s: &Sight, b: &LiveBattle) {
    let Some(all) = &b.more.strikes else { return };
    let row = |q: &Strike| {
        let (u, f) = (b.unit(q.combatant)?, b.more.attacks.as_ref()?.get(&q.combatant)?);
        let own = f.hit?;
        // The stronger of the weapon and the best spell.
        let cast = q.casts.first().copied().filter(|c| !q.blow || c.hit[1] > own[1]);
        Some((q.here, u, cast, cast.map_or(own, |c| c.hit), f.back.filter(|_| cast.is_none())))
    };
    let mut rows: Vec<_> = all.iter().filter_map(row).collect();
    if rows.is_empty() {
        return p.say("div", &[], "No foe in reach");
    }
    rows.sort_by(|a, b| {
        let share = |r: &(bool, &Unit, _, [i32; 2], _)| r.1.hp as f32 / r.3[1] as f32;
        b.0.cmp(&a.0).then(share(a).total_cmp(&share(b)))
    });
    p.say("div", &["gold"], "You can strike");
    for (here, u, cast, hit, back) in rows {
        let (words, falls) = blows(hit, u.hp);
        p.button(&["card strike", when(here, "on")], Act::Do(Ask::Unit(u.combatant)), |p| {
            s.art(p, Art::Sprite(u.sprite), 9.0);
            p.el("div", &["grow"], |p| {
                p.el("div", &["row"], |p| {
                    if let Some(cast) = cast {
                        s.art(p, Art::Icon(SPELL_ICONS + cast.index), 5.0);
                    }
                    p.say("b", &["gold"], &span(hit));
                    p.say("span", &["push"], &format!("HP {}", u.hp));
                });
                p.el("div", &["row"], |p| {
                    p.say("span", &[when(falls != Falls::No, "good")], &words);
                    if let Some(back) = back.filter(|_| falls != Falls::Sure) {
                        p.say("span", &["push bad"], &format!("back {}", back[1]));
                    }
                });
            });
        });
    }
}

/// Who can strike the member where it stands: the most all of them take together, and what each takes, a spell beside its
/// own sign.
fn threats(p: &mut P, s: &Sight, b: &LiveBattle, me: &Unit) {
    let Some(all) = &b.more.threats else { return };
    if all.is_empty() {
        return p.say("div", &["good"], "No foe can strike here");
    }
    let most = all.iter().map(|t| {
        let magic = t.spell.filter(|m| m.hit[1] >= t.hit.map_or(0, |h| h[1]));
        (t.combatant, magic, magic.map(|m| m.hit).or(t.hit).unwrap_or_default())
    });
    let worst: i32 = most.clone().map(|t| t.2[1]).sum();
    p.say("div", &["bad"], &format!("Harm here: {worst}/{}", me.hp));
    p.el("div", &["chips"], |p| {
        for (combatant, magic, hit) in most {
            p.el("div", &["chip"], |p| {
                p.el("div", &["row"], |p| {
                    if let Some(u) = b.unit(combatant) {
                        s.art(p, Art::Sprite(u.sprite), 9.0);
                    }
                    if let Some(magic) = magic {
                        s.art(p, Art::Icon(SPELL_ICONS + magic.index), 6.0);
                    }
                });
                p.say("span", &[], &span(hit));
            });
        }
    });
}

/// The units still to move, the next first, as many as fit.
fn turns<'a>(p: &mut P<'a>, s: &Sight<'a>, b: &'a LiveBattle, picked: Option<i32>) {
    let order = turns_until(b);
    if order.is_empty() {
        let words = if b.foes_left() > 0 { "The order comes when the round begins." } else { "The battle is won." };
        return p.el("div", &["turns row"], |p| p.text(words));
    }
    let u = s.room.unit;
    let picture = |c: i32| b.unit(c).and_then(|u| s.room.picture(&Art::Sprite(u.sprite).name()));
    let all: Vec<_> = order.iter().filter_map(|&(c, n)| Some((b.unit(c)?, n, picture(c)))).collect();
    p.board(&["turns"], order.iter().map(|(c, _)| Act::Do(Ask::Unit(*c))), move |pen| {
        let (wide, gap) = ((u * 11.5).round(), (u * 1.0).round());
        let k = (u * 9.0 / SIDE).floor().max(1.0);
        for (i, (unit, n, picture)) in all.iter().enumerate() {
            let x = i as f32 * (wide + gap);
            if x + wide > pen.width {
                break;
            }
            pen.fill(x, 0.0, wide, pen.height, if unit.is_enemy() { [0xa2, 0x38, 0x1a, 255] } else { [0x15, 0x53, 0xb5, 255] });
            if let Some(picture) = picture {
                pen.picture(*picture, (x + (wide - SIDE * k) / 2.0).round(), (u * 0.5).round(), SIDE * k, SIDE * k);
            }
            let (high, inner) = ((u * 1.5).round(), wide - u);
            let share = unit.hp as f32 / unit.hp_max.max(1) as f32;
            let tone = if share <= 0.25 { [0xff, 0x8b, 0x82, 255] } else if share <= 0.5 { [0xee, 0xcc, 0x44, 255] } else { [0x56, 0xd3, 0x64, 255] };
            pen.fill(x + u / 2.0, pen.height - high - u / 2.0, inner, high, BLACK);
            pen.fill(x + u / 2.0 + 1.0, pen.height - high - u / 2.0 + 1.0, ((inner - 2.0) * share).round(), high - 2.0, tone);
            if *n > 0 {
                number(pen, *n, x + u * 0.6, u * 0.3, pen.size);
            } else {
                pen.edge(x, 0.0, wide, pen.height, (u * 0.4).round().max(2.0), YELLOW);
            }
            if picked == Some(unit.combatant) {
                pen.edge(x, 0.0, wide, pen.height, (u * 0.4).round().max(2.0), WHITE);
            }
            pen.spot(i, [x, 0.0, wide, pen.height]);
        }
    });
}

fn ground(p: &mut P, b: &LiveBattle, (x, y): (i32, i32)) {
    let i = (y * b.area.width + x) as usize;
    let Some(name) = b.terrain.get(i).filter(|t| **t >= 0).map(|&t| TERRAIN_NAMES.get(t as usize).copied().unwrap_or("Ground")) else { return };
    let land = b.more.land.as_ref().and_then(|l| l.get(i)).copied().unwrap_or(-1);
    p.el("div", &["row"], |p| {
        p.say("span", &[], name);
        match land {
            0 => p.say("span", &["push"], "no cover"),
            1.. => p.say("span", &["push"], &format!("-{land}%")),
            _ => {}
        }
    });
}

pub fn battle<'a>(p: &mut P<'a>, s: Sight<'a>) {
    let Some(b) = &s.live().battle else { return past(p, &s) };
    let pages = s.pages;
    let me = b.turn.and_then(|c| b.unit(c));
    let picked = pages.picked_unit.and_then(|c| b.unit(c));
    turns(p, &s, b, pages.picked_unit);
    p.el("div", &["fight"], |p| {
        p.el("div", &["field"], |p| {
            let sprites: Vec<_> = b.units.iter().map(|u| s.room.picture(&Art::Sprite(u.sprite).name())).collect();
            let unit = s.room.unit;
            p.grip(&[], Act::Do(Ask::Field), move |pen| draw_field(pen, &pages.field, b, &pages.ground, pages.picked_unit, unit, &sprites));
            if pages.field.by_hand() {
                button(p, &[], Ask::Follow, "Follow");
            }
        });
        p.el("div", &["side"], |p| {
            let attack = |u: &Unit| b.more.attacks.as_ref().and_then(|a| a.get(&u.combatant));
            let wanted = b.more.forecast.as_ref().or(picked.and_then(attack));
            let mine = picked.is_some() && picked == me;
            let other = picked.filter(|_| !mine);
            let some = |n: Option<usize>| n.is_some_and(|n| n > 0);
            let busy = some(b.more.strikes.as_ref().map(Vec::len)) || some(b.more.threats.as_ref().map(Vec::len));
            // The second card gets the room while it holds more than the goal.
            let full = wanted.is_none() && other.is_none() && (mine || !busy);
            p.el("div", &["card"], |p| match me {
                Some(me) => unit_card(p, &s, b, me, full),
                None => p.say("div", &[], "Between turns"),
            });
            p.el("div", &["card what"], |p| {
                if let Some(f) = wanted {
                    return forecast_card(p, &s, b, f);
                }
                if let Some(other) = other {
                    return unit_card(p, &s, b, other, true);
                }
                if let Some(me) = me.filter(|_| !full) {
                    threats(p, &s, b, me);
                }
                if let Some(at) = b.more.stand.map(|p| (p.x, p.y)).or(me.map(|u| (u.x, u.y))) {
                    ground(p, b, at);
                }
                if !full {
                    strikes(p, &s, b);
                }
                goal(p, &s, b);
            });
        });
    });
}

fn past(p: &mut P, s: &Sight) {
    if s.model().battles.is_empty() || !s.c.playing {
        return p.say("p", &[], "When a battle begins, the field, the turn order and what each attack would do show here.");
    }
    p.say("div", &["t5 gold"], "Battles fought");
    p.el("div", &["scroll"], |p| {
        p.el("div", &["list"], |p| s.model().battles.iter().rev().for_each(|b| p.el("div", &["card"], |p| fought(p, s, b))));
    });
}

fn fought(p: &mut P, s: &Sight, b: &Fought) {
    let (result, tone) = match b.result.as_str() {
        "won" => ("Won", "good"),
        "lost" => ("Lost", "bad"),
        "retreated" => ("Left", ""),
        "in progress" | "interrupted" => ("Not finished", ""),
        _ => ("Ended", ""),
    };
    p.el("div", &["row"], |p| {
        p.say("span", &["cut grow"], &battle_name(b.battle));
        p.say("span", &[tone], result);
    });
    let count = |n: usize, one: &str| (n > 0).then(|| format!("{n} {one}{}", if n == 1 { "" } else { "s" }));
    let more: Vec<String> = [
        count(b.rounds as usize, "round"),
        count(b.beaten, "foe").map(|w| w + " beaten"),
        (!b.fell.is_empty()).then(|| format!("{} of yours fell", b.fell.len())),
        count(b.level_ups.len(), "level").map(|w| w + " gained"),
        (b.gold > 0).then(|| format!("{} gold", b.gold)),
    ]
    .into_iter()
    .flatten()
    .collect();
    p.el("div", &["row"], |p| {
        p.say("span", &["cut grow"], &if more.is_empty() { "Nothing noted".into() } else { more.join(", ") });
        if let Some(at) = b.ended.or(b.started) {
            p.say("span", &[], &ago(s.c.now(), at));
        }
    });
    if !b.level_ups.is_empty() {
        let ups: Vec<String> = b.level_ups.iter().map(|&(m, level)| format!("{} {level}", s.member(m))).collect();
        p.say("div", &["gold cut"], &format!("Level up: {}", ups.join(", ")));
    }
}
