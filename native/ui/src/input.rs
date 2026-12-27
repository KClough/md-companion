// SPDX-License-Identifier: GPL-3.0-only
//! Touch, mouse wheel and controller input: hit testing, focus movement and scrolling.

use crate::page::NOTHING;
use crate::shape::Clip;
use std::collections::HashMap;

/// Something that can be pressed, and where it is on the screen.
#[derive(Clone, Copy, Debug)]
pub(crate) struct Target {
    /// Left, top, width and height.
    pub rect: [f32; 4],
    pub clip: Clip,
    pub action: u32,
    /// Index of the list it is in.
    pub area: Option<usize>,
    /// It handles drags and pinches itself.
    pub grip: bool,
}

/// What fingers or a wheel did to a draggable item since the last event, in screen pixels from the item's top left
/// corner.
#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Gesture {
    /// Midpoint of the fingers before the move; the content there moves with them.
    pub at: [f32; 2],
    /// How far the midpoint moved.
    pub by: [f32; 2],
    /// The factor to scale by.
    pub zoom: f32,
}

/// A tap on a draggable item.
#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Tap {
    /// Position in screen pixels from the item's top left corner.
    pub at: [f32; 2],
    /// How long the finger was down, in seconds.
    pub held: f64,
}

/// The result of lifting a finger.
#[derive(Clone, Copy, PartialEq, Debug)]
pub(crate) enum Lifted {
    Nothing,
    Pressed(u32),
    Tapped(u32, Tap),
    /// The finger moved this far, not on an item that handles drags itself.
    Swept([f32; 2]),
}

/// A list that may be longer than its visible area.
#[derive(Clone, Copy, Debug)]
pub(crate) struct Area {
    /// Left, top, right and bottom.
    pub rect: [f32; 4],
    pub style: u32,
    /// Index among the lists of this style.
    pub nth: u32,
    /// Pixels that do not fit in the visible area.
    pub hidden: f32,
    /// Scroll offset in pixels.
    pub at: f32,
}

impl Area {
    /// Its style and its index among the lists of that style: the same on every drawing of a page.
    fn name(&self) -> (u32, u32) {
        (self.style, self.nth)
    }
}

/// Direction of a press on the D-pad.
#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Way {
    Up,
    Down,
    Left,
    Right,
}

struct Finger {
    number: u32,
    from: [f32; 2],
    last: [f32; 2],
    when: f64,
    /// It moved further than a tap may, so it scrolls or drags.
    moves: bool,
    /// Where the item was that it came down on.
    on: Option<[f32; 4]>,
    /// The list it scrolls, as in `Area::name`, and whether it has pulled at it, also where the list could go no further.
    area: Option<(u32, u32)>,
    pulls: bool,
    speed: f32,
    /// It came down on an item that handles drags itself.
    grips: bool,
    /// A second finger, wherever it came down, and its position.
    other: Option<(u32, [f32; 2])>,
}

#[derive(Default)]
pub(crate) struct Input {
    pub targets: Vec<Target>,
    pub areas: Vec<Area>,
    /// Index of the list being drawn.
    pub within: Option<usize>,
    /// Scroll offset of each list, by `Area::name`.
    offsets: HashMap<(u32, u32), f32>,
    /// `Area::hidden` of each list that keeps its distance from the end, as it was drawn last.
    ends: HashMap<(u32, u32), f32>,
    finger: Option<Finger>,
    /// A list still moving after the finger left it, and its speed in pixels a second.
    fling: Option<((u32, u32), f32)>,
}

/// A finger that rests longer than this before it is lifted, in seconds, starts no fling.
const STILL: f64 = 0.08;
/// The share of its speed a flung list keeps after one second.
const DRAG: f32 = 0.05;

impl Input {
    /// Call before a page is drawn.
    pub fn start(&mut self) {
        self.targets.clear();
        self.areas.clear();
        self.within = None;
    }

    /// Registers a list and returns its scroll offset. `from_end`: it keeps its distance from the end.
    pub fn enter(&mut self, mut area: Area, from_end: bool) -> f32 {
        area.nth = self.areas.iter().filter(|a| a.style == area.style).count() as u32;
        let offset = self.offsets.entry(area.name()).or_insert(0.0);
        if from_end {
            *offset += area.hidden - self.ends.insert(area.name(), area.hidden).unwrap_or(0.0);
        }
        *offset = offset.clamp(0.0, area.hidden);
        area.at = offset.round();
        self.within = Some(self.areas.len());
        self.areas.push(area);
        area.at
    }

