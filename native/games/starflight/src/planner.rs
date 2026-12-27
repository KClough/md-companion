// SPDX-License-Identifier: GPL-3.0-only
//! The fuel a trip across the galaxy's map takes, and the route the player plans.
//!
//! Measured in the running game: in hyperspace a tenth of a cubic metre goes every few frames while the thrust button is held,
//! by the class of the engines, and the ship cruises at a sixteenth of a map square a frame whatever its engines and mass.
//! Flight inside a star system and landing take none. The ship flies one of 16 directions; a course between two of them is a
//! little longer. What is not certain is a margin.

use crate::event::{Body, Event};
use crate::leads::VISIT_RADIUS;
use crate::point::{at, Point};

/// Frames of thrust to a tenth of a cubic metre, for engine classes 1 to 5.
const FRAMES_PER_TENTH: [i32; 5] = [3, 4, 5, 6, 9];
const SQUARES_PER_FRAME: f64 = 1.0 / 16.0;
/// A course flown as two legs is up to 2.0% longer, and the slanted directions up to 1.1% slower.
const MARGIN_FACTOR: f64 = 1.035;
/// Of a leg, in map squares: both ends are known to a whole square, and each start from rest costs about 0.2.
const MARGIN: f64 = 1.5;
/// The home until the log shows where the first launch was.
const FIRST_SYSTEM: Point = Point { x: 125, y: 100 };
/// A rate learned from the log is used only within these bounds of the measured one, and after this many squares.
const BELIEVED: std::ops::RangeInclusive<f64> = 0.9..=1.6;
const LEARN_FROM: f64 = 12.0;
pub const MOST_STOPS: usize = 12;

pub fn frames_per_tenth(engine_class: i32) -> Option<i32> {
    FRAMES_PER_TENTH.get(usize::try_from(engine_class - 1).ok()?).copied()
}

/// Cubic metres to a map square.
fn measured(engine_class: i32) -> Option<f64> {
    frames_per_tenth(engine_class).map(|frames| 0.1 / frames as f64 / SQUARES_PER_FRAME)
}

/// What this playthrough's own trips took.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Learned {
    pub per_unit: f64,
    pub distance: f64,
    pub fuel: f64,
    pub trips: i32,
}
say::fields!(Learned { per_unit, distance, fuel, trips });

