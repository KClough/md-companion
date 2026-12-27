// SPDX-License-Identifier: GPL-3.0-only
//! What happens in a playthrough, as its log keeps it: one line of JSON for each event. The names and their order are those
//! of earlier versions, so that a log can be carried over.

use crate::point::Point;
use crate::state::{Object, Story};
use serde_json::Value;

/// The version of the lines.
const SCHEMA: i32 = 1;
/// What wrote a line, where the event names no source of its own.
const WRITER: &str = "page";

/// A planet by where it is: its star system, and the place the ship is held at in orbit.
#[derive(Clone, Debug, PartialEq)]
pub struct Planet {
    pub system: Point,
    pub x: i32,
    pub y: i32,
    pub key: String,
    /// Its place in the system's table, 1 for the first, where the table could be read.
    pub index: Option<i32>,
}
say::fields!(Planet { system, x, y, key, index });

/// How the ship is fitted.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Fitted {
    pub named: bool,
    pub engine: i32,
    pub shield: i32,
    pub armor: i32,
    pub weapon: i32,
    pub pods: i32,
}

/// The crew in numbers. `trained`: this change raised a skill of someone who was aboard before.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Manned {
    pub count: i32,
    pub assigned: i32,
    pub trained: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum LeadState {
    New,
    Visited,
    Dismissed,
}

const LEAD_STATES: [(LeadState, &str); 3] =
    [(LeadState::New, "new"), (LeadState::Visited, "visited"), (LeadState::Dismissed, "dismissed")];

impl LeadState {
    pub fn name(self) -> &'static str {
        LEAD_STATES[self as usize].1
    }
}

/// A value of an event's field.
trait Field: Sized {
    /// None: the field is left out.
    fn json(&self) -> Option<String>;
    fn read(value: &Value) -> Option<Self>;
}

macro_rules! numbers {
    ($($t:ty),*) => {$(impl Field for $t {
        fn json(&self) -> Option<String> {
            Some(self.to_string())
        }
        fn read(value: &Value) -> Option<Self> {
            value.as_f64().map(|n| n as $t)
        }
    })*};
}
numbers!(i32, i64, f64);

impl Field for bool {
    fn json(&self) -> Option<String> {
        Some(self.to_string())
    }
    fn read(value: &Value) -> Option<Self> {
        value.as_bool()
    }
}

impl Field for String {
    fn json(&self) -> Option<String> {
        serde_json::to_string(self).ok()
    }
    fn read(value: &Value) -> Option<Self> {
        value.as_str().map(String::from)
    }
}

impl Field for LeadState {
    fn json(&self) -> Option<String> {
        Some(format!("\"{}\"", self.name()))
    }
    fn read(value: &Value) -> Option<Self> {
        LEAD_STATES.iter().find(|s| value == s.1).map(|s| s.0)
    }
}

impl<T: Field> Field for Vec<T> {
    fn json(&self) -> Option<String> {
        Some(format!("[{}]", self.iter().filter_map(T::json).collect::<Vec<_>>().join(",")))
    }
    fn read(value: &Value) -> Option<Self> {
        value.as_array()?.iter().map(T::read).collect()
    }
}

/// Null where there is none.
#[derive(Clone, Debug, PartialEq)]
pub struct Null<T>(pub Option<T>);

impl<T: Field> Field for Null<T> {
    fn json(&self) -> Option<String> {
        self.0.as_ref().map_or(Some("null".into()), T::json)
    }
    fn read(value: &Value) -> Option<Self> {
        Some(Null(T::read(value)))
    }
}

/// Left out where there is none.
impl<T: Field> Field for Option<T> {
    fn json(&self) -> Option<String> {
        self.as_ref().and_then(T::json)
    }
    fn read(value: &Value) -> Option<Self> {
        Some(T::read(value))
    }
}

/// Written with every line's own fields, before the event's.
#[derive(Clone, Debug, PartialEq)]
pub struct Above(pub String);