    /// Scroll offset of a list, including any movement since the page was last drawn.
    pub fn scrolled(&self, area: usize) -> f32 {
        self.offsets.get(&self.areas[area].name()).copied().unwrap_or(0.0)
    }

    /// Scrolls a list; true when it moved.
    pub fn scroll(&mut self, area: usize, by: f32) -> bool {
        let Some(a) = self.areas.get(area) else { return false };
        let offset = self.offsets.entry(a.name()).or_insert(0.0);
        let to = (*offset + by).clamp(0.0, a.hidden);
        std::mem::replace(offset, to) != to
    }

    /// The same for a list by its name; false when the page no longer has it.
    fn scroll_named(&mut self, name: (u32, u32), by: f32) -> bool {
        self.areas.iter().position(|a| a.name() == name).is_some_and(|area| self.scroll(area, by))
    }

    /// A finger came down at a point; `when` is in seconds.
    pub fn down(&mut self, number: u32, at: [f32; 2], when: f64) {
        if let Some(finger) = &mut self.finger {
            if finger.number != number {
                if finger.grips && finger.other.is_none() {
                    (finger.other, finger.moves) = (Some((number, at)), true);
                }
                return;
            }
        }
        self.fling = None;
        let on = self.at(at).map(|t| self.targets[t]);
        let (grips, on) = (on.is_some_and(|t| t.grip), on.map(|t| t.rect));
        let area = self.area_at(at).map(|a| self.areas[a].name());
        self.finger = Some(Finger { number, from: at, last: at, when, moves: false, on, area, pulls: false, speed: 0.0, grips, other: None });
    }

    /// Handles a finger's move on a draggable item; returns the item's action and the gesture.
    pub fn gripped(&mut self, number: u32, at: [f32; 2], slop: f32) -> Option<(u32, Gesture)> {
        let finger = self.finger.as_mut().filter(|f| f.grips)?;
        let two = |f: &Finger| {
            let other = f.other.map_or(f.last, |o| o.1);
            let apart = (f.last[0] - other[0]).hypot(f.last[1] - other[1]).max(1.0);
            ([(f.last[0] + other[0]) / 2.0, (f.last[1] + other[1]) / 2.0], apart)
        };
        let (before, apart) = two(finger);
        if number == finger.number {
            finger.moves |= (at[0] - finger.from[0]).hypot(at[1] - finger.from[1]) > slop;
            if !finger.moves {
                return None;
            }
            finger.last = at;
        } else {
            finger.other.as_mut().filter(|o| o.0 == number)?.1 = at;
        }
        let (now, wide) = two(finger);
        let from = finger.from;
        let target = self.targets[self.at(from)?];
        let at = [before[0] - target.rect[0], before[1] - target.rect[1]];
        target.grip.then_some((target.action, Gesture { at, by: [now[0] - before[0], now[1] - before[1]], zoom: wide / apart }))
    }

    /// Turns the wheel over a point. `Ok` is a zoom gesture on a draggable item; otherwise the list there is scrolled, and
    /// `Err` tells whether it moved.
    pub fn wheel(&mut self, at: [f32; 2], steps: f32, line: f32) -> Result<(u32, Gesture), bool> {
        match self.at(at).map(|t| self.targets[t]).filter(|t| t.grip) {
            Some(t) => Ok((t.action, Gesture { at: [at[0] - t.rect[0], at[1] - t.rect[1]], by: [0.0; 2], zoom: 1.25f32.powf(steps) })),
            None => Err(self.area_at(at).is_some_and(|area| self.scroll(area, -steps * line))),
        }
    }

    /// A finger moved; true when the page must be drawn again. `slop` is how far a tap may move, in pixels.
    pub fn moved(&mut self, number: u32, at: [f32; 2], when: f64, slop: f32) -> bool {
        let Some(finger) = self.finger.as_mut().filter(|f| f.number == number && !f.grips) else { return false };
        finger.moves |= (at[0] - finger.from[0]).hypot(at[1] - finger.from[1]) > slop;
        let by = finger.last[1] - at[1];
        let passed = (when - finger.when).max(0.001);
        if !finger.moves {
            return false;
        }
        finger.speed = 0.6 * by / passed as f32 + 0.4 * finger.speed;
        (finger.last, finger.when) = (at, when);
        // Going across a list does not scroll it.
        finger.pulls |= finger.area.is_some() && (at[1] - finger.from[1]).abs() > slop;
        finger.area.filter(|_| finger.pulls).is_some_and(|area| self.scroll_named(area, by))
    }

