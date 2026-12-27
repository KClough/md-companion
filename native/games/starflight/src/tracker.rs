// SPDX-License-Identifier: GPL-3.0-only
//! Tells what happened between two looks at work RAM, together with what the game's text routines were heard to say.
//!
//! A break in time, such as a saved state or another playthrough, is found first, and nothing else is told across one: so
//! loading an earlier moment can never look like a sale or a jump.

use crate::cartridge::Cartridge;
use crate::coordinates::{hash, tidy};
use crate::event::{flag_name, Above, Body, Context, Fitted, Manned, Null, Planet};
use crate::point::{at, Point};
use crate::screen::{readout_shown, readouts, surface_position, SurfacePosition, PLANES};
use crate::state::{follows_call, planet_minerals, Class, Object, State, Story, Unreadable, FUEL};
use crate::talk::Told;
use crate::travel::MATCH;
use shared::Bytes;
use std::collections::HashMap;

/// More hours than this between two looks mean that another moment was loaded.
const MOST_HOURS: i32 = 2;
/// Frames the ship must be still, with the game's flag for an orbit, before it counts as one: the flag is up already while
/// the ship flies in.
const ORBIT_AFTER: i64 = 60;
/// Frames a system's table must stay the same before it is noted.
const SYSTEM_AFTER: i64 = 30;
/// Frames the screen must stay the same before it is read, so that text half typed is never noted.
const SCREEN_AFTER: i64 = 24;
/// Who calls the routine that wraps lines: the viewer of the starport's notices, and the message box in flight.
const WRAPPERS: [(i32, &str); 2] = [(0x0169fa, "notice"), (0x002434, "message")];
/// Who draws the fixed layout of a room.
const LAYOUTS: [(i32, &str); 3] =
    [(0x013edc, "starport.personnel"), (0x013fb0, "starport.shipConstruction"), (0x014076, "starport.tradeDepot")];

/// What is heard of the game between two looks.
pub enum Heard {
    /// Another moment was loaded.
    Jump,
    /// The name of the playthrough, empty at the title.
    Playthrough(String),
    Told(Told),
    /// One of the two planes with text, as it is now.
    Plane(usize, Vec<u8>),
}

/// The game now, with what only its past tells.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Tracked {
    pub now: State,
    /// Kept through a meeting.
    pub last_galaxy: Option<Point>,
    /// Which playthrough this is, empty before a game has begun.
    pub campaign: String,
    pub campaign_tagged: bool,
    /// The planet in orbit, and that or the one landed on.
    pub planet: Option<Planet>,
    pub last_planet: Option<Planet>,
    /// Where the cursor of the landing site stands, or the ship or the vehicle on the ground.
    pub surface: Option<SurfacePosition>,
}

type Table = (Point, Vec<Object>);

#[derive(Default)]
struct Printed {
    /// The pieces printed in one frame, by the row of the screen: where each stands and its text.
    rows: Vec<(i32, Vec<(i32, String)>)>,
    frame: i64,
}

pub struct Tracker {
    last: Option<Tracked>,
    last_galaxy: Option<Point>,
    room: Option<&'static str>,
    frame: i64,
    planes: [Option<Vec<u8>>; 2],
    changed_at: Option<i64>,
    read_at: Option<i64>,
    /// The last reading, and whether its readouts were told.
    screen: Option<(Vec<String>, bool)>,
    surface: Option<SurfacePosition>,
    planet: Option<Planet>,
    last_planet: Option<Planet>,
    known: Vec<Planet>,
    tag: String,
    jumped: bool,
    printed: Printed,
    /// Where the line after the last one begins, and its message.
    next_line: Option<u32>,
    message: u32,
    story: Option<Story>,
    /// The story is to be told whole, and what it was at the last look.
    story_due: bool,
    story_seen: Option<Story>,
    still: Option<(Point, i64)>,
    systems: HashMap<Point, Table>,
    system_seen: Option<(Point, Table, i64)>,
}

