// SPDX-License-Identifier: GPL-3.0-only
//! "Last time": what the session before did, from the playthrough's log.

use crate::event::{Body, Event};
use crate::leads::Lead;
use crate::numbers::from_iso;
use crate::point::Point;
use std::collections::BTreeSet;

/// A longer gap in play, in milliseconds, ends a session.
const GAP: f64 = 30.0 * 60e3;
/// The page shows the recap by itself after this long away.
pub const AFTER: f64 = 60.0 * 60e3;
const LEADS: usize = 3;
const LINES: usize = 5;

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Counts {
    pub systems_entered: i32,
    pub distinct_systems: i32,
    pub landings: i32,
    pub planets_orbited: i32,
    pub planets_scanned: i32,
    pub messages: i32,
}
say::fields!(Counts { systems_entered, distinct_systems, landings, planets_orbited, planets_scanned, messages });

#[derive(Clone, Debug, PartialEq)]
pub struct Line {
    pub text: String,
    pub stardate: Option<String>,
}
say::fields!(Line { text, stardate });

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Change {
    pub start: f64,
    pub end: f64,
}
say::fields!(Change { start, end });

#[derive(Clone, Debug, PartialEq)]
pub struct Recap {
    /// In milliseconds since 1970.
    pub start: f64,
    pub end: f64,
    pub duration_ms: f64,
    /// Some events carry no time of their own.
    pub approximate: bool,
    /// From the session's end to the next one's start, or to now.
    pub away_ms: f64,
    pub stardate_start: Option<String>,
    pub stardate_end: Option<String>,
    /// Where it ended: "starport", "system", "orbit", "surface", "hyperspace" or "encounter".
    pub place: Option<&'static str>,
    pub at: Option<Point>,
    /// The planet's place in its system's table, where it ended at one.
    pub planet: Option<i32>,
    pub counts: Counts,
    pub balance: Option<Change>,
    pub fuel: Option<Change>,
    /// The newest open ones.
    pub leads: Vec<Lead>,
    pub lines: Vec<Line>,
}
say::fields!(Recap {
    start, end, duration_ms, approximate, away_ms, stardate_start, stardate_end, place, at, planet, counts, balance, fuel, leads, lines
});

struct Session {
    from: usize,
    to: usize,
    start: f64,
    end: f64,
    exact: bool,
}

/// What the player did to leads and plans is no play.
fn sessions(events: &[Event]) -> Vec<Session> {
    let mut out: Vec<Session> = Vec::new();
    for (n, e) in events.iter().enumerate() {
        if e.body.is_plan() || matches!(e.body, Body::LeadMarked { .. } | Body::LeadNote { .. } | Body::LeadAdded { .. }) {
            continue;
        }
        let t = e.t.or_else(|| from_iso(&e.session)).unwrap_or(0.0);
        match out.last_mut().filter(|s| t - s.end <= GAP) {
            Some(s) => {
                s.to = n;
                s.end = s.end.max(t);
                s.exact &= e.t.is_some();
            }
            None => out.push(Session { from: n, to: n, start: t, end: t, exact: e.t.is_some() }),
        }
    }
    out
}

/// Where the ship is after an event.
fn place_after(body: &Body) -> Option<&'static str> {
    Some(match body {
        Body::Docked {} => "starport",
        Body::Launched {} | Body::EnteredSystem { .. } | Body::LeftOrbit { .. } => "system",
        Body::Jumped { .. } => "hyperspace",
        Body::Orbited { .. } | Body::LiftedOff {} => "orbit",
        Body::Landed { .. } => "surface",
        Body::EncounterStart {} => "encounter",
        _ => return None,
    })
}

/// A return to the title is how a session mostly stops and does not move the ship. Any other break does, so the place before
/// it is not trusted.
fn ended(events: &[Event]) -> (Option<&'static str>, Option<i32>) {
    let mut meeting_over = false;
    for e in events.iter().rev() {
        match &e.body {
            Body::Broke { reason, .. } if reason == "returned_to_title" => {}
            Body::Broke { .. } => break,
            Body::EncounterEnd {} => meeting_over = true,
            Body::EncounterStart {} if meeting_over => {}
            body => {
                let planet = match body {
                    Body::Orbited { planet } => planet.index,
                    Body::Landed { planet, .. } => planet.0.as_ref().and_then(|p| p.index),
                    _ => None,
                };
                if let Some(place) = place_after(body) {
                    return (Some(place), planet);
                }
            }
        }
    }
    (None, None)
}

fn count(events: &[Event]) -> Counts {
    let mut out = Counts::default();
    let (mut systems, mut orbited, mut scanned) = (BTreeSet::new(), BTreeSet::new(), BTreeSet::new());
    let mut last = None;
    for e in events {
        match &e.body {
            Body::EnteredSystem { system } => {
                out.systems_entered += 1;
                systems.extend(system.0);
            }
            Body::Landed { .. } => out.landings += 1,
            Body::Orbited { planet } => _ = orbited.insert(&planet.key),
            Body::Readout { planet, .. } => _ = scanned.insert(&planet.key),
            Body::TextLine { message, .. } => {
                out.messages += (last != Some(*message) || *message == 0) as i32;
                last = Some(*message);
            }
            _ => {}
        }
    }
    out.distinct_systems = systems.len() as i32;
    out.planets_orbited = orbited.len() as i32;
    out.planets_scanned = scanned.len() as i32;
    out
}

/// The last finished session: the newest, or the one before it while the newest still goes on.
pub fn recap(events: &[Event], leads: &[Lead], now: f64) -> Option<Recap> {
    let all = sessions(events);
    let newest = all.last()?;
    let ongoing = now - newest.end <= GAP;
    let s = if ongoing { all.len().checked_sub(2).map(|n| &all[n])? } else { newest };
    let events = &events[s.from..=s.to];
    let (place, planet) = ended(events);
    fn ends<T>(events: &[Event], pick: impl Fn(&Event) -> Option<T>) -> Option<(T, T)> {
        events.iter().find_map(&pick).zip(events.iter().rev().find_map(&pick))
    }
    let change = |(start, end): (f64, f64)| Change { start, end };
    let balance = ends(events, |e| e.at.money.map(|m| m as f64)).or_else(|| {
        // Lines without the ship's figures.
        let of = |e: &Event| if let Body::BalanceChanged { delta, balance } = e.body { Some((balance - delta, balance)) } else { None };
        ends(events, of).map(|(first, last)| (first.0 as f64, last.1 as f64))
    });
    let (stardate_start, stardate_end) = ends(events, |e| e.at.stardate.clone()).unzip();
    let mut open: Vec<Lead> = leads.iter().filter(|l| l.is_open()).cloned().collect();
    open.sort_by_key(|l| std::cmp::Reverse(l.seq));
    open.truncate(LEADS);
    let said = |e: &Event| {
        let Body::TextLine { text, .. } = &e.body else { return None };
        Some(Line { text: text.clone(), stardate: e.at.stardate.clone() })
    };
    let mut lines: Vec<Line> = events.iter().rev().filter_map(said).take(LINES).collect();
    lines.reverse();
    Some(Recap {
        start: s.start,
        end: s.end,
        duration_ms: s.end - s.start,
        approximate: !s.exact,
        away_ms: if ongoing { newest.start } else { now } - s.end,
        stardate_start,
        stardate_end,
        place,
        at: events.iter().rev().find_map(|e| e.at.galaxy),
        planet,
        counts: count(events),
        balance: balance.map(change),
        fuel: ends(events, |e| e.at.fuel).map(change),
        leads: open,
        lines,
    })
}
