// SPDX-License-Identifier: GPL-3.0-only
//! The galaxy map: every star in its colour, the systems the player has been in, the leads, how far the fuel goes, the
//! route, home, and the ship. It is dragged with a finger and pinched with two.

use super::pictures::{own_ship, there_and_back, write, Align};
use super::style::dot;
use crate::pages::desk::{Camera, Desk};
use crate::pages::sight::{ink, star_colour, Known, Seen, Sight, Way};
use crate::point::{at as point, Point, GALAXY};
use mdpages::ui::{Colour, Gesture, Pen};

/// The zoom that shows all that the fuel reaches, within these: a fair stretch of sky when that is little or very much.
const OPENING: [f32; 2] = [7.0, 13.0];
/// The smallest and the largest, in pixels of the smaller screen of a Retroid Pocket Duo to a map unit.
const ZOOMS: [f32; 2] = [3.4, 48.0];
const GRID: Colour = [0x1c, 0x24, 0x50, 255];
const GRID_INK: Colour = [0x8f, 0x9d, 0xd0, 255];

fn within(zoom: f32) -> f32 {
    zoom.clamp(ZOOMS[0], ZOOMS[1])
}

/// Where places of the galaxy are on the drawing.
#[derive(Clone, Copy)]
struct Placed {
    size: [f32; 2],
    camera: Camera,
    /// Pixels to a map unit.
    k: f32,
}

impl Placed {
    fn new(desk: &Desk, size: [f32; 2], u: f32) -> Placed {
        let camera = desk.camera.get();
        Placed { size, camera, k: camera.zoom * u }
    }

    fn at(&self, p: Point) -> [f32; 2] {
        let [x, y] = self.camera.at;
        [self.size[0] / 2.0 + (p.x as f32 - x) * self.k, self.size[1] / 2.0 - (p.y as f32 - y) * self.k]
    }

    fn sees(&self, [x, y]: [f32; 2], by: f32) -> bool {
        x > -by && y > -by && x < self.size[0] + by && y < self.size[1] + by
    }
}

/// Moves the camera to the ship while it follows, or so that the ship and the place picked are both in sight.
fn aim(s: &Sight, size: [f32; 2], u: f32) {
    let mut c = s.desk.camera.get();
    let ship = s.ship();
    let f = |p: Point| [p.x as f32, p.y as f32];
    if let Some(to) = s.desk.picked.as_ref().filter(|_| s.desk.show.replace(false)) {
        let (from, to) = (f(ship.unwrap_or(to.at)), f(to.at));
        c.follows = false;
        c.at = [0, 1].map(|n| (from[n] + to[n]) / 2.0);
        let room = |n: usize| (size[n] / u - 150.0) / (from[n] - to[n]).abs().max(1.0);
        c.zoom = within(room(0).min(room(1)).min(16.0));
    } else if let Some(ship) = ship.filter(|_| c.follows) {
        c.at = f(ship);
    }
    if c.zoom == 0.0 {
        let reach = s.reach().map_or(30.0, |r| r.1 as f32);
        c.zoom = (size[0].min(size[1]) / u / 2.0 / (reach + 2.0)).clamp(OPENING[0], OPENING[1]);
    }
    s.desk.camera.set(c);
    s.desk.drawn.set([size[0], size[1], u]);
}

pub fn moved(desk: &Desk, g: Gesture) {
    let [w, h, u] = desk.drawn.get();
    let mut c = desk.camera.get();
    if u == 0.0 || c.zoom == 0.0 {
        return;
    }
    let zoom = within(c.zoom * g.zoom);
    // A pinch keeps the ship in the middle while the map follows it, else the place under the fingers.
    if g.by != [0.0; 2] && g.zoom == 1.0 {
        c.follows = false;
    }
    if !c.follows {
        let off = [g.at[0] - w / 2.0, g.at[1] - h / 2.0];
        let (old, new) = (c.zoom * u, zoom * u);
        c.at[0] += off[0] / old - (off[0] + g.by[0]) / new;
        c.at[1] -= off[1] / old - (off[1] + g.by[1]) / new;
        c.at = [c.at[0].clamp(0.0, GALAXY.x as f32), c.at[1].clamp(0.0, GALAXY.y as f32)];
    }
    c.zoom = zoom;
    desk.camera.set(c);
}

