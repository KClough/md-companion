// SPDX-License-Identifier: GPL-3.0-only
//! The game's pictures on the pages: which are needed now, and drawing them among other things.

use super::style::dot;
use crate::art::{Globe, STARPORT};
use crate::pages::sight::{Moment, Sight};
use crate::pages::{Ask, Pages};
use mdpages::ui::{Colour, Pen, PictureId};
use mdpages::Shelf;

/// The width of the console's pixel to its height in the picture 320 wide that the game runs in.
pub const PIXEL: f32 = 32.0 / 35.0;

pub fn globe_name((shape, colour): Globe) -> String {
    format!("globe{shape}/{colour}")
}

/// Makes what the pages may need now. Globes are many: only those of the systems the player knows, and of the star picked.
pub fn make(pages: &Pages, shelf: &mut Shelf<Ask>) {
    let Some(art) = &pages.known.art else { return };
    for step in 0..16 {
        shelf.add(&format!("ship{step}"), 32, 32, |x, y| art.own_dot(step, x, y));
    }
    for (id, emblem) in &art.emblems {
        shelf.add(id, emblem.width, emblem.height, |x, y| emblem.colour(&art.port_ink, x, y));
    }
    for (n, site) in art.sites.iter().enumerate() {
        shelf.add(&format!("site{}", n + 1), 16, 16, |x, y| site.colour(&art.site_ink, x, y));
    }
    let mut globe = |at: Globe| {
        if let Some((globe, ink)) = art.globes.get(at.0 as usize).zip(art.globe_ink.get(at.1 as usize)) {
            shelf.add(&globe_name(at), 64, 64, |x, y| globe.colour(ink, x, y));
        }
    };
    let state = pages.seen.state.as_ref();
    let here = state.and_then(|t| t.now.location.galaxy.or(t.last_galaxy));
    let known = pages.seen.log.iter().flat_map(|l| l.travel.iter().map(|s| s.place()));
    for place in here.into_iter().chain(pages.desk.picked.as_ref().map(|p| p.at)).chain(known) {
        art.systems.get(&place).into_iter().flatten().for_each(|&at| globe(at));
    }
    if let Some(star) = pages.known.stars.iter().find(|s| Some(s.place()) == here) {
        globe((0, star.star_class as u8));
    }
    globe((STARPORT, 6));
    if let Some(combat) = state.and_then(|t| t.now.combat.as_ref()) {
        let race = combat.look as usize;
        for step in 0..8 {
            shelf.add(&alien_name(race, step), 32, 32, |x, y| art.alien_dot(race, step, x, y));
        }
        for n in combat.enemies.iter().filter_map(|e| e.picture) {
            if let Some(sensor) = art.sensors.get(n as usize) {
                shelf.add(&format!("sensor{n}"), 64, 32, |x, y| sensor.colour(&art.sensor_ink, x, y));
            }
        }
    }
}

pub fn alien_name(race: usize, step: usize) -> String {
    format!("alien{race}/{step}")
}

/// A globe `high` pixels tall with its middle at a place, `air`: how far its light reaches beyond it. False when there is no
/// picture of it.
pub fn globe(pen: &mut Pen, s: &Sight, at: Globe, [x, y]: [f32; 2], high: f32, air: f32) -> bool {
    let Some((art, picture)) = s.known.art.as_ref().zip(s.room.picture(&globe_name(at))) else { return false };
    if air > 0.0 && at.0 != STARPORT {
        glow(pen, [x, y], high * 0.46, high / 2.0 * (1.0 + air), art.tint(at), 0.6);
    }
    let Some(shape) = art.globes.get(at.0 as usize) else { return false };
    let k = high / shape.shown[3];
    let [left, top, w, h] = shape.shown.map(|n| n * k);
    let whole = [64.0 * k * PIXEL, 64.0 * k];
    let from = [x - (left + w / 2.0) * PIXEL, y - top - h / 2.0];
    pen.picture(picture, from[0].round(), from[1].round(), whole[0].round(), whole[1].round());
    true
}