    /// The topmost list under a point that can scroll.
    fn area_at(&self, at: [f32; 2]) -> Option<usize> {
        let holds = |a: &Area| at[0] >= a.rect[0] && at[0] < a.rect[2] && at[1] >= a.rect[1] && at[1] < a.rect[3];
        self.areas.iter().rposition(|a| a.hidden > 0.0 && holds(a))
    }

    /// A finger was lifted. `roll` is how far it may have moved, in pixels, when it still presses the item it came down on:
    /// a thumb rolls while it presses.
    pub fn up(&mut self, number: u32, at: [f32; 2], when: f64, roll: f32) -> Lifted {
        let Some(mut finger) = self.finger.take() else { return Lifted::Nothing };
        if let Some(other) = finger.other.take() {
            // With two fingers down, the one that remains keeps dragging. A third finger is ignored.
            if number == finger.number {
                (finger.number, finger.last) = other;
            } else if number != other.0 {
                finger.other = Some(other);
            }
            self.finger = Some(finger);
            return Lifted::Nothing;
        }
        if number != finger.number {
            self.finger = Some(finger);
            return Lifted::Nothing;
        }
        let under = self.at(at).map(|t| self.targets[t]);
        let near = (at[0] - finger.from[0]).hypot(at[1] - finger.from[1]) <= roll;
        let rolled = near && !finger.pulls && !finger.grips && finger.on.is_some() && finger.on == under.map(|t| t.rect);
        if finger.moves && !rolled {
            if let (Some(area), true) = (finger.area, when - finger.when < STILL) {
                self.fling = Some((area, finger.speed));
            }
            return if finger.grips { Lifted::Nothing } else { Lifted::Swept([at[0] - finger.from[0], at[1] - finger.from[1]]) };
        }
        let Some(target) = under else { return Lifted::Nothing };
        if !target.grip {
            return Lifted::Pressed(target.action);
        }
        Lifted::Tapped(target.action, Tap { at: [at[0] - target.rect[0], at[1] - target.rect[1]], held: when - finger.when })
    }

    pub fn cancel(&mut self) {
        self.finger = None;
    }

    /// The topmost target under a point.
    pub fn at(&self, [x, y]: [f32; 2]) -> Option<usize> {
        self.targets.iter().rposition(|t| {
            let [left, top, w, h] = t.rect;
            let seen = x >= t.clip[0] as f32 && y >= t.clip[1] as f32 && x < t.clip[2] as f32 && y < t.clip[3] as f32;
            seen && x >= left && y >= top && x < left + w && y < top + h
        })
    }

    /// Advances a fling by `seconds`; true while the page must be drawn again.
    pub fn tick(&mut self, seconds: f32) -> bool {
        let Some((area, speed)) = self.fling else { return false };
        let moved = self.scroll_named(area, speed * seconds);
        let slower = speed * DRAG.powf(seconds);
        self.fling = (moved && slower.abs() > 20.0).then_some((area, slower));
        moved
    }