/// The place under a finger, with the lead that names it.
pub fn tapped(known: &Known, seen: &Seen, desk: &Desk, [x, y]: [f32; 2]) -> Option<(Point, Option<String>)> {
    let [w, h, u] = desk.drawn.get();
    let on = Placed::new(desk, [w, h], u);
    let leads = || seen.log.iter().flat_map(|l| l.leads.iter()).filter(|l| l.is_open());
    // Half a fingertip.
    let (mut best, mut near) = (None, 48.0 * u);
    let mut take = |p: Point, far: f32| {
        if far < near {
            (best, near) = (Some(p), far);
        }
    };
    for p in leads().filter_map(|l| l.system) {
        let [px, py] = on.at(p);
        // A pin stands above its place: a tap on its head counts for it.
        take(p, (px - x).hypot(py - y).min((px - x).hypot(py - 22.0 * u - y)));
    }
    for p in known.stars.iter().map(|s| s.place()) {
        let [px, py] = on.at(p);
        take(p, (px - x).hypot(py - y));
    }
    best.map(|p| (p, leads().find(|l| l.system == Some(p)).map(|l| l.id.clone())))
}

/// A star as the game draws one: a block with four short arms.
fn star(pen: &mut Pen, [x, y]: [f32; 2], p: f32, colour: Colour, is_far: bool) {
    let fade = |alpha: f32| [colour[0], colour[1], colour[2], (alpha * if is_far { 153.0 } else { 255.0 }) as u8];
    pen.circle(x, y, p * 4.0, 0.0, fade(0.12));
    pen.circle(x, y, p * 2.8, 0.0, fade(0.16));
    let mut block = |dx: f32, dy: f32, w: f32, h: f32, alpha: f32| {
        pen.fill((x + (dx - 0.5) * p).round(), (y + (dy - 0.5) * p).round(), (w * p).ceil(), (h * p).ceil(), fade(alpha));
    };
    block(-2.0, 0.0, 5.0, 1.0, 0.55);
    block(0.0, -2.0, 1.0, 5.0, 0.55);
    block(-1.0, -1.0, 3.0, 3.0, 1.0);
}

/// A lead's mark: a pin with its point on the place.
fn pin(pen: &mut Pen, [x, y]: [f32; 2], u: f32, on: bool) {
    let mut body = |grow: f32, colour: Colour| {
        let r = 9.0 * u + grow;
        pen.circle(x, y - 24.0 * u, r, 0.0, colour);
        pen.polygon(&[[x - r * 0.95, y - 21.0 * u], [x + r * 0.95, y - 21.0 * u], [x, y - 6.0 * u + grow * 1.6]], colour);
    };
    body(if on { 3.0 * u } else { 2.0 * u }, if on { ink::WHITE } else { [0, 0, 0, 255] });
    body(0.0, ink::LEAD);
    pen.fill(x - 2.0 * u, y - 29.0 * u, 4.0 * u, 7.0 * u, [0, 0, 0, 255]);
    pen.fill(x - 2.0 * u, y - 20.0 * u, 4.0 * u, 3.0 * u, [0, 0, 0, 255]);
}

/// A line of dashes through these places; those out of sight are left out.
fn dashed(pen: &mut Pen, on: &Placed, way: &[[f32; 2]], [dash, gap]: [f32; 2], thick: f32, colour: Colour) {
    let mut along = 0.0;
    for (a, b) in way.iter().zip(&way[1..]) {
        let long = (b[0] - a[0]).hypot(b[1] - a[1]);
        let place = |n: f32| [0, 1].map(|i| a[i] + (b[i] - a[i]) * n / long.max(0.01));
        let mut from = -along;
        while from < long {
            let (start, end) = (place(from.max(0.0)), place((from + dash).min(long)));
            if from + dash > 0.0 && on.sees(start, dash) {
                pen.line(start, end, thick, colour);
            }
            from += dash + gap;
        }
        along = long - (from - dash - gap);
    }
}

/// Names keep clear of the ship, Home and each other: right of their place, else left of it, else they are left out. The
/// lists beside the map name every place too.
struct Names {
    taken: Vec<[f32; 4]>,
    size: [f32; 2],
    u: f32,
}

