// SPDX-License-Identifier: GPL-3.0-only
//! Every star system of the playthrough, with its planets and what was done at each. A planet the ship has not been in orbit
//! round is known only by its place, which the game's own screen shows as soon as the system is entered.

use crate::event::{Body, Event, Planet};
use crate::point::Point;
use crate::stars::Star;
use crate::state::Object;
use std::collections::HashMap;

/// How near two places are that belong to one planet.
pub const MATCH: f64 = 250.0;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, PartialOrd, Ord)]
pub enum Been {
    #[default]
    Unvisited,
    Orbited,
    Scanned,
    Landed,
}

impl Been {
    pub fn name(self) -> &'static str {
        ["unvisited", "orbited", "scanned", "landed"][self as usize]
    }
}

impl say::Say for Been {
    fn say(&self, at: &str, out: &mut String) {
        self.name().say(at, out)
    }
}

/// A label of the scan and the values under it.
pub type Readouts = Vec<(String, Vec<String>)>;

#[derive(Clone, Debug, Default, PartialEq)]
pub struct KnownPlanet {
    pub key: String,
    pub index: Option<i32>,
    /// 1 is the nearest to the star. None while the log lacks the system's own list.
    pub number: Option<i32>,
    pub x: i32,
    pub y: i32,
    pub state: Been,
    pub orbits: i32,
    pub first_orbit: Option<String>,
    pub last_orbit: Option<String>,
    pub readouts: Readouts,
    /// The place number and the four elements, from the scan.
    pub minerals: Option<(i32, Vec<i32>)>,
    pub landings: i32,
    /// In cells of the planet's map.
    pub last_landing: Option<Point>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct System {
    pub key: String,
    pub x: i32,
    pub y: i32,
    pub star_class: Option<i32>,
    /// Arrivals: from hyperspace, or launched into it.
    pub visits: i32,
    pub first_stardate: Option<String>,
    pub last_stardate: Option<String>,
    pub last_seq: i32,
    /// The log holds the system's own list of planets.
    pub listed: bool,
    pub planets: Vec<KnownPlanet>,
    pub visited: i32,
    pub known: i32,
}
say::fields!(System { key, x, y, star_class, visits, first_stardate, last_stardate, last_seq, listed, planets, visited, known });

impl System {
    pub fn place(&self) -> Point {
        Point { x: self.x, y: self.y }
    }
}

/// The planets of a system's table with their numbers, outward from the star: that does not change as they move.
pub fn number(objects: &[Object]) -> Vec<(i32, Object)> {
    let star = objects.iter().find(|o| o.index == 0).map(Object::place);
    let mut planets: Vec<Object> = objects.iter().filter(|o| o.index > 0).copied().collect();
    let far = |o: &Object| star.map_or(0.0, |s| s.far(o.place()));
    planets.sort_by(|a, b| far(a).total_cmp(&far(b)).then(a.index.cmp(&b.index)));
    (1..).zip(planets).collect()
}

#[derive(Default)]
struct Growing {
    visits: i32,
    first_stardate: Option<String>,
    last_stardate: Option<String>,
    last_seq: i32,
    /// The star first.
    objects: Option<Vec<Object>>,
    planets: Vec<KnownPlanet>,
}

impl Growing {
    fn touch(&mut self, e: &Event) {
        if e.at.stardate.is_some() {
            self.first_stardate = self.first_stardate.take().or(e.at.stardate.clone());
            self.last_stardate = e.at.stardate.clone();
        }
        self.last_seq = self.last_seq.max(e.seq);
    }

    fn planet(&mut self, p: &Planet) -> &mut KnownPlanet {
        let known = self.planets.iter().position(|k| k.key == p.key);
        let n = known.unwrap_or_else(|| {
            let from_key = || p.key.rsplit_once(":p").and_then(|(_, n)| n.parse().ok());
            self.planets.push(KnownPlanet { key: p.key.clone(), index: p.index.or_else(from_key), x: p.x, y: p.y, ..KnownPlanet::default() });
            self.planets.len() - 1
        });
        &mut self.planets[n]
    }