/// A light that fades from `near` to `far`, in rings.
pub fn glow(pen: &mut Pen, [x, y]: [f32; 2], near: f32, far: f32, colour: Colour, strength: f32) {
    const RINGS: usize = 10;
    for n in 0..RINGS {
        let share = n as f32 / RINGS as f32;
        // Each ring lies on the ones outside it, so that together they grow toward the middle.
        let alpha = strength * 0.12 * (0.4 + share);
        pen.circle(x, y, far + (near - far) * share, 0.0, [colour[0], colour[1], colour[2], (alpha * 255.0) as u8]);
    }
}

fn ship(pen: &mut Pen, picture: Option<PictureId>, [x, y]: [f32; 2], k: f32) {
    let (x, y) = (x.round(), y.round());
    match picture {
        Some(picture) => pen.picture(picture, x - 16.0 * k, y - 16.0 * k, 32.0 * k, 32.0 * k),
        None => pen.edge(x - 6.0 * k, y - 6.0 * k, 12.0 * k, 12.0 * k, 2.0 * k, [255; 4]),
    }
}

/// Our ship from above, turned so many degrees from up, clockwise; `k` pixels to a dot.
pub fn own_ship(pen: &mut Pen, s: &Sight, at: [f32; 2], k: f32, degrees: f64) {
    let step = ((degrees / 22.5).round() as i32).rem_euclid(16);
    ship(pen, s.room.picture(&format!("ship{step}")), at, k);
}

/// Another race's.
pub fn alien_ship(pen: &mut Pen, s: &Sight, race: i32, at: [f32; 2], k: f32, degrees: f64) {
    let step = ((degrees / 45.0).round() as i32).rem_euclid(8) as usize;
    ship(pen, s.room.picture(&alien_name(race as usize, step)), at, k);
}

/// The same numbers every time, so that a sky stays still from one drawing to the next.
struct Dice(u32);

impl Dice {
    fn next(&mut self) -> f32 {
        self.0 = self.0.wrapping_add(0x6d2b79f5);
        let mut t = (self.0 ^ self.0 >> 15).wrapping_mul(1 | self.0);
        t = t.wrapping_add((t ^ t >> 7).wrapping_mul(61 | t)) ^ t;
        ((t ^ t >> 14) as f64 / 4294967296.0) as f32
    }
}

/// A sky like the game's: grey dots, here and there a bright or a coloured one.
pub fn sky(pen: &mut Pen, u: f32, seed: i32) {
    let mut dice = Dice(seed as u32);
    let (w, h) = (pen.width, pen.height);
    let p = (3.0 * u).round().max(1.0);
    for _ in 0..(w * h / (5200.0 * u * u)).round() as usize {
        let mut at = |long: f32| (dice.next() * long / p).floor() * p;
        let (x, y) = (at(w), at(h));
        let kind = dice.next();
        let colour: Colour = match kind {
            k if k > 0.97 => [0x44, 0x66, 0xcc, 255],
            k if k > 0.94 => [0xcc, 0x44, 0x44, 255],
            k if k > 0.78 => [0xbb, 0xbb, 0xbb, 255],
            _ => [0x5a, 0x5a, 0x5a, 255],
        };
        pen.fill(x, y, p, p, colour);
        if kind > 0.94 {
            let pale = [colour[0], colour[1], colour[2], 128];
            pen.fill(x - p, y, p * 3.0, p, pale);
            pen.fill(x, y - p, p, p * 3.0, pale);
        }
    }
}

/// An oval of 48 sides.
fn oval([x, y]: [f32; 2], [long, high]: [f32; 2], turn: f32) -> Vec<[f32; 2]> {
    let (sin, cos) = turn.sin_cos();
    let corner = |n: usize| {
        let (b, a) = (n as f32 / 48.0 * std::f32::consts::TAU).sin_cos();
        let (a, b) = (a * long, b * high);
        [x + a * cos - b * sin, y + a * sin + b * cos]
    };
    (0..48).map(corner).collect()
}

