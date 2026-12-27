// SPDX-License-Identifier: GPL-3.0-only
//! Everything the pages draw from, as text to compare.

use crate::choosing::Choice;
use crate::colony::Colony;
use crate::event::{Body, Event};
use crate::goal::Goal;
use crate::leads::Lead;
use crate::objectives::ObjectiveView;
use crate::perils::Perils;
use crate::planner::{HomeIs, Route};
use crate::point::Point;
use crate::recap::Recap;
use crate::session::{journal, Open};
use crate::tracker::Tracked;
use crate::travel::{KnownPlanet, System};
use say::Say;
use std::collections::BTreeMap;

/// Values under names of their own.
struct Group<'a>(Vec<(&'static str, &'a dyn Say)>);

impl Say for Group<'_> {
    fn say(&self, at: &str, out: &mut String) {
        say::named(self.0.iter().map(|(name, value)| (name.to_string(), *value)).collect(), at, out)
    }
}

#[derive(Default)]
pub struct Views {
    state: Option<State>,
    campaign: Option<Campaign>,
    goal: Option<Goal>,
    perils: Option<Perils>,
}
say::fields!(Views { state, campaign, goal, perils });

impl Views {
    pub fn of(o: &mut Open) -> Views {
        let (now, stars, goal) = (o.now, o.cartridge.stars.clone(), o.goal());
        let meta = o.log().map(|log| log.meta.clone());
        let others = meta.map_or(0, |meta| o.shelf.others(&meta));
        let campaign = o.log().map(|log| Campaign {
            campaign: log.meta.key.clone(),
            captain: log.meta.label.clone(),
            tagged: log.meta.tagged,
            is_new: log.is_new && log.events.len() < 3,
            created_at: log.meta.created_at.clone(),
            others,
            now,
            leads: log.leads().to_vec(),
            recap: log.recap(now),
            plan: log.route().clone(),
            travel: log.travel(&stars).to_vec(),
            objectives: log.objectives(),
            journal: journal(&log.events).cloned().collect(),
            last_known: log.events.iter().rev().find_map(|e| e.at.galaxy),
            last_fuel: log.events.iter().rev().find_map(|e| e.at.fuel),
        });
        let state = o.state.clone().map(|now| State { now, choice: o.choice.clone(), colony: o.colony.clone() });
        Views { state, campaign, goal, perils: o.cartridge.perils.clone() }
    }
}

struct State {
    now: Tracked,
    choice: Option<Choice>,
    colony: Option<Colony>,
}

impl Say for State {
    fn say(&self, at: &str, out: &mut String) {
        let (t, s) = (&self.now, &self.now.now);
        let text = Group(vec![("font_base", &s.font_base)]);
        let fields: Vec<(&str, &dyn Say)> = vec![
            ("location", &s.location),
            ("stardate", &s.stardate),
            ("ship", &s.ship),
            ("vehicle", &s.vehicle),
            ("trade", &s.trade),
            ("combat", &s.combat),
            ("minerals", &s.minerals),
            ("crew", &s.crew),
            ("posts", &s.posts),
            ("text", &text),
            ("last_galaxy", &t.last_galaxy),
            ("campaign", &t.campaign),
            ("campaign_tagged", &t.campaign_tagged),
            ("planet", &t.planet),
            ("last_planet", &t.last_planet),
            ("surface", &t.surface),
            ("choice", &self.choice),
            ("colony", &self.colony),
        ];
        Group(fields).say(at, out)
    }
}

struct Campaign {
    campaign: String,
    captain: String,
    tagged: bool,
    is_new: bool,
    created_at: String,
    others: i32,
    now: u64,
    journal: Vec<Event>,
    leads: Vec<Lead>,
    recap: Option<Recap>,
    plan: Route,
    travel: Vec<System>,
    objectives: Vec<ObjectiveView>,
    last_known: Option<Point>,
    last_fuel: Option<f64>,
}

impl Say for Campaign {
    fn say(&self, at: &str, out: &mut String) {
        let sum = |of: fn(&System) -> i32| self.travel.iter().map(of).sum::<i32>();
        let (count, visited, known) = (self.travel.len(), sum(|s| s.visited), sum(|s| s.known));
        let totals = Group(vec![("systems", &count), ("planets_visited", &visited), ("planets_known", &known)]);
        let travel = Group(vec![("systems", &self.travel), ("totals", &totals)]);
        let fields: Vec<(&str, &dyn Say)> = vec![
            ("campaign", &self.campaign),
            ("captain", &self.captain),
            ("tagged", &self.tagged),
            ("is_new", &self.is_new),
            ("created_at", &self.created_at),
            ("other_logs_for_captain", &self.others),
            ("now", &self.now),
            ("journal", &self.journal),
            ("leads", &self.leads),
            ("recap", &self.recap),
            ("plan", &self.plan),
            ("travel", &travel),
            ("objectives", &self.objectives),
            ("last_known", &self.last_known),
            ("last_fuel", &self.last_fuel),
        ];
        Group(fields).say(at, out)
    }
}

impl Say for Event {
    fn say(&self, at: &str, out: &mut String) {
        let Body::TextLine { id, message, source, text } = &self.body else { return };
        let kind = self.body.name();
        let fields: Vec<(&str, &dyn Say)> = vec![
            ("type", &kind),
            ("id", id),
            ("message", message),
            ("source", &source.0),
            ("text", text),
            ("seq", &self.seq),
            ("t", &self.t),
            ("session", &self.session),
            ("frame", &self.at.frame),
            ("stardate", &self.at.stardate),
            ("hours_elapsed", &self.at.hours),
            ("galaxy", &self.at.galaxy),
            ("screen", &self.at.screen),
            ("fuel", &self.at.fuel),
            ("money", &self.at.money),
        ];
        Group(fields).say(at, out)
    }
}

impl Say for Route {
    fn say(&self, at: &str, out: &mut String) {
        let source = match self.home_is {
            HomeIs::Player => "player",
            HomeIs::Starport => "starport",
            HomeIs::Default => "default",
        };
        let home = Group(vec![("x", &self.home.x), ("y", &self.home.y), ("source", &source)]);
        let bought = self.bought.as_ref().map(|(buy, hour)| Group(vec![("buy", buy), ("hour", hour)]));
        let fields: Vec<(&str, &dyn Say)> =
            vec![("stops", &self.stops), ("home", &home), ("buy", &self.buy), ("bought", &bought), ("learned", &self.learned)];
        Group(fields).say(at, out)
    }
}

impl Say for KnownPlanet {
    fn say(&self, at: &str, out: &mut String) {
        let minerals = self.minerals.as_ref().map(|(place, elements)| Group(vec![("place", place), ("elements", elements)]));
        let readouts: BTreeMap<&String, &Vec<String>> = self.readouts.iter().map(|(label, values)| (label, values)).collect();
        let fields: Vec<(&str, &dyn Say)> = vec![
            ("key", &self.key),
            ("index", &self.index),
            ("number", &self.number),
            ("x", &self.x),
            ("y", &self.y),
            ("state", &self.state),
            ("orbits", &self.orbits),
            ("first_orbit", &self.first_orbit),
            ("last_orbit", &self.last_orbit),
            ("landings", &self.landings),
            ("last_landing", &self.last_landing),
            ("minerals", &minerals),
            ("readouts", &readouts),
        ];
        Group(fields).say(at, out)
    }
}