impl Names {
    fn is_free(&self, b: [f32; 4]) -> bool {
        !self.taken.iter().any(|t| b[0] < t[2] && t[0] < b[2] && b[1] < t[3] && t[1] < b[3])
    }

    fn write(&mut self, pen: &mut Pen, words: &str, [x, y]: [f32; 2], colour: Colour, side: Align, gap: f32) {
        let (w, half) = (pen.width_of(words, pen.size) + 8.0 * self.u, pen.size * 0.55);
        let tries = if side == Align::Middle { vec![x - w / 2.0] } else { vec![x + gap, x - gap - w] };
        for left in tries {
            let place = [left, y - half, left + w, y + half];
            let is_seen = left > 0.0 && left + w < self.size[0] && y > 0.0 && y < self.size[1];
            if is_seen && self.is_free(place) {
                self.taken.push(place);
                return write(pen, words, [left + 4.0 * self.u, y], colour, Align::Left, true, self.u);
            }
        }
    }
}

pub fn galaxy(pen: &mut Pen, s: &Sight) {
    let u = dot(s);
    let size = [pen.width, pen.height];
    aim(s, size, u);
    let on = Placed::new(s.desk, size, u);
    let k = on.k;
    let ship = s.ship();
    let route = s.route();
    let leads: Vec<_> = s.open_leads().filter_map(|l| Some((l, l.system?))).collect();
    pen.fill(0.0, 0.0, size[0], size[1], [0, 0, 0, 255]);

    let mut names = Names { taken: Vec::new(), size, u };
    let around = |[x, y]: [f32; 2], [l, t, r, b]: [f32; 4]| [x - l * u, y - t * u, x + r * u, y + b * u];
    names.taken.extend(ship.map(|p| around(on.at(p), [40.0; 4])));
    if let Some(home) = route.map(|r| on.at(r.home)) {
        names.taken.push(around(home, [24.0; 4]));
        names.taken.push(around(home, [52.0, -24.0, 52.0, 56.0]));
    }
    names.taken.extend(leads.iter().map(|&(_, p)| around(on.at(p), [14.0, 44.0, 14.0, 6.0])));

    // The chart's own grid, with its numbers along the foot and the left side.
    let ([west, north], [east, south]) = (on.at(point(0, GALAXY.y)), on.at(point(GALAXY.x, 0)));
    let step = if k / u >= 9.0 { 10 } else if k / u >= 4.5 { 20 } else { 50 };
    let line = u.round().max(1.0);
    for x in (0..=GALAXY.x).step_by(step) {
        pen.fill(on.at(point(x, 0))[0].round(), north, line, south - north, GRID);
    }
    for y in (0..=GALAXY.y).step_by(step) {
        pen.fill(west, on.at(point(0, y))[1].round(), east - west, line, GRID);
    }

    let reach = s.reach().filter(|r| r.1 > 0.0);
    let visits = s.log().map_or(&[][..], |l| &l.visits);
    for t in &s.known.stars {
        let place = on.at(t.place());
        if !on.sees(place, 20.0 * u) {
            continue;
        }
        let is_far = reach.as_ref().is_some_and(|r| t.place().far(r.0) > r.1);
        star(pen, place, (k / u / 2.6).round().clamp(3.0, 7.0) * u, star_colour(t.star_class), is_far);
        if visits.contains(&t.place()) {
            pen.circle(place[0], place[1], 18.0 * u, 3.0 * u, ink::OK);
        }
    }
    // How far the fuel goes: filled there and back home, dashed one way.
    if let Some((from, one, back, home)) = &reach {
        let ([x, y], far) = (on.at(*from), *one as f32 * k);
        if let Some(back) = back {
            let ([ax, ay], [bx, by]) = (on.at(*from), on.at(*home));
            let sum = back.sum as f32 * k;
            there_and_back(pen, [ax, ay], [bx, by], sum, u, Some([80, 220, 130, 33]));
            let high = (ay + by) / 2.0 - sum / 2.0;
            if high > 24.0 * u {
                names.write(pen, "Round trip", [(ax + bx) / 2.0, high], ink::OK, Align::Middle, 0.0);
            }
        }
        let ring: Vec<[f32; 2]> = (0..=180).map(|n| (n as f32 / 180.0 * std::f32::consts::TAU).sin_cos()).map(|(b, a)| [x + a * far, y + b * far]).collect();
        dashed(pen, &on, &ring, [12.0 * u, 10.0 * u], 2.0 * u, ink::LEAD);
        if y - far > 24.0 * u {
            names.write(pen, "One way", [x, y - far], ink::LEAD, Align::Middle, 0.0);
        }
    }

    if let Some((route, ship)) = route.zip(ship).filter(|(r, _)| !r.stops.is_empty()) {
        let way: Vec<[f32; 2]> = [ship].iter().chain(&route.stops).chain([&route.home]).map(|&p| on.at(p)).collect();
        dashed(pen, &on, &way, [5.0 * u, 8.0 * u], 3.0 * u, ink::WHITE);
    }
    if let Some(picked) = &s.desk.picked {
        let [x, y] = on.at(picked.at);
        let colour = match s.trip(picked.at).map(|t| t.way) {
            Some(Way::Return) => ink::OK,
            Some(Way::OneWay) => ink::LEAD,
            Some(Way::Out) => ink::BAD,
            None => ink::PLACE,
        };
        if let Some(ship) = ship {
            pen.line(on.at(ship), [x, y], 4.0 * u, colour);
        }
        let (r, arm) = (28.0 * u, 12.0 * u);
        for [sx, sy] in [[-1.0, -1.0], [1.0, -1.0], [1.0, 1.0], [-1.0, 1.0]] {
            let corner = [x + sx * r, y + sy * r];
            pen.line([corner[0], y + sy * (r - arm)], corner, 4.0 * u, ink::WHITE);
            pen.line(corner, [x + sx * (r - arm), corner[1]], 4.0 * u, ink::WHITE);
        }
        names.write(pen, &picked.at.key(), [x, y], ink::WHITE, Align::Left, 40.0 * u);
    }
    for (l, p) in &leads {
        let place = on.at(*p);
        if on.sees(place, 40.0 * u) {
            pin(pen, place, u, s.desk.picked.as_ref().is_some_and(|p| p.lead.as_ref() == Some(&l.id)));
        }
    }
    if let Some(route) = route {
        // Only the stop's number: the Route page has the places.
        for (n, &p) in route.stops.iter().enumerate() {
            names.write(pen, &(n + 1).to_string(), on.at(p), ink::WHITE, Align::Left, 24.0 * u);
        }
        let [x, y] = on.at(route.home);
        pen.circle(x, y, 20.0 * u, 3.0 * u, ink::WHITE);
        if s.desk.picked.as_ref().is_none_or(|p| p.at != route.home) && on.sees([x, y], 20.0 * u) {
            write(pen, "Home", [x, y + 40.0 * u], ink::WHITE, Align::Middle, true, u);
        }
    }
    if let Some(ship) = ship {
        let heading = s.state().and_then(|s| s.location.heading_degrees);
        s.desk.heading.set(heading.unwrap_or(s.desk.heading.get()));
        own_ship(pen, s, on.at(ship), (2.0 * u).round().max(1.0), s.desk.heading.get());
    }
    if k / u >= 9.0 {
        for (_, p) in &leads {
            names.write(pen, &p.key(), on.at(*p), ink::LEAD, Align::Left, 24.0 * u);
        }
        for p in visits {
            names.write(pen, &p.key(), on.at(*p), ink::OK, Align::Left, 24.0 * u);
        }
    }
    let open = |x: f32, y: f32| names.is_free([x - 45.0 * u, y - 16.0 * u, x + 45.0 * u, y + 16.0 * u]);
    for x in (0..=GALAXY.x).step_by(step) {
        let place = [on.at(point(x, 0))[0], size[1] - 20.0 * u];
        if place[0] > 90.0 * u && place[0] < size[0] - 40.0 * u && open(place[0], place[1]) {
            write(pen, &x.to_string(), place, GRID_INK, Align::Middle, true, u);
        }
    }
    for y in (0..=GALAXY.y).step_by(step) {
        let place = on.at(point(0, y))[1];
        if place > 30.0 * u && place < size[1] - 60.0 * u && open(50.0 * u, place) {
            write(pen, &y.to_string(), [12.0 * u, place], GRID_INK, Align::Left, true, u);
        }
    }
}
