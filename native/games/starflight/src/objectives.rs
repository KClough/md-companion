// SPDX-License-Identifier: GPL-3.0-only
//! A list of goals over a game that has none. A goal is known once the playthrough's log shows that the game gave the player
//! the knowledge behind it, and done once the log shows the step was taken, or when the player says so.

use crate::addresses::Addresses;
use crate::coordinates::{find, Find};
use crate::event::{flag_name, Body, Event};
use crate::leads::{Lead, VISIT_RADIUS};
use crate::objectives_data::GOALS;
use crate::point::Point;
use crate::stars::Star;
use crate::state::item_held;

/// Text of the cartridge: its address in revision 01 and its length.
pub type Span = (i32, i32);

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Cond {
    All(&'static [Cond]),
    /// The one met first counts.
    Any(&'static [Cond]),
    /// From the first event of the playthrough.
    Start,
    /// A message holds this text.
    Text(i32, i32),
    /// A star system near the pair of coordinates in this text was entered: which pair of it.
    Visit(Span, usize),
    /// Landed near the place this text names.
    Land(i32, i32),
    /// This star's system was entered, or launched into.
    System(usize),
    /// Something happened, perhaps on one screen of the game.
    Did(&'static str, Option<&'static str>),
    /// Money came in on this screen.
    Gained(&'static str),
    Named,
    Crew(i32),
    Assigned(i32),
    Trained,
    // From the game's own record of the story.
    Item(i32),
    /// A place, or any, has a mark: 0 for the first, 1 for the second.
    Place(Option<i32>, usize),
    Flag(usize),
    Surface(i32),
    Cargo(i32),
}

impl Cond {
    fn is_from_memory(&self) -> bool {
        matches!(self, Cond::Item(_) | Cond::Place(..) | Cond::Flag(_) | Cond::Surface(_) | Cond::Cargo(_))
    }
}

pub struct Objective {
    /// Its group and a number.
    pub id: &'static str,
    pub title: &'static str,
    pub body: &'static str,
    pub hints: &'static [&'static str],
    pub unlock: Cond,
    /// None: only the player can say that it is done.
    pub complete: Option<Cond>,
    /// Messages whose leads belong to it.
    pub leads: &'static [Span],
}

/// Text as the log keeps it: capitals, digits and signs, and one space for whatever else.
fn plain(text: &str) -> String {
    let text: String = text.chars().map(|c| if (' '..'`').contains(&c) { c } else { ' ' }).collect();
    crate::coordinates::tidy(&text)
}

/// Empty when the cartridge holds no text there.
fn phrase(rom: &[u8], a: &Addresses, (at, length): Span) -> String {
    let from = usize::try_from(a.code(at)).unwrap_or(usize::MAX);
    let bytes = rom.get(from..).and_then(|rest| rest.get(..length as usize)).unwrap_or(&[]);
    let text = if bytes.iter().all(|b| (0x20..0x7f).contains(b)) { String::from_utf8_lossy(bytes) } else { "".into() };
    plain(&text)
}

/// When something in the log happened.
#[derive(Clone, Debug, PartialEq)]
struct When {
    seq: i32,
    stardate: Option<String>,
}

/// A condition without parts, with what it needs of the cartridge.
struct Leaf {
    cond: Cond,
    phrase: String,
    place: Option<Find>,
    system: Option<Point>,
    met: Option<When>,
}

impl Leaf {
    fn is_met_by(&self, e: &Event, message: &str) -> bool {
        let near = |here: Point| self.place.as_ref().and_then(|p| p.system).is_some_and(|there| there.far(here) <= VISIT_RADIUS);
        let entered = match &e.body {
            Body::EnteredSystem { system } => system.0,
            Body::Launched {} => e.at.galaxy,
            _ => None,
        };
        let on = |screen: &str| e.at.screen.as_deref() == Some(screen);
        let (ship, crew, story) = match &e.body {
            Body::Broke { ship, crew, story, .. } => (ship.as_ref(), crew.as_ref(), story.as_ref()),
            Body::ShipChanged { ship } => (ship.as_ref(), None, None),
            Body::CrewChanged { crew } => (None, crew.as_ref(), None),
            Body::StoryState { story } => (None, None, Some(story)),
            _ => (None, None, None),
        };
        match self.cond {
            Cond::All(_) | Cond::Any(_) => false,
            Cond::Start => true,
            Cond::Text(..) => matches!(e.body, Body::TextLine { .. }) && !self.phrase.is_empty() && message.contains(&self.phrase),
            Cond::Visit(..) => entered.is_some_and(near),
            Cond::System(_) => entered.is_some() && entered == self.system,
            Cond::Land(..) => match (&e.body, &self.place) {
                (Body::Landed { planet, site, .. }, Some(place)) => {
                    let there = planet.0.as_ref().zip(site.0).zip(place.site.as_ref());
                    there.is_some_and(|((planet, landed), site)| site.is_near(landed) && (place.system.is_none() || near(planet.system)))
                }
                _ => false,
            },
            Cond::Did(name, screen) => e.body.name() == name && screen.is_none_or(on),
            Cond::Gained(screen) => matches!(e.body, Body::BalanceChanged { delta: 1.., .. }) && on(screen),
            Cond::Named => ship.is_some_and(|s| s.named),
            Cond::Crew(count) => crew.is_some_and(|c| c.count >= count),
            Cond::Assigned(count) => crew.is_some_and(|c| c.assigned >= count),
            Cond::Trained => crew.is_some_and(|c| c.trained),
            Cond::Item(n) => match (&e.body, story) {
                (_, Some(story)) => story.items.get(n as usize).is_some_and(|&state| item_held(n, state)),
                (Body::ItemChanged { item, from, to }, _) => *item == n && (item_held(n, *from) || item_held(n, *to)),
                _ => false,
            },
            Cond::Place(place, mark) => match (&e.body, story) {
                (_, Some(story)) => story.marks[mark].iter().any(|&p| place.is_none_or(|q| p == q)),
                (Body::PlaceMarked { place: p, mark: m }, _) => m == ["a", "b"][mark] && place.is_none_or(|q| *p == q),
                _ => false,
            },
            Cond::Flag(n) => match (&e.body, story) {
                (_, Some(story)) => story.flags[n] != 0,
                (Body::StoryFlag { flag, value }, _) => flag == flag_name(n) && *value != 0,
                _ => false,
            },
            Cond::Surface(n) => matches!(e.body, Body::Landed { place: Some(place), .. } if place == n),
            Cond::Cargo(n) => matches!(e.body, Body::CargoChanged { element, from, to, .. } if element == n && to > from),
        }
    }
}

#[derive(Clone, Debug, PartialEq)]
struct Done {
    when: When,
    /// The events that show it; None when the player said so.
    by: Option<Vec<i32>>,
    from_memory: bool,
}

#[derive(Clone, Debug, Default)]
struct Status {
    known: Option<(When, Vec<i32>)>,
    done: Option<Done>,
    /// The player said that it is not done, at this event.
    unticked: Option<i32>,
    hints: Vec<i32>,
}

/// Fed the events of a log in order.
pub struct Objectives {
    leaves: Vec<Leaf>,
    /// The texts of each goal's leads.
    leads: Vec<Vec<String>>,
    status: Vec<Status>,
    /// The message under way: its address and its text so far.
    message: Option<(i64, String)>,
}

fn sorted(hits: &[When]) -> Vec<i32> {
    let mut out: Vec<i32> = hits.iter().map(|w| w.seq).collect();
    out.sort_unstable();
    out.dedup();
    out
}

fn latest(hits: &[When]) -> Option<&When> {
    hits.iter().max_by_key(|w| w.seq)
}

/// A long message is looked at from here on back.
const LONGEST: usize = 6000;

impl Objectives {
    pub fn new(rom: &[u8], a: &Addresses, stars: &[Star]) -> Objectives {
        fn collect(cond: Cond, out: &mut Vec<Cond>) {
            match cond {
                Cond::All(all) | Cond::Any(all) => all.iter().for_each(|&c| collect(c, out)),
                _ if !out.contains(&cond) => out.push(cond),
                _ => {}
            }
        }
        let mut conds = Vec::new();
        GOALS.iter().flat_map(|g| [Some(g.unlock), g.complete]).flatten().for_each(|c| collect(c, &mut conds));
        let leaf = |cond: Cond| {
            let (span, n) = match cond {
                Cond::Text(at, length) | Cond::Land(at, length) => (Some((at, length)), 0),
                Cond::Visit(span, n) => (Some(span), n),
                _ => (None, 0),
            };
            let phrase = span.map_or(String::new(), |s| phrase(rom, a, s));
            let place = find(&[&phrase]).into_iter().nth(n);
            let system = if let Cond::System(n) = cond { stars.get(n).map(Star::place) } else { None };
            Leaf { cond, phrase, place, system, met: None }
        };
        let texts = |g: &Objective| g.leads.iter().map(|&s| phrase(rom, a, s)).filter(|p| !p.is_empty()).collect();
        Objectives {
            leaves: conds.into_iter().map(leaf).collect(),
            leads: GOALS.iter().map(texts).collect(),
            status: vec![Status::default(); GOALS.len()],
            message: None,
        }
    }

    /// When a condition was met: one event for each of its parts.
    fn hits(&self, cond: &Cond, memory: bool) -> Option<Vec<When>> {
        match cond {
            Cond::All(all) => all.iter().map(|c| self.hits(c, memory)).collect::<Option<Vec<_>>>().map(|h| h.concat()),
            Cond::Any(any) => any.iter().filter_map(|c| self.hits(c, memory)).min_by_key(|h| latest(h).map(|w| w.seq)),
            leaf if !memory && leaf.is_from_memory() => None,
            leaf => self.leaves.iter().find(|l| l.cond == *leaf)?.met.clone().map(|w| vec![w]),
        }
    }

    pub fn push(&mut self, e: &Event) {
        let when = When { seq: e.seq, stardate: e.at.stardate.clone() };
        if let Body::TextLine { message, text, .. } = &e.body {
            let text = plain(text);
            let mut all = match self.message.take().filter(|m| m.0 == *message && *message != 0) {
                Some((_, before)) => before + " " + &text,
                None => text,
            };
            all.drain(..all.len().saturating_sub(LONGEST));
            self.message = Some((*message, all));
        }
        let message = self.message.as_ref().map_or("", |m| &m.1);
        let mut news = false;
        for leaf in self.leaves.iter_mut().filter(|l| l.met.is_none()) {
            if leaf.is_met_by(e, message) {
                leaf.met = Some(when.clone());
                news = true;
            }
        }
        match &e.body {
            Body::ObjectiveMarked { objective, done } => self.mark(objective, *done, when),
            Body::ObjectiveHint { objective, hint } => {
                let status = GOALS.iter().zip(&mut self.status).find(|(g, s)| g.id == objective && s.known.is_some());
                if let Some((_, s)) = status.filter(|(_, s)| !s.hints.contains(hint)) {
                    s.hints.push(*hint);
                    s.hints.sort_unstable();
                }
                return;
            }
            _ if !news => return,
            _ => {}
        }
        for (n, goal) in GOALS.iter().enumerate() {
            if self.status[n].known.is_none() {
                let hits = self.hits(&goal.unlock, true);
                self.status[n].known = hits.and_then(|h| Some((latest(&h)?.clone(), sorted(&h))));
            }
            let Some((since, _)) = self.status[n].known.clone().filter(|_| self.status[n].done.is_none()) else { continue };
            let Some(cond) = &goal.complete else { continue };
            let Some(hits) = self.hits(cond, true) else { continue };
            let Some(last) = latest(&hits).cloned() else { continue };
            // What the player unticked after the evidence came stays so.
            if self.status[n].unticked.is_some_and(|at| at >= last.seq) {
                continue;
            }
            let without = self.hits(cond, false).and_then(|h| latest(&h).map(|w| w.seq));
            self.status[n].done = Some(Done {
                by: Some(sorted(&hits)),
                from_memory: without.is_none_or(|seq| seq > last.seq),
                // Evidence from before the goal was known counts from when it became known.
                when: if last.seq >= since.seq { last } else { since },
            });
        }
    }

    fn mark(&mut self, id: &str, done: bool, when: When) {
        let Some((_, s)) = GOALS.iter().zip(&mut self.status).find(|(g, _)| g.id == id) else { return };
        if !done {
            s.unticked = Some(when.seq);
            s.done = None;
        } else if s.known.is_some() && s.done.is_none() {
            s.done = Some(Done { when, by: None, from_memory: false });
        }
    }

    /// The goals that are known, and only the hints the player asked for.
    pub fn view(&self, leads: &[Lead]) -> Vec<ObjectiveView> {
        let leads: Vec<(&str, String, String)> = leads.iter().map(|l| (&*l.id, plain(&l.message), plain(&l.text))).collect();
        let known = GOALS.iter().zip(&self.status).zip(&self.leads);
        known
            .filter_map(|((goal, status), texts)| {
                let (since, learned_from) = status.known.clone()?;
                let done = status.done.as_ref();
                let named = |l: &&(&str, String, String)| texts.iter().any(|t| l.1.contains(t) && t.contains(&l.2));
                let hint = |&n: &i32| goal.hints.get(usize::try_from(n - 1).ok()?).map(|h| Hint { n, text: h.to_string() });
                Some(ObjectiveView {
                    id: goal.id,
                    group: goal.id.split('-').next().unwrap_or(""),
                    done: done.is_some(),
                    title: goal.title.into(),
                    body: goal.body.into(),
                    learned_from,
                    known_since: since.stardate,
                    done_how: done.map(|d| if d.by.is_some() { "game" } else { "player" }),
                    done_since: done.and_then(|d| d.when.stardate.clone()),
                    done_by: done.and_then(|d| d.by.clone()).unwrap_or_default(),
                    from_memory: done.is_some_and(|d| d.from_memory),
                    tick_only: goal.complete.is_none(),
                    hint_count: goal.hints.len(),
                    hints: status.hints.iter().filter_map(hint).collect(),
                    leads: leads.iter().filter(named).map(|l| l.0.to_string()).collect(),
                })
            })
            .collect()
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Hint {
    /// From 1.
    pub n: i32,
    pub text: String,
}
say::fields!(Hint { n, text });

#[derive(Clone, Debug, PartialEq)]
pub struct ObjectiveView {
    pub id: &'static str,
    /// "start", "main" or "side".
    pub group: &'static str,
    pub done: bool,
    pub title: String,
    pub body: String,
    /// The events that made it known, by their numbers in the log.
    pub learned_from: Vec<i32>,
    pub known_since: Option<String>,
    /// "game" or "player".
    pub done_how: Option<&'static str>,
    pub done_since: Option<String>,
    pub done_by: Vec<i32>,
    /// Shown by the game's own record, not by text or places.
    pub from_memory: bool,
    pub tick_only: bool,
    pub hint_count: usize,
    pub hints: Vec<Hint>,
    /// By their ids.
    pub leads: Vec<String>,
}

impl say::Say for ObjectiveView {
    fn say(&self, at: &str, out: &mut String) {
        let state = if self.done { "done" } else { "active" };
        let fields: [(&str, &dyn say::Say); 15] = [
            ("id", &self.id),
            ("group", &self.group),
            ("state", &state),
            ("title", &self.title),
            ("body", &self.body),
            ("learned_from", &self.learned_from),
            ("known_since", &self.known_since),
            ("done_how", &self.done_how),
            ("done_since", &self.done_since),
            ("done_by", &self.done_by),
            ("from_memory", &self.from_memory),
            ("tick_only", &self.tick_only),
            ("hint_count", &self.hint_count),
            ("hints", &self.hints),
            ("leads", &self.leads),
        ];
        say::named(fields.map(|(name, value)| (name.to_string(), value)).to_vec(), at, out)
    }
}