impl Field for Above {
    fn json(&self) -> Option<String> {
        None
    }
    fn read(value: &Value) -> Option<Self> {
        String::read(value).map(Above)
    }
}

/// An object of these fields, in this order.
macro_rules! object {
    ($t:ident { $($field:ident),* }) => {
        impl Field for $t {
            fn json(&self) -> Option<String> {
                let mut out = Fields::default();
                $(out.add(stringify!($field), &self.$field);)*
                Some(out.object())
            }
            fn read(value: &Value) -> Option<Self> {
                Some($t { $($field: Field::read(&value[stringify!($field)])?),* })
            }
        }
    };
}
object!(Point { x, y });
object!(Object { index, x, y });
object!(Planet { system, x, y, key, index });
object!(Fitted { named, engine, shield, armor, weapon, pods });
object!(Manned { count, assigned, trained });

const FLAGS: [&str; 3] = ["f1", "f2", "f3"];

/// Without the fuel, which the story's summary never held.
impl Field for Story {
    fn json(&self) -> Option<String> {
        let (mut out, mut flags) = (Fields::default(), Fields::default());
        out.add("items", &self.items);
        out.add("a", &self.marks[0]);
        out.add("b", &self.marks[1]);
        for (name, flag) in FLAGS.iter().zip(&self.flags) {
            flags.add(name, flag);
        }
        out.text("flags", &flags.object());
        Some(out.object())
    }
    fn read(value: &Value) -> Option<Self> {
        value.as_object()?;
        let list = |name: &str| Field::read(&value[name]).unwrap_or_default();
        let flag = |name: &str| Field::read(&value["flags"][name]).unwrap_or_default();
        Some(Story { items: list("items"), marks: [list("a"), list("b")], flags: FLAGS.map(flag), fuel: [0; 2] })
    }
}

#[derive(Default)]
struct Fields(String);

impl Fields {
    fn text(&mut self, name: &str, json: &str) {
        let comma = if self.0.is_empty() { "" } else { "," };
        self.0 += &format!("{comma}\"{name}\":{json}");
    }

    fn add(&mut self, name: &str, value: &impl Field) {
        if let Some(json) = value.json() {
            self.text(name, &json);
        }
    }

    fn object(self) -> String {
        format!("{{{}}}", self.0)
    }
}