fn fitted(s: &State) -> Option<Fitted> {
    s.ship.as_ref().map(|s| Fitted {
        named: !s.name.trim().is_empty(),
        engine: s.engine_class,
        shield: s.shield_class,
        armor: s.armor_class,
        weapon: s.weapon_id,
        pods: s.cargo_pods,
    })
}

fn manned(s: &State, before: Option<&State>) -> Manned {
    let learnt = |c: &crate::state::Member| {
        let was = before.iter().flat_map(|b| &b.crew).find(|p| p.slot == c.slot && p.name == c.name);
        was.is_some_and(|was| c.skills.0.iter().zip(&was.skills.0).any(|(now, was)| now > was))
    };
    Manned {
        count: s.crew.len() as i32,
        assigned: s.crew.iter().filter(|c| c.station.is_some()).count() as i32,
        trained: s.crew.iter().any(learnt),
    }
}

fn broke(reason: &str) -> Option<Body> {
    Some(Body::Broke { reason: reason.into(), ship: None, crew: None, story: None })
}

/// Two words or more in capitals that end in a stop: menus, labels and figures do not.
fn is_sentence(line: &str) -> bool {
    let Some(words) = line.strip_suffix(['.', '!', '?']) else { return false };
    let is_letter = |c: char| c.is_ascii_uppercase() || c.is_ascii_digit();
    words.starts_with(is_letter) && words.contains(' ') && words.chars().all(|c| is_letter(c) || " ,'-".contains(c))
}

fn characters(bytes: &[u8]) -> String {
    bytes.iter().map(|&b| if (32..0x60).contains(&b) { b as char } else { ' ' }).collect()
}

impl Default for Tracker {
    fn default() -> Self {
        Tracker {
            last: None,
            last_galaxy: None,
            room: None,
            frame: 0,
            planes: [None, None],
            changed_at: None,
            read_at: None,
            screen: None,
            surface: None,
            planet: None,
            last_planet: None,
            known: Vec::new(),
            tag: String::new(),
            jumped: false,
            printed: Printed::default(),
            next_line: None,
            message: 0,
            story: None,
            story_due: true,
            story_seen: None,
            still: None,
            systems: HashMap::new(),
            system_seen: None,
        }
    }
}

impl Tracker {
    /// What the playthrough's log holds, in place of another's.
    pub fn remember(&mut self, planets: impl Iterator<Item = Planet>, systems: impl Iterator<Item = (Point, Table)>) {
        for planet in planets {
            if !self.known.iter().any(|k| k.key == planet.key) {
                self.known.push(planet);
            }
        }
        self.systems = systems.collect();
    }

    /// For a ship that is on the ground since before the program was started: nothing in work RAM says on which planet.
    pub fn restore_last_planet(&mut self, planet: Planet) {
        self.last_planet.get_or_insert(planet);
    }

    /// The planet at a place of a system. Its place in the system's table comes first, for that does not depend on where the
    /// ship stopped.
    fn planet_at(&mut self, system: Point, here: Point, objects: &[Object]) -> Planet {
        let near = objects.iter().filter(|o| o.index > 0 && o.place().far(here) <= MATCH);
        let object = near.min_by(|a, b| a.place().far(here).total_cmp(&b.place().far(here)));
        let (place, key) = match object {
            Some(o) => (o.place(), format!("{}:p{}", system.key(), o.index)),
            None => (here, format!("{}:{}", system.key(), here.key())),
        };
        let like = |k: &&Planet| k.system == system && at(k.x, k.y).far(place) <= MATCH && (object.is_none() || k.index.is_none());
        let known = self.known.iter().find(|k| k.key == key).or_else(|| self.known.iter().find(like));
        if let Some(known) = known {
            return known.clone();
        }
        let planet = Planet { system, x: place.x, y: place.y, key, index: object.map(|o| o.index) };
        self.known.push(planet.clone());
        planet
    }