/// How far fuel goes from one place and back to another: every turning point whose two legs are `sum` long together. Outlined,
/// and filled too with a colour.
pub fn there_and_back(pen: &mut Pen, from: [f32; 2], home: [f32; 2], sum: f32, u: f32, fill: Option<Colour>) {
    let (dx, dy) = (home[0] - from[0], home[1] - from[1]);
    let apart = dx.hypot(dy);
    if sum <= apart {
        return;
    }
    let half = [sum / 2.0, (sum * sum - apart * apart).sqrt() / 2.0];
    let corners = oval([(from[0] + home[0]) / 2.0, (from[1] + home[1]) / 2.0], half, dy.atan2(dx));
    if let Some(colour) = fill {
        pen.polygon(&corners, colour);
    }
    for (n, &to) in corners.iter().enumerate() {
        pen.line(corners[(n + 47) % 48], to, 3.0 * u, crate::pages::sight::ink::OK);
    }
}

/// Text with its middle at `y`, from `x` on or round it; `boxed` darkens what is behind it.
pub fn write(pen: &mut Pen, words: &str, [x, y]: [f32; 2], colour: Colour, side: Align, boxed: bool, u: f32) {
    let size = pen.size;
    let wide = pen.width_of(words, size);
    let left = if side == Align::Middle { x - wide / 2.0 } else { x };
    if boxed {
        pen.fill(left - 4.0 * u, y - size / 2.0 - 2.0 * u, wide + 8.0 * u, size + 3.0 * u, [0, 0, 0, 199]);
    }
    pen.text(words, left.round(), (y + size * 0.35).round(), size, colour);
}

#[derive(Clone, Copy, PartialEq)]
pub enum Align {
    Left,
    Middle,
}

/// What is outside, in the long window over the Bridge's stations.
pub fn window(pen: &mut Pen, s: &Sight) {
    let u = dot(s);
    let (w, h) = (pen.width, pen.height);
    let moment = s.moment();
    let at = s.ship_now();
    let k = (4.0 * u).round().max(1.0);
    pen.fill(0.0, 0.0, w, h, [0, 0, 0, 255]);
    sky(pen, u, at.map_or(3, |p| p.x * 251 + p.y));
    let planets = at.map_or(Vec::new(), |p| s.planets(p));
    match moment {
        Moment::Meeting => {
            let Some(c) = s.state().and_then(|s| s.combat.as_ref()) else { return };
            own_ship(pen, s, [w * 0.3, h / 2.0], k, 90.0);
            for n in 0..c.enemies.iter().filter(|e| !e.destroyed).count() {
                let place = [w * 0.68 + (n % 4) as f32 * 34.0 * k, h / 2.0 + if n > 3 { 20.0 * k } else { 0.0 }];
                alien_ship(pen, s, c.look, place, k, 270.0);
            }
        }
        Moment::Orbit | Moment::Surface => {
            let high = h * 5.2;
            if let Some(at) = s.planet_here().and_then(|p| p.globe) {
                globe(pen, s, at, [w / 2.0, h * 0.28 + high / 2.0], high, 0.12);
            }
            if moment == Moment::Orbit {
                own_ship(pen, s, [w * 0.5, h * 0.3], (k - 1.0).max(1.0), 90.0);
            }
        }
        // The system as a line: the star at the left edge, its planets outward.
        Moment::Flight if !planets.is_empty() => {
            let star = at.and_then(|p| s.star(p)).map_or(12, |t| t.star_class);
            globe(pen, s, (0, star as u8), [h * 0.15, h / 2.0], h * 1.5, 0.25);
            let step = (w - h * 1.3) / planets.len() as f32;
            for (n, p) in planets.iter().enumerate() {
                let x = h * 1.3 + step * (n as f32 + 0.4);
                if let Some(at) = p.globe {
                    globe(pen, s, at, [x, h / 2.0], h * if p.is_station { 0.5 } else { 0.62 }, 0.3);
                }
                if let Some(number) = p.number.filter(|_| !p.is_station) {
                    write(pen, &number.to_string(), [x + h * 0.42, h * 0.78], [255; 4], Align::Middle, false, u);
                }
            }
        }
        Moment::Starport => drop(globe(pen, s, (STARPORT, 6), [w * 0.5, h / 2.0], h * 1.5, 0.0)),
        _ => {
            let heading = s.state().and_then(|s| s.location.heading_degrees).filter(|_| moment == Moment::Space);
            own_ship(pen, s, [w / 2.0, h / 2.0], k, heading.unwrap_or(90.0));
        }
    }
}