    /// The planets in the list's order, then those it does not hold.
    fn numbered(mut self, system: &str) -> Vec<KnownPlanet> {
        for p in &mut self.planets {
            p.state = match () {
                _ if p.landings > 0 => Been::Landed,
                _ if p.minerals.is_some() || !p.readouts.is_empty() => Been::Scanned,
                _ if p.orbits > 0 => Been::Orbited,
                _ => Been::Unvisited,
            };
        }
        let mut out = Vec::new();
        for (number, o) in number(self.objects.as_deref().unwrap_or(&[])) {
            let key = format!("{system}:p{}", o.index);
            // Its own key first; else one logged by its place, before the list was read.
            let own = self.planets.iter().position(|p| p.key == key);
            let far = |p: &KnownPlanet| o.place().far(Point { x: p.x, y: p.y });
            let near = |p: &KnownPlanet| p.index.is_none_or(|i| i == o.index) && far(p) <= MATCH;
            let like = || (0..self.planets.len()).filter(|&n| near(&self.planets[n])).min_by(|&a, &b| far(&self.planets[a]).total_cmp(&far(&self.planets[b])));
            let known = own.or_else(like).map(|n| self.planets.remove(n)).unwrap_or_else(|| KnownPlanet { key, ..KnownPlanet::default() });
            out.push(KnownPlanet { index: Some(o.index), number: Some(number), x: o.x, y: o.y, ..known });
        }
        self.planets.sort_by_key(|p| (p.index.unwrap_or(99), p.x, p.y));
        out.extend(self.planets);
        out
    }
}

/// The most recent system first.
///
/// Nothing counts twice across a jump in time: what is logged again at the same hour of the game after a break is the same
/// thing replayed, and an orbit reported right after a break, of a planet that has been orbited, is the old one resumed.
pub fn derive(events: &[Event], stars: &[Star]) -> Vec<System> {
    let mut systems: Vec<(Point, Growing)> = Vec::new();
    let mut at_hour: HashMap<String, i32> = HashMap::new();
    let (mut stretch, mut after_break, mut current) = (0, false, None);
    fn system(systems: &mut Vec<(Point, Growing)>, at: Point) -> &mut Growing {
        let n = systems.iter().position(|s| s.0 == at).unwrap_or_else(|| {
            systems.push((at, Growing::default()));
            systems.len() - 1
        });
        &mut systems[n].1
    }
    for e in events {
        let mut replayed = |what: String| {
            e.at.hours.is_some_and(|hour| *at_hour.entry(format!("{what}@{hour}")).or_insert(stretch) != stretch)
        };
        match &e.body {
            Body::Broke { .. } => {
                stretch += 1;
                after_break = true;
            }
            Body::Jumped { .. } => {
                after_break = false;
                current = None;
            }
            Body::Docked {} | Body::LiftedOff {} | Body::LeftOrbit { .. } => after_break = false,
            Body::EnteredSystem { .. } | Body::Launched {} => {
                after_break = false;
                let entered = if let Body::EnteredSystem { system } = &e.body { Some(system.0) } else { None };
                let Some(at) = entered.flatten().or(e.at.galaxy) else { continue };
                let s = system(&mut systems, at);
                s.touch(e);
                // A launch is an arrival only if the log did not have the ship here.
                let arrival = entered.is_some() || current != Some(at);
                current = Some(at);
                if arrival && !replayed(format!("{}|{}", e.body.name(), at.key())) {
                    s.visits += 1;
                }
            }
            Body::SystemSeen { system: at, star, planets } => {
                let s = system(&mut systems, *at);
                s.touch(e);
                let star = Object { index: 0, x: star.x, y: star.y };
                s.objects = Some([star].into_iter().chain(planets.iter().filter(|p| p.index > 0).copied()).collect());
                current = Some(*at);
            }
            Body::Orbited { planet } => {
                let resumed = std::mem::take(&mut after_break);
                let s = system(&mut systems, planet.system);
                s.touch(e);
                current = Some(planet.system);
                let p = s.planet(planet);
                if resumed && p.orbits > 0 || replayed(format!("orbit|{}", planet.key)) {
                    continue;
                }
                p.orbits += 1;
                p.first_orbit = p.first_orbit.take().or(e.at.stardate.clone());
                p.last_orbit = e.at.stardate.clone().or(p.last_orbit.take());
            }
            Body::Readout { planet, label, value, .. } => {
                let readouts = &mut system(&mut systems, planet.system).planet(planet).readouts;
                match readouts.iter_mut().find(|r| r.0 == *label) {
                    Some((_, values)) if values.contains(value) => {}
                    Some((_, values)) => values.push(value.clone()),
                    None => readouts.push((label.clone(), vec![value.clone()])),
                }
            }
            Body::Minerals { planet, place, elements, .. } => {
                let known = system(&mut systems, planet.system).planet(planet);
                known.minerals.get_or_insert_with(|| (*place, elements.clone()));
            }
            Body::Landed { planet, site, .. } => {
                after_break = false;
                let Some(planet) = &planet.0 else { continue };
                let s = system(&mut systems, planet.system);
                s.touch(e);
                let p = s.planet(planet);
                if replayed(format!("land|{}|{}", planet.key, site.0.map_or(String::new(), Point::key))) {
                    continue;
                }
                p.landings += 1;
                p.last_landing = site.0.or(p.last_landing);
            }
            _ => {}
        }
    }
    let mut out: Vec<System> = systems
        .into_iter()
        .map(|(at, s)| {
            let (visits, last_seq, listed) = (s.visits, s.last_seq, s.objects.is_some());
            let (first_stardate, last_stardate) = (s.first_stardate.clone(), s.last_stardate.clone());
            let planets = s.numbered(&at.key());
            System {
                key: at.key(),
                x: at.x,
                y: at.y,
                star_class: stars.iter().find(|s| s.place() == at).map(|s| s.star_class),
                visits,
                first_stardate,
                last_stardate,
                last_seq,
                listed,
                visited: planets.iter().filter(|p| p.state != Been::Unvisited).count() as i32,
                known: planets.len() as i32,
                planets,
            }
        })
        .collect();
    out.sort_by_key(|s| std::cmp::Reverse(s.last_seq));
    out
}