    fn context(&self) -> Context {
        let now = self.last.as_ref().map(|t| &t.now);
        let ship = now.and_then(|n| n.ship.as_ref());
        let date = now.and_then(|n| n.stardate.as_ref());
        Context {
            frame: self.frame,
            stardate: date.map(|d| d.text.clone()),
            hours: date.map(|d| d.hours_elapsed),
            galaxy: self.last_galaxy,
            screen: now.and_then(|n| n.location.screen).map(String::from),
            fuel: ship.map(|s| s.fuel),
            money: ship.map(|s| s.balance as i64),
        }
    }

    fn broken(&self, now: &State, campaign: &str) -> Option<Body> {
        let Some(last) = &self.last else { return broke("first_snapshot") };
        let hours = |s: &State| s.stardate.as_ref().map(|d| d.hours_elapsed);
        let passed = hours(now).zip(hours(&last.now)).map_or(0, |(now, was)| now - was);
        match () {
            _ if !last.campaign.is_empty() && !campaign.is_empty() && last.campaign != campaign => broke("campaign_changed"),
            _ if last.now.location.class != Class::Title && now.location.class == Class::Title => broke("returned_to_title"),
            _ if self.jumped => broke("state_restored"),
            _ if passed < 0 => broke("time_went_back"),
            _ if passed > MOST_HOURS => broke("time_jumped"),
            _ => None,
        }
    }

    /// The story's part of a look. Across a break only the whole of it is told, never differences.
    fn story(&mut self, story: Result<Story, Unreadable>, broke: Option<&mut Body>, on_ground: bool) -> Vec<Body> {
        let mut out = Vec::new();
        let is_break = broke.is_some();
        if is_break {
            (self.story, self.story_due, self.story_seen) = (None, true, None);
        }
        let story = match story {
            Ok(story) => story,
            Err(Unreadable::Title) if !is_break => {
                (self.story, self.story_due, self.story_seen) = (None, true, None);
                return out;
            }
            Err(_) => return out,
        };
        let told = Story { fuel: [0; 2], ..story.clone() };
        if self.story_due {
            if let Some(Body::Broke { story: place, .. }) = broke {
                *place = Some(told);
            } else if self.story_seen.as_ref() == Some(&told) {
                // A game that is being loaded copies it over several frames, so two looks must agree.
                out.push(Body::StoryState { story: told });
            } else {
                self.story_seen = Some(told);
                return out;
            }
            (self.story, self.story_due, self.story_seen) = (Some(story), false, None);
            return out;
        }
        let Some(was) = self.story.replace(story.clone()) else { return out };
        let items = was.items.iter().zip(&story.items).enumerate().filter(|(_, (from, to))| from != to);
        out.extend(items.map(|(n, (&from, &to))| Body::ItemChanged { item: n as i32, from, to }));
        for (mark, (had, has)) in ["a", "b"].iter().zip(was.marks.iter().zip(&story.marks)) {
            let new = has.iter().filter(|p| !had.contains(p));
            out.extend(new.map(|&place| Body::PlaceMarked { place, mark: mark.to_string() }));
        }
        let flags = was.flags.iter().zip(&story.flags).enumerate().filter(|(_, (was, now))| was != now);
        out.extend(flags.map(|(n, (_, &value))| Body::StoryFlag { flag: flag_name(n).into(), value }));
        // In flight the fuel falls all the time: only a rise on the ground is told.
        for (hold, (&from, &to)) in ["hold", "vehicle"].iter().zip(was.fuel.iter().zip(&story.fuel)).filter(|(_, (from, to))| on_ground && to > from) {
            out.push(Body::CargoChanged { element: FUEL as i32, hold: hold.to_string(), from, to });
        }
        out
    }