    /// The next target from `from` in a direction, or the first on the screen when `from` is none. Returns none when a list
    /// must be scrolled instead.
    pub fn next(&self, from: Option<usize>, way: Way) -> Option<usize> {
        let Some(from) = from.and_then(|t| self.targets.get(t)) else {
            return (0..self.targets.len()).filter(|&t| !self.targets[t].grip).min_by(|&a, &b| {
                let key = |t: usize| (self.targets[t].rect[1], self.targets[t].rect[0]);
                key(a).partial_cmp(&key(b)).unwrap_or(std::cmp::Ordering::Equal)
            });
        };
        let [x, y, w, h] = from.rect;
        let distance = |t: &Target| {
            let [tx, ty, tw, th] = t.rect;
            // `on` is the distance in that direction, `aside` the offset across it.
            let (on, aside) = match way {
                Way::Down => (ty - y, gap(x, w, tx, tw)),
                Way::Up => (y + h - ty - th, gap(x, w, tx, tw)),
                Way::Right => (tx - x, gap(y, h, ty, th)),
                Way::Left => (x + w - tx - tw, gap(y, h, ty, th)),
            };
            let middle = match way {
                Way::Down | Way::Up => (tx + tw / 2.0 - x - w / 2.0).abs(),
                _ => (ty + th / 2.0 - y - h / 2.0).abs(),
            };
            // Left and right stay on the same row; the rows above and below may overlap it slightly.
            let shared = (y + h).min(ty + th) - y.max(ty);
            let leaves = matches!(way, Way::Left | Way::Right) && shared < h.min(th) * 0.2;
            // Within a list the next row wins, however far aside it is; elsewhere the box right above or below wins.
            let weight = if t.area.is_some() && t.area == from.area { 0.05 } else { 2.0 };
            (on >= 1.0 && !leaves).then_some(on + weight * (aside + 0.05 * middle))
        };
        // The focus leaves a list only at its end. Items of another list count only while visible.
        let stays = from.area.filter(|&a| match way {
            Way::Down => self.areas[a].at < self.areas[a].hidden,
            Way::Up => self.areas[a].at > 0.0,
            _ => false,
        });
        let reached = |t: &Target| match stays {
            Some(_) => t.area == stays,
            None => t.area == from.area || t.area.is_none_or(|a| t.rect[1] >= self.areas[a].rect[1] && t.rect[1] < self.areas[a].rect[3]),
        };
        let all = self.targets.iter().enumerate().filter(|(_, t)| t.action != NOTHING && !t.grip && reached(t));
        let found = all.filter_map(|(i, t)| distance(t).map(|d| (i, d)));
        let to = found.min_by(|a, b| a.1.total_cmp(&b.1)).map(|(i, _)| i)?;
        // A list in between that can still scroll goes first: its hidden part may have something to press.
        let (start, end) = (y + h / 2.0, self.targets[to].rect[1] + self.targets[to].rect[3] / 2.0);
        let skipped = self.areas.iter().enumerate().any(|(i, a)| {
            let middle = (a.rect[1] + a.rect[3]) / 2.0;
            let more = match way {
                Way::Down => a.at < a.hidden && middle > start && middle < end,
                Way::Up => a.at > 0.0 && middle < start && middle > end,
                _ => false,
            };
            more && self.targets[to].area != Some(i)
        });
        (!skipped).then_some(to)
    }

    /// Scrolls a target's list until the target is visible; true when it moved.
    pub fn reveal(&mut self, target: usize) -> bool {
        let Target { rect: [_, top, _, high], area: Some(area), .. } = self.targets[target] else { return false };
        let [_, first, _, last] = self.areas[area].rect;
        let by = if top < first { top - first } else { (top + high - last).max(0.0) };
        by != 0.0 && self.scroll(area, by)
    }

    /// Scrolls the list with the focus, or else the largest, by 70% of its height: for when nothing can be pressed that way.
    pub fn page(&mut self, target: Option<usize>, down: bool) -> bool {
        let own = target.and_then(|t| self.targets.get(t)).and_then(|t| t.area);
        let size = |a: &Area| a.rect[3] - a.rect[1];
        let largest = (0..self.areas.len()).filter(|&a| self.areas[a].hidden > 0.0).max_by(|&a, &b| size(&self.areas[a]).total_cmp(&size(&self.areas[b])));
        let Some(area) = own.or(largest) else { return false };
        let step = size(&self.areas[area]) * 0.7;
        self.scroll(area, if down { step } else { -step })
    }
}

/// The gap between two intervals, 0 when they overlap.
fn gap(a: f32, a_long: f32, b: f32, b_long: f32) -> f32 {
    (b - a - a_long).max(a - b - b_long).max(0.0)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_list_from_its_end_keeps_its_distance_from_it() {
        let mut input = Input::default();
        let mut show = |hidden: f32, by: f32| {
            input.start();
            let at = input.enter(Area { rect: [0.0; 4], style: 1, nth: 0, hidden, at: 0.0 }, true);
            input.scroll(0, by);
            at
        };
        assert_eq!([show(0.0, 0.0), show(50.0, 0.0), show(80.0, -30.0)], [0.0, 50.0, 80.0]);
        assert_eq!([show(200.0, 0.0), show(10.0, 0.0)], [170.0, 0.0]);
    }
}
