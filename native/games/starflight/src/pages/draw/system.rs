// SPDX-License-Identifier: GPL-3.0-only
//! The star system: its star, its planets on their rings, and the ship. A planet's picture and what is known of it.

use super::pictures::{globe, glow, own_ship, sky, write, Align};
use super::style::dot;
use crate::pages::sight::{been_colour, ink, planet_now, star_colour, Seen, Sight};
use crate::point::Point;
use crate::state::Location;
use mdpages::ui::Pen;

/// Pixels of the drawing to a unit of the system's table, so that everything in it is in sight.
fn scale(l: &Location, [w, h]: [f32; 2]) -> f32 {
    let sun = l.system_objects[0].place();
    let far = l.system_objects.iter().map(|o| o.place()).chain(l.in_system).map(|p| p.far(sun)).fold(600.0, f64::max);
    w.min(h) / 2.0 / (far as f32 * 1.15)
}

fn placed(l: &Location, size: [f32; 2]) -> impl Fn(Point) -> [f32; 2] {
    let (k, sun) = (scale(l, size), l.system_objects[0].place());
    move |p: Point| [size[0] / 2.0 + (p.x - sun.x) as f32 * k, size[1] / 2.0 + (p.y - sun.y) as f32 * k]
}

pub fn system(pen: &mut Pen, s: &Sight) {
    let u = dot(s);
    let size = [pen.width, pen.height];
    s.desk.drawn.set([size[0], size[1], u]);
    pen.fill(0.0, 0.0, size[0], size[1], [0, 0, 0, 255]);
    let Some((l, at)) = s.state().map(|s| &s.location).and_then(|l| Some((l, l.galaxy?))).filter(|l| !l.0.system_objects.is_empty()) else { return };
    let place = placed(l, size);
    let planets = s.planets(at);
    let [cx, cy] = place(l.system_objects[0].place());
    sky(pen, u, at.x * 251 + at.y);
    for p in &planets {
        let [x, y] = place(Point { x: p.x, y: p.y });
        pen.circle(cx, cy, (x - cx).hypot(y - cy), 2.0 * u, [0x46, 0x54, 0x8c, 255]);
    }
    let high = 46.0 * u;
    let class = s.star(at).map_or(12, |t| t.star_class);
    if !globe(pen, s, (0, class as u8), [cx, cy], high * 1.5, 1.1) {
        glow(pen, [cx, cy], 30.0 * u, 60.0 * u, star_colour(class), 0.6);
        pen.circle(cx, cy, 30.0 * u, 0.0, star_colour(class));
    }
    for p in &planets {
        let [x, y] = place(Point { x: p.x, y: p.y });
        if !p.globe.is_some_and(|at| globe(pen, s, at, [x, y], if p.is_station { high * 0.9 } else { high }, 0.35)) {
            pen.circle(x, y, 20.0 * u, 0.0, been_colour(p.been));
        }
        if p.index.is_some() && p.index == s.desk.planet {
            pen.circle(x, y, high * 0.8, 4.0 * u, ink::WHITE);
        }
        let below = y + high * 0.5 + 24.0 * u;
        let base = if below > size[1] - 10.0 * u { y - high * 0.5 - 18.0 * u } else { below };
        let words = if p.is_station { "Starport".into() } else { p.number.map_or(String::new(), |n| n.to_string()) };
        write(pen, &words, [x, base], if p.is_station { ink::OK } else { ink::WHITE }, Align::Middle, true, u);
    }
    if let Some(ship) = l.in_system.filter(|_| !l.in_orbit) {
        own_ship(pen, s, place(ship), (2.0 * u).round().max(1.0), l.heading_degrees.unwrap_or(0.0));
    }
}

/// The planet under a finger, by its record.
pub fn tapped(seen: &Seen, [w, h, u]: [f32; 3], [x, y]: [f32; 2]) -> Option<i32> {
    let l = &seen.state.as_ref()?.now.location;
    let (_, planets) = l.system_objects.split_first()?;
    let place = placed(l, [w, h]);
    let far = |p: Point| {
        let [px, py] = place(p);
        (px - x).hypot(py - y)
    };
    let nearest = planets.iter().min_by(|a, b| far(a.place()).total_cmp(&far(b.place())))?;
    (far(nearest.place()) < 70.0 * u).then_some(nearest.index)
}

/// A planet as it hangs in the sky, with the ship going round it as on the game's own screen.
pub fn planet(pen: &mut Pen, s: &Sight) {
    let u = dot(s);
    let (w, h) = (pen.width, pen.height);
    let Some(t) = s.tracked() else { return };
    let l = &t.now.location;
    let here = s.planet_here();
    let index = here.as_ref().and_then(|p| p.index).or(planet_now(t).and_then(|p| p.index));
    let (cx, cy, high) = (w / 2.0, h / 2.0, w.min(h) * 0.6);
    pen.fill(0.0, 0.0, w, h, [0, 0, 0, 255]);
    sky(pen, u, l.galaxy.map_or(1, |p| p.x) * 251 + index.unwrap_or(0));
    if let Some(at) = here.and_then(|p| p.globe) {
        globe(pen, s, at, [cx, cy], high, 0.45);
    }
    let Some(heading) = l.heading_degrees.filter(|_| l.in_orbit) else { return };
    let r = high * 0.69;
    let (sin, cos) = (heading as f32 + 90.0).to_radians().sin_cos();
    pen.circle(cx, cy, r, 2.0 * u, [70, 84, 140, 230]);
    own_ship(pen, s, [cx + r * sin, cy - r * cos], (3.0 * u).round().max(1.0), heading);
}