    /// One look at work RAM, in order.
    pub fn look(&mut self, frame: i64, rom: &[u8], ram: &[u8], c: &Cartridge) -> (Tracked, Vec<(Body, Context)>) {
        self.frame = frame;
        let mut now = State::read(rom, ram, c);
        let captain = now.ship.as_ref().map_or("", |s| &s.captain);
        let campaign = match (&*self.tag, captain) {
            (_, "") => String::new(),
            ("", captain) => captain.to_string(),
            (tag, captain) => format!("{tag}-{captain}"),
        };
        let mut broke = self.broken(&now, &campaign);
        self.jumped = false;
        if broke.is_some() {
            // These belong to the time that was left.
            (self.last_galaxy, self.next_line, self.room) = (None, None, None);
            (self.planet, self.last_planet, self.surface, self.screen, self.still) = (None, None, None, None, None);
        }
        let (class, screen) = (now.location.class, now.location.screen);
        // A room is known by the layout it drew last.
        if screen == Some("starport.room") && self.room.is_some() {
            now.location.screen = self.room;
        }
        if class != Class::Starport || screen == Some("starport.corridor") {
            self.room = None;
        }
        self.last_galaxy = now.location.galaxy.or(self.last_galaxy);

        // Before the captain has a name there is no log to hold the story.
        let story = if campaign.is_empty() { Err(Unreadable::Title) } else { Story::read(ram, c.a) };
        let before = self.last.take();
        let was = before.as_ref().map(|t| &t.now);
        let on_ground = class == Class::Surface && was.is_some_and(|w| w.location.class == Class::Surface);
        let story = self.story(story, broke.as_mut(), on_ground);

        let mut out = Vec::new();
        let is_break = broke.is_some();
        let new_play = matches!(&broke, Some(Body::Broke { reason, .. }) if reason == "campaign_changed" || reason == "returned_to_title");
        if let Some(mut body) = broke {
            if let (Body::Broke { ship, crew, .. }, true) = (&mut body, now.ship.is_some()) {
                (*ship, *crew) = (fitted(&now), Some(manned(&now, None)));
            }
            out.push(body);
        } else if let Some(was) = was {
            self.changes(&mut out, was, &now, ram, c);
        }
        out.extend(story);
        self.orbit(&mut out, &now, is_break);
        if new_play {
            self.systems.clear();
        }
        self.system(&mut out, &now, is_break, c);
        self.read_screen(&mut out, &now, rom, ram, c);

        let on_planet = class == Class::Surface || now.location.in_orbit;
        if !on_planet {
            self.surface = None;
        }
        if !matches!(class, Class::Surface | Class::System) {
            self.last_planet = None;
        }
        let tracked = Tracked {
            now,
            last_galaxy: self.last_galaxy,
            campaign,
            campaign_tagged: !self.tag.is_empty(),
            planet: self.planet.clone(),
            last_planet: self.last_planet.clone(),
            surface: self.surface.clone(),
        };
        self.last = Some(tracked.clone());
        let context = self.context();
        let mut told: Vec<_> = out.into_iter().map(|body| (body, context.clone())).collect();
        if frame != self.printed.frame {
            told.extend(self.reports());
        }
        (tracked, told)
    }

    fn changes(&self, out: &mut Vec<Body>, was: &State, now: &State, ram: &[u8], c: &Cartridge) {
        use Class::*;
        match (was.location.class, now.location.class) {
            (Starport, System) => out.push(Body::Launched {}),
            (System, Starport) => out.push(Body::Docked {}),
            (System, Hyperspace) => out.push(Body::Jumped { from: Null(was.location.galaxy) }),
            (Hyperspace, System) => out.push(Body::EnteredSystem { system: Null(now.location.galaxy) }),
            (System, Surface) => out.push(Body::Landed {
                planet: Null(self.last_planet.clone()),
                site: Null(now.location.landing_site),
                place: Some(ram.u16(c.a.at.place_landed)),
            }),
            (Surface, System) => out.push(Body::LiftedOff {}),
            _ => {}
        }
        if let Some(planet) = self.planet.as_ref().filter(|_| !now.location.in_orbit && now.location.class != Surface) {
            out.push(Body::LeftOrbit { planet: planet.clone() });
        }
        let meets = |s: &State| s.location.screen == Some("encounter");
        match (meets(was), meets(now)) {
            (false, true) => out.push(Body::EncounterStart {}),
            (true, false) => out.push(Body::EncounterEnd {}),
            _ => {}
        }
        if let (Some(old), Some(new)) = (&was.ship, &now.ship) {
            if old.balance != new.balance {
                out.push(Body::BalanceChanged { delta: new.balance as i64 - old.balance as i64, balance: new.balance as i64 });
            }
            let old = crate::state::Ship { balance: new.balance, fuel: new.fuel, ..old.clone() };
            if old != *new {
                out.push(Body::ShipChanged { ship: fitted(now) });
            }
        }
        if was.crew != now.crew {
            out.push(Body::CrewChanged { crew: Some(manned(now, Some(was))) });
        }
    }