macro_rules! events {
    ($($(#[$doc:meta])* $kind:ident $name:literal { $($field:ident $key:literal: $t:ty),* })*) => {
        #[derive(Clone, Debug, PartialEq)]
        pub enum Body {
            $($(#[$doc])* $kind { $($field: $t),* },)*
        }

        impl Body {
            pub fn name(&self) -> &'static str {
                match self {
                    $(Body::$kind { .. } => $name,)*
                }
            }

            fn write(&self, out: &mut Fields) {
                match self {
                    $(Body::$kind { $($field),* } => { $(out.add($key, $field);)* })*
                }
            }

            fn read(line: &Value) -> Option<Body> {
                Some(match line["type"].as_str()? {
                    $($name => Body::$kind { $($field: Field::read(&line[$key])?),* },)*
                    _ => return None,
                })
            }
        }
    };
}

events! {
    /// The game's time did not simply go on: a saved state, a rewind, another playthrough.
    Broke "state_discontinuity" { reason "reason": String, ship "ship": Option<Fitted>, crew "crew": Option<Manned>, story "story": Option<Story> }
    /// The story's record, where the break before it could not carry it.
    StoryState "story_state" { story "story": Story }
    ItemChanged "item_changed" { item "item": i32, from "from": i32, to "to": i32 }
    /// `mark` is "a" or "b".
    PlaceMarked "place_marked" { place "place": i32, mark "mark": String }
    StoryFlag "story_flag" { flag "flag": String, value "value": i32 }
    /// The fuel's element rose in the hold or the vehicle on a planet.
    CargoChanged "cargo_changed" { element "element": i32, hold "where": String, from "from": i32, to "to": i32 }
    Launched "launched" {}
    Docked "docked" {}
    /// Left a star system for hyperspace.
    Jumped "jumped" { from "from": Null<Point> }
    EnteredSystem "entered_system" { system "system": Null<Point> }
    /// What a star system holds: once for each, and again only when it differs.
    SystemSeen "system_seen" { system "system": Point, star "star": Point, planets "planets": Vec<Object> }
    Landed "landed" { planet "planet": Null<Planet>, site "site": Null<Point>, place "place": Option<i32> }
    LiftedOff "lifted_off" {}
    Orbited "orbited" { planet "planet": Planet }
    LeftOrbit "left_orbit" { planet "planet": Planet }
    /// A value of the scan on the screen.
    Readout "readout" { id "id": String, planet "planet": Planet, label "label": String, value "value": String }
    /// The place number and the elements of a planet that was scanned.
    Minerals "minerals" { id "id": String, planet "planet": Planet, place "place": i32, elements "elements": Vec<i32> }
    EncounterStart "encounter_start" {}
    EncounterEnd "encounter_end" {}
    BalanceChanged "balance_changed" { delta "delta": i64, balance "balance": i64 }
    CrewChanged "crew_changed" { crew "crew": Option<Manned> }
    ShipChanged "ship_changed" { ship "ship": Option<Fitted> }
    /// `id` begins with "rom:" for text from the cartridge, else with "ram:". `message`: where its first line stands.
    TextLine "text_line" { id "id": String, message "message": i64, source "source": Above, text "text": String }
    LeadMarked "lead_marked" { lead "lead": String, state "state": LeadState, auto "auto": Option<String> }
    LeadNote "lead_note" { lead "lead": String, note "note": String }
    LeadAdded "lead_added" { lead "lead": String, x "x": i32, y "y": i32, note "note": String }
    RouteAdded "route_added" { x "x": i32, y "y": i32 }
    RouteRemoved "route_removed" { at "at": i32, x "x": i32, y "y": i32 }
    RouteCleared "route_cleared" {}
    HomeSet "home_set" { x "x": i32, y "y": i32 }
    HomeReset "home_reset" {}
    /// The part saved for, by `goal::Goal::id`.
    GoalSet "goal_set" { buy "buy": String }
    GoalBought "goal_bought" { buy "buy": String }
    GoalDropped "goal_dropped" {}
    ObjectiveMarked "objective_marked" { objective "objective": String, done "done": bool }
    ObjectiveHint "objective_hint" { objective "objective": String, hint "hint": i32 }
}

/// How the game stood when it happened.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Context {
    pub frame: i64,
    pub stardate: Option<String>,
    pub hours: Option<i32>,
    /// The last known place, kept through a meeting.
    pub galaxy: Option<Point>,
    pub screen: Option<String>,
    pub fuel: Option<f64>,
    pub money: Option<i64>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Event {
    /// From 1.
    pub seq: i32,
    /// The player's clock, in milliseconds since 1970; old lines have none.
    pub t: Option<f64>,
    /// When the program that wrote it was started.
    pub session: String,
    pub body: Body,
    pub at: Context,
}

impl Event {
    /// What may be in a log once only.
    pub fn id(&self) -> Option<&str> {
        self.body.id()
    }

    pub fn line(&self, campaign: &str) -> String {
        let mut out = Fields::default();
        let own = if let Body::TextLine { source, .. } = &self.body { &source.0 } else { WRITER };
        out.add("schema", &SCHEMA);
        out.add("campaign", &campaign.to_string());
        out.add("session", &self.session);
        out.add("source", &own.to_string());
        out.add("seq", &self.seq);
        out.add("t", &self.t);
        out.add("type", &self.body.name().to_string());
        let mut body = Fields::default();
        self.body.write(&mut body);
        if !body.0.is_empty() {
            out.0 += ",";
            out.0 += &body.0;
        }
        let at = self.at.clone();
        out.add("frame", &at.frame);
        out.add("stardate", &Null(at.stardate));
        out.add("hoursElapsed", &Null(at.hours));
        out.add("galaxy", &Null(at.galaxy));
        out.add("screen", &Null(at.screen));
        out.add("fuel", &Null(at.fuel));
        out.add("money", &Null(at.money));
        out.object()
    }

    /// None for a line of another version that means nothing here.
    pub fn read(line: &str) -> Option<Event> {
        let line: Value = serde_json::from_str(line).ok()?;
        fn field<T: Field>(line: &Value, name: &str) -> Option<T> {
            T::read(&line[name])
        }
        let at = Context {
            frame: field(&line, "frame").unwrap_or(0),
            stardate: field(&line, "stardate"),
            hours: field(&line, "hoursElapsed"),
            galaxy: field(&line, "galaxy"),
            screen: field(&line, "screen"),
            fuel: field(&line, "fuel"),
            money: field(&line, "money"),
        };
        let session = field(&line, "session").unwrap_or_default();
        Some(Event { seq: field(&line, "seq").unwrap_or(0), t: field(&line, "t"), session, body: Body::read(&line)?, at })
    }
}

impl Body {
    pub fn id(&self) -> Option<&str> {
        match self {
            Body::Readout { id, .. } | Body::Minerals { id, .. } | Body::TextLine { id, .. } => Some(id),
            _ => None,
        }
    }

    /// Can change the leads.
    pub fn is_for_leads(&self) -> bool {
        use Body::*;
        matches!(self, TextLine { .. } | EnteredSystem { .. } | Landed { .. } | LeadMarked { .. } | LeadNote { .. } | LeadAdded { .. })
    }

    /// What the player planned: no play.
    pub fn is_plan(&self) -> bool {
        use Body::*;
        let route = matches!(self, RouteAdded { .. } | RouteRemoved { .. } | RouteCleared {} | HomeSet { .. } | HomeReset {});
        route || matches!(self, GoalSet { .. } | GoalBought { .. } | GoalDropped {})
    }

    /// Can change the route, home or the rate of fuel learned.
    pub fn is_for_plan(&self) -> bool {
        use Body::*;
        self.is_plan()
            || matches!(self, Launched {} | Docked {} | Jumped { .. } | EnteredSystem { .. } | EncounterStart {} | ShipChanged { .. } | Broke { .. })
    }

    /// Can change the travel log.
    pub fn is_for_travel(&self) -> bool {
        use Body::*;
        matches!(self, Broke { .. } | Jumped { .. } | Docked {} | LiftedOff {} | LeftOrbit { .. } | EnteredSystem { .. } | Launched {})
            || matches!(self, SystemSeen { .. } | Orbited { .. } | Readout { .. } | Minerals { .. } | Landed { .. })
    }
}

/// The names of the three single flags of the story.
pub fn flag_name(n: usize) -> &'static str {
    FLAGS[n]
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_line_comes_back_as_it_was() {
        let planet = Planet { system: Point { x: 125, y: 100 }, x: 5, y: 6, key: "125,100:p2".into(), index: Some(2) };
        let bodies = [
            Body::Landed { planet: Null(Some(planet)), site: Null(None), place: Some(7) },
            Body::TextLine { id: "rom:012345".into(), message: 74565, source: Above("report".into()), text: "SAY \"HI\"".into() },
            Body::Broke { reason: "time_jumped".into(), ship: None, crew: Some(Manned::default()), story: None },
        ];
        for body in bodies {
            let at = Context { frame: 9, fuel: Some(12.5), money: Some(12000), ..Context::default() };
            let event = Event { seq: 3, t: Some(1.6e12), session: "s".into(), body, at };
            assert_eq!(Event::read(&event.line("judge-KIRK")), Some(event));
        }
    }
}