/// From leaving a system to entering one. A real course is never shorter than the straight line, so the rate can only come out
/// a little high.
fn learn(events: &[Event]) -> Option<Learned> {
    let mut all = Learned { per_unit: 0.0, distance: 0.0, fuel: 0.0, trips: 0 };
    let mut trip: Option<(Point, f64, f64)> = None;
    for e in events {
        match &e.body {
            Body::ShipChanged { .. } => {
                all = Learned { per_unit: 0.0, distance: 0.0, fuel: 0.0, trips: 0 };
                trip = None;
            }
            // What a meeting costs is not known.
            Body::Broke { .. } | Body::Docked {} | Body::Launched {} | Body::EncounterStart {} => trip = None,
            Body::Jumped { .. } => trip = e.at.galaxy.zip(e.at.fuel).map(|(here, fuel)| (here, fuel, 0.0)),
            body => {
                if let (Some((here, _, distance)), Some(now)) = (&mut trip, e.at.galaxy) {
                    *distance += here.far(now);
                    *here = now;
                }
                if let Body::EnteredSystem { .. } = body {
                    if let (Some((_, before, distance)), Some(now)) = (trip.take(), e.at.fuel) {
                        if before >= now && distance > 0.0 {
                            all.distance += distance;
                            all.fuel += before - now;
                            all.trips += 1;
                        }
                    }
                }
            }
        }
    }
    (all.trips > 0).then(|| Learned { per_unit: all.fuel / all.distance, ..all })
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Source {
    Log,
    Measured,
    /// The engines are not known: class 1.
    Assumed,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct FuelRule {
    pub per_unit: f64,
    pub source: Source,
}

impl FuelRule {
    pub fn new(engine_class: Option<i32>, learned: Option<Learned>) -> FuelRule {
        let known = engine_class.and_then(measured);
        let rate = known.unwrap_or(0.1 / FRAMES_PER_TENTH[0] as f64 / SQUARES_PER_FRAME);
        let believed = learned.filter(|l| l.distance >= LEARN_FROM && BELIEVED.contains(&(l.per_unit / rate)));
        match believed {
            Some(l) => FuelRule { per_unit: l.per_unit, source: Source::Log },
            None => FuelRule { per_unit: rate, source: if known.is_some() { Source::Measured } else { Source::Assumed } },
        }
    }

    /// With the margin.
    pub fn fuel_for(&self, distance: f64) -> f64 {
        if distance > 0.0 { self.per_unit * (distance * MARGIN_FACTOR + MARGIN) } else { 0.0 }
    }
}

/// The longest leg this fuel covers.
pub fn reach_one_way(fuel: f64, rule: &FuelRule) -> f64 {
    ((fuel / rule.per_unit - MARGIN) / MARGIN_FACTOR).max(0.0)
}

/// Where the ship can go and still get home: an ellipse with the ship and home as its foci.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Reach {
    /// The way there and home together.
    pub sum: f64,
    /// The farthest such place from the ship, and how far it is in every direction.
    pub farthest: f64,
    pub everywhere: f64,
}

/// None when even the way home is out of reach.
pub fn reach_with_return(ship: Point, fuel: f64, home: Point, rule: &FuelRule) -> Option<Reach> {
    let d = ship.far(home);
    if d == 0.0 {
        let r = reach_one_way(fuel / 2.0, rule);
        return (r > 0.0).then_some(Reach { sum: 2.0 * r, farthest: r, everywhere: r });
    }
    let sum = (fuel / rule.per_unit - 2.0 * MARGIN) / MARGIN_FACTOR;
    (sum >= d).then_some(Reach { sum, farthest: (sum + d) / 2.0, everywhere: (sum - d) / 2.0 })
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Verdict {
    /// There and home again, with this much fuel left.
    Return { left: f64 },
    /// There, with this much left, and this much short of getting home.
    OneWay { left: f64, short: f64 },
    /// This many squares beyond reach.
    Out { short: f64 },
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Trip {
    pub distance: f64,
    pub fuel_there: f64,
    pub fuel_back: f64,
    pub verdict: Verdict,
}

pub fn trip(ship: Point, fuel: f64, to: Point, home: Point, rule: &FuelRule) -> Trip {
    let distance = ship.far(to);
    let (fuel_there, fuel_back) = (rule.fuel_for(distance), rule.fuel_for(to.far(home)));
    let left = fuel - fuel_there;
    let verdict = if left >= fuel_back {
        Verdict::Return { left: left - fuel_back }
    } else if left >= 0.0 {
        Verdict::OneWay { left, short: fuel_back - left }
    } else {
        Verdict::Out { short: distance - reach_one_way(fuel, rule) }
    };
    Trip { distance, fuel_there, fuel_back, verdict }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Leg {
    pub from: Point,
    pub to: Point,
    pub distance: f64,
    pub fuel: f64,
    /// In the tank on arrival, below 0 where the fuel does not reach.
    pub left: f64,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Plan {
    pub legs: Vec<Leg>,
    pub distance: f64,
    pub fuel: f64,
    pub left: f64,
}

impl Plan {
    /// The first leg the fuel does not cover.
    pub fn first_short(&self) -> Option<usize> {
        self.legs.iter().position(|l| l.left < 0.0)
    }
}

/// The way through the stops in order.
pub fn plan(ship: Point, fuel: f64, stops: impl IntoIterator<Item = Point>, rule: &FuelRule) -> Plan {
    let mut out = Plan { legs: Vec::new(), distance: 0.0, fuel: 0.0, left: fuel };
    let mut from = ship;
    for to in stops {
        let distance = from.far(to);
        let takes = rule.fuel_for(distance);
        out.distance += distance;
        out.fuel += takes;
        out.left = fuel - out.fuel;
        out.legs.push(Leg { from, to, distance, fuel: takes, left: out.left });
        from = to;
    }
    out
}

/// Clockwise from up the map.
pub const COMPASS: [&str; 16] = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];

/// Which of the ship's 16 directions to fly.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Course {
    pub degrees: f64,
    pub direction: usize,
    /// The one to alternate with, where the way lies between two of them.
    pub other: Option<usize>,
}

pub fn course(from: Point, to: Point) -> Option<Course> {
    let (dx, dy) = ((to.x - from.x) as f64, (to.y - from.y) as f64);
    if from == to {
        return None;
    }
    let degrees = dx.atan2(dy).to_degrees().rem_euclid(360.0);
    let exact = degrees / 22.5;
    let nearest = (exact + 0.5).floor();
    let off = exact - nearest;
    let direction = nearest as usize % 16;
    let other = (direction + if off >= 0.0 { 1 } else { 15 }) % 16;
    Some(Course { degrees, direction, other: (off.abs() * 22.5 > 3.0).then_some(other) })
}

/// In hyperspace the fuel left no longer covers the way home. Elsewhere none is burnt.
pub fn home_out_of_reach(ship: Point, fuel: f64, home: Point, rule: &FuelRule) -> bool {
    fuel < rule.fuel_for(ship.far(home))
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum HomeIs {
    /// The player chose it.
    Player,
    /// The system of the first launch.
    Starport,
    Default,
}

/// What the player plans: a function of the log.
#[derive(Clone, Debug, PartialEq)]
pub struct Route {
    pub stops: Vec<Point>,
    pub home: Point,
    pub home_is: HomeIs,
    /// The part saved for.
    pub buy: Option<String>,
    /// The last one bought, and the game's hour then: going back before it brings the mark back.
    pub bought: Option<(String, Option<i32>)>,
    pub learned: Option<Learned>,
}

pub fn route(events: &[Event]) -> Route {
    let mut stops: Vec<Point> = Vec::new();
    let (mut chosen, mut starport) = (None, None);
    let (mut buy, mut bought) = (None, None);
    for e in events {
        match &e.body {
            Body::GoalSet { buy: id } => (buy, bought) = (Some(id.clone()), None),
            Body::GoalDropped {} => (buy, bought) = (None, None),
            Body::GoalBought { buy: id } => (buy, bought) = (None, Some((id.clone(), e.at.hours))),
            Body::Launched {} => starport = starport.or(e.at.galaxy),
            Body::RouteAdded { x, y } if stops.len() < MOST_STOPS => stops.push(at(*x, *y)),
            Body::RouteRemoved { at: n, x, y } => {
                let meant = at(*x, *y);
                let there = usize::try_from(*n).ok().filter(|&n| stops.get(n) == Some(&meant));
                if let Some(n) = there.or_else(|| stops.iter().position(|&s| s == meant)) {
                    stops.remove(n);
                }
            }
            Body::RouteCleared {} => stops.clear(),
            Body::HomeSet { x, y } => chosen = Some(at(*x, *y)),
            Body::HomeReset {} => chosen = None,
            // The plan moves on by itself.
            Body::EnteredSystem { system } => stops.retain(|s| system.0.is_none_or(|here| s.far(here) > VISIT_RADIUS)),
            _ => {}
        }
    }
    let (home, home_is) = match (chosen, starport) {
        (Some(home), _) => (home, HomeIs::Player),
        (None, Some(home)) => (home, HomeIs::Starport),
        _ => (FIRST_SYSTEM, HomeIs::Default),
    };
    Route { stops, home, home_is, buy, bought, learned: learn(events) }
}