    /// In orbit the ship is held at the planet's place, which says which planet it is.
    fn orbit(&mut self, out: &mut Vec<Body>, now: &State, is_break: bool) {
        let l = &now.location;
        if self.still.map(|s| s.0) != l.in_system {
            self.still = l.in_system.map(|here| (here, self.frame));
        }
        let still = self.still.filter(|s| l.in_orbit && s.0.x > 0 && self.frame - s.1 >= ORBIT_AFTER);
        if let (Some((here, _)), Some(system)) = (still, l.galaxy.filter(|g| g.x > 0)) {
            let is_other = |p: &Planet| p.system != system || at(p.x, p.y).far(here) > MATCH;
            if let Some(left) = self.planet.take_if(|p| is_other(p)).filter(|_| !is_break) {
                out.push(Body::LeftOrbit { planet: left });
            }
            if self.planet.is_none() {
                let planet = self.planet_at(system, here, &l.system_objects);
                (self.planet, self.last_planet) = (Some(planet.clone()), Some(planet.clone()));
                out.push(Body::Orbited { planet });
            }
        }
        if !l.in_orbit && l.class != Class::Surface {
            self.planet = None;
        }
    }

    /// What the system holds. Just after a launch the system's place can still be an old one, so it must be a star's.
    fn system(&mut self, out: &mut Vec<Body>, now: &State, is_break: bool, c: &Cartridge) {
        let l = &now.location;
        let at_star = |p: &Point| c.stars.is_empty() || c.stars.iter().any(|s| s.place() == *p);
        let here = l.galaxy.filter(|p| !is_break && l.class == Class::System && at_star(p));
        let (Some(here), Some((star, planets))) = (here, l.system_objects.split_first().filter(|(star, _)| star.index == 0)) else {
            self.system_seen = None;
            return;
        };
        let table = (star.place(), planets.to_vec());
        match &self.system_seen {
            Some((at, seen, since)) if *at == here && *seen == table => {
                if self.frame - since >= SYSTEM_AFTER && self.systems.get(&here) != Some(&table) {
                    self.systems.insert(here, table.clone());
                    out.push(Body::SystemSeen { system: here, star: table.0, planets: table.1 });
                }
            }
            _ => self.system_seen = Some((here, table, self.frame)),
        }
    }

    fn read_screen(&mut self, out: &mut Vec<Body>, now: &State, rom: &[u8], ram: &[u8], c: &Cartridge) {
        let due = |changed: &i64| self.read_at.is_none_or(|read| read < *changed) && self.frame - changed >= SCREEN_AFTER;
        if let Some(font) = c.font.as_ref().filter(|_| self.changed_at.as_ref().is_some_and(due)) {
            self.read_at = Some(self.frame);
            let rows: Vec<String> = font.read(&self.planes, now.font_base).iter().map(|r| r.trim_end().to_string()).collect();
            self.surface = surface_position(&rows);
            self.screen = Some((rows, false));
        }
        // Also when the planet is known only after its text.
        let (Some(planet), Some((rows, told))) = (&self.planet, &mut self.screen) else { return };
        if std::mem::replace(told, true) {
            return;
        }
        let found = readouts(rows);
        let scanned = planet.index.filter(|_| !found.is_empty() || readout_shown(rows));
        if let Some((place, elements)) = scanned.and_then(|n| planet_minerals(rom, ram, c.a, n)) {
            out.push(Body::Minerals { id: format!("{}|minerals", planet.key), planet: planet.clone(), place, elements });
        }
        for (label, value) in found.into_iter().flat_map(|r| r.values.into_iter().map(move |v| (r.label.clone(), v))) {
            out.push(Body::Readout { id: format!("{}|{label}|{value}", planet.key), planet: planet.clone(), label, value });
        }
    }

