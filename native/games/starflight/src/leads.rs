// SPDX-License-Identifier: GPL-3.0-only
//! Leads: places the game's messages point to, found in the lines of the playthrough's log, and what the player did with
//! them. They are derived anew each time the log changes, so loading an earlier moment never doubles one.

use crate::coordinates::{find, hash, tidy, Site};
use crate::event::{Body, Event, LeadState};
use crate::point::{at, Point};

/// Entering a star system this near visits a lead.
pub const VISIT_RADIUS: f64 = 2.0;
/// Flying over it in hyperspace does so within this.
const PASS_RADIUS: f64 = 1.5;

#[derive(Clone, Debug, PartialEq)]
pub struct Lead {
    pub id: String,
    /// The player added it.
    pub manual: bool,
    /// None for a place on a planet heard of without its system.
    pub system: Option<Point>,
    pub planet: Option<i32>,
    pub site: Option<Site>,
    /// The place, its sentence and the whole message, as the game showed them.
    pub text: String,
    pub sentence: String,
    pub message: String,
    pub stardate: Option<String>,
    pub heard_at: Option<Point>,
    pub seq: i32,
    pub state: LeadState,
    /// "player", "entered", "landed", "passed", or "here": heard while there.
    pub state_by: Option<&'static str>,
    pub state_stardate: Option<String>,
    pub note: String,
}

impl say::Say for LeadState {
    fn say(&self, at: &str, out: &mut String) {
        self.name().say(at, out)
    }
}
say::fields!(Lead {
    id, manual, system, planet, site, text, sentence, message, stardate, heard_at, seq, state, state_by, state_stardate, note
});

impl Lead {
    pub fn is_open(&self) -> bool {
        self.state == LeadState::New
    }

    fn set(&mut self, state: LeadState, by: &'static str, e: &Event) {
        let told = state != LeadState::New;
        self.state = state;
        self.state_by = told.then_some(by);
        self.state_stardate = e.at.stardate.clone().filter(|_| told);
    }

    fn is_near(&self, place: Point, radius: f64) -> bool {
        self.system.is_some_and(|s| s.far(place) <= radius)
    }
}

pub fn manual_id(place: Point) -> String {
    format!("g:{}@manual", place.key())
}

/// The lines of one message. Lines with the same address belong together.
struct Message<'a> {
    from: i64,
    /// A message heard again after loading an earlier moment has the same key.
    key: String,
    lines: Vec<(&'a str, &'a Event)>,
    ids: Vec<String>,
}

impl Message<'_> {
    /// The whole message is read again with each line, because a later one can change what an earlier one meant: what it no
    /// longer supports is taken back.
    fn scan(&mut self, leads: &mut Vec<Lead>) {
        let lines: Vec<&str> = self.lines.iter().map(|l| l.0).collect();
        let finds = find(&lines);
        let ids: Vec<String> = finds.iter().map(|f| f.id(&self.key)).collect();
        leads.retain(|l| !self.ids.contains(&l.id) || ids.contains(&l.id));
        let message = tidy(&lines.join(" "));
        for (find, id) in finds.into_iter().zip(&ids) {
            if let Some(known) = leads.iter_mut().find(|l| l.id == *id) {
                known.sentence = find.sentence;
                known.message = message.clone();
                known.site = known.site.take().or(find.site);
                known.planet = known.planet.or(find.planet);
                continue;
            }
            let heard = self.lines[find.line].1;
            let mut lead = Lead {
                id: id.clone(),
                manual: false,
                system: find.system,
                planet: find.planet,
                site: find.site,
                text: find.text,
                sentence: find.sentence,
                message: message.clone(),
                stardate: heard.at.stardate.clone(),
                heard_at: heard.at.galaxy,
                seq: heard.seq,
                state: LeadState::New,
                state_by: None,
                state_stardate: None,
                note: String::new(),
            };
            // A message about the system the ship is in is nowhere to go.
            if lead.site.is_none() && heard.at.galaxy.is_some_and(|here| lead.is_near(here, VISIT_RADIUS)) {
                lead.set(LeadState::Visited, "here", heard);
            }
            leads.push(lead);
        }
        self.ids = ids;
    }
}

/// The key of the message that a line of text belongs to.
pub fn message_key(id: &str, message: i64, text: &str) -> String {
    if id.starts_with("rom:") { format!("m{message:x}") } else { format!("t{}", hash(text)) }
}

pub fn derive(events: &[Event]) -> Vec<Lead> {
    let mut leads: Vec<Lead> = Vec::new();
    let mut open: Option<Message> = None;
    for e in events {
        match &e.body {
            Body::TextLine { id, message, text, .. } => {
                let mut now = open.take().filter(|m| m.from == *message && *message != 0).unwrap_or_else(|| Message {
                    from: *message,
                    key: message_key(id, *message, text),
                    lines: Vec::new(),
                    ids: Vec::new(),
                });
                now.lines.push((text, e));
                now.scan(&mut leads);
                open = Some(now);
            }
            Body::EnteredSystem { system } => {
                let Some(system) = system.0 else { continue };
                for l in leads.iter_mut().filter(|l| l.is_open() && l.site.is_none() && l.is_near(system, VISIT_RADIUS)) {
                    l.set(LeadState::Visited, "entered", e);
                }
            }
            Body::Landed { planet, site, .. } => {
                let (Some(planet), Some(landed)) = (&planet.0, site.0) else { continue };
                for l in leads.iter_mut().filter(|l| l.is_open() && l.is_near(planet.system, VISIT_RADIUS)) {
                    if l.site.as_ref().is_some_and(|s| s.is_near(landed)) {
                        l.set(LeadState::Visited, "landed", e);
                    }
                }
            }
            Body::LeadMarked { lead, state, auto } => {
                if let Some(l) = leads.iter_mut().find(|l| l.id == *lead) {
                    // What the player put aside stays so.
                    if auto.is_none() || l.state != LeadState::Dismissed {
                        l.set(*state, if auto.is_some() { "passed" } else { "player" }, e);
                    }
                }
            }
            Body::LeadNote { lead, note } => {
                if let Some(l) = leads.iter_mut().find(|l| l.id == *lead) {
                    l.note = note.clone();
                }
            }
            Body::LeadAdded { lead, x, y, note } => {
                if let Some(l) = leads.iter_mut().find(|l| l.id == *lead) {
                    l.set(LeadState::New, "", e);
                    if !note.is_empty() {
                        l.note = note.clone();
                    }
                    continue;
                }
                leads.push(Lead {
                    id: lead.clone(),
                    manual: true,
                    system: Some(at(*x, *y)),
                    planet: None,
                    site: None,
                    text: at(*x, *y).key(),
                    sentence: String::new(),
                    message: String::new(),
                    stardate: e.at.stardate.clone(),
                    heard_at: e.at.galaxy,
                    seq: e.seq,
                    state: LeadState::New,
                    state_by: None,
                    state_stardate: None,
                    note: note.clone(),
                });
            }
            _ => {}
        }
    }
    leads
}

/// Open leads that the ship is over now, in hyperspace.
pub fn passed(leads: &[Lead], here: Point) -> impl Iterator<Item = &Lead> {
    leads.iter().filter(move |l| l.is_open() && l.site.is_none() && l.is_near(here, PASS_RADIUS))
}