    fn ram_id(text: &str, context: &Context) -> String {
        format!("ram:{}", hash(&format!("{text}|{}", context.hours.map_or(String::new(), |h| h.to_string()))))
    }

    /// The pieces printed in one frame as lines, of which only whole sentences are kept.
    fn reports(&mut self) -> Vec<(Body, Context)> {
        let context = self.context();
        let line = |(row, mut pieces): (i32, Vec<(i32, String)>)| {
            pieces.sort_by_key(|p| p.0);
            let text = tidy(&pieces.into_iter().map(|p| p.1).collect::<Vec<_>>().join(" "));
            is_sentence(&text).then(|| {
                let id = Self::ram_id(&text, &context);
                (Body::TextLine { id, message: row as i64, source: Above("report".into()), text }, context.clone())
            })
        };
        std::mem::take(&mut self.printed.rows).into_iter().filter_map(line).collect()
    }

    /// Something heard, in order.
    pub fn hear(&mut self, frame: i64, heard: Heard, rom: &[u8], c: &Cartridge) -> Vec<(Body, Context)> {
        self.frame = frame;
        match heard {
            Heard::Jump => {
                self.jumped = true;
                (self.next_line, self.room) = (None, None);
            }
            Heard::Playthrough(tag) => self.tag = tag,
            Heard::Plane(n, bytes) => {
                self.planes[n] = Some(bytes);
                self.changed_at = Some(frame);
                // The last reading was at a later frame than that of the moment that was loaded.
                self.read_at = self.read_at.filter(|&read| read < frame);
            }
            Heard::Told(Told::Layout { caller, .. }) => {
                let room = LAYOUTS.iter().find(|l| c.a.code(l.0) == caller as i32);
                self.room = room.map(|l| l.1).or(self.room);
            }
            Heard::Told(Told::Print { place, text, .. }) => {
                let done = if frame != self.printed.frame { self.reports() } else { Vec::new() };
                self.printed.frame = frame;
                let text = characters(&text);
                if !text.trim().is_empty() {
                    let (row, column) = ((place & 0xfff) >> 7, (place & 0x7f) >> 1);
                    match self.printed.rows.iter_mut().find(|r| r.0 == row) {
                        Some((_, pieces)) => pieces.push((column, text)),
                        None => self.printed.rows.push((row, vec![(column, text)])),
                    }
                }
                return done;
            }
            Heard::Told(Told::Line { start, next, stack, text, .. }) => {
                let text = characters(&text).trim().to_string();
                // Each line of a message begins where the last one stopped.
                if self.next_line != Some(start) {
                    self.message = start;
                }
                self.next_line = Some(next);
                if text.is_empty() {
                    return Vec::new();
                }
                let caller = |v: &u32| WRAPPERS.iter().find(|w| c.a.code(w.0) == *v as i32).map(|w| w.1);
                let known = stack.iter().find(|v| caller(v).is_some() || follows_call(rom, **v)).and_then(caller);
                let context = self.context();
                let id = if start < 0x40_0000 { format!("rom:{start:06x}") } else { Self::ram_id(&text, &context) };
                let source = Above(known.unwrap_or("unknown").into());
                return vec![(Body::TextLine { id, message: self.message as i64, source, text }, context)];
            }
        }
        Vec::new()
    }
}

/// Where in video memory the planes with text are.
pub fn plane(vram: &[u8], n: usize) -> &[u8] {
    vram.get(PLANES[n]..PLANES[n] + crate::screen::PLANE_BYTES).unwrap_or(&[])
}
