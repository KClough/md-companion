// SPDX-License-Identifier: GPL-3.0-only
//! The Map: a picture, and beside it the decision it is for. The galaxy with the star picked, or the near ones not visited
//! yet; the star system with its planets; a planet in orbit with what the scans found; a planet's surface with the way back
//! to the ship. It follows the game, and a button turns to another one.

use super::bridge::order;
use super::galaxy::galaxy;
use super::pictures::globe_name;
use super::style::{button, chip, level, patch, pic, press, whole, P};
use super::surface;
use super::system::{planet, system};
use crate::art::{Globe, STARPORT};
use crate::colony::{self, Colony};
use crate::numbers::{capital, round};
use crate::orders::ORDERS;
use crate::pages::desk::{charts, Chart, Picked};
use crate::pages::sight::{
    been_word, cell_place, ink, many, named_ore, price, readout, star_colour, Element, NearStar, PlanetFacts, Sight, Way,
};
use crate::pages::Ask;
use crate::state::Class;
use crate::travel::KnownPlanet;
use mdpages::map::MapView;
use mdpages::ui::when;
use mdpages::Act;
use serde_json::json;

/// The way a trip is told in colour.
fn way_name(way: Way) -> &'static str {
    match way {
        Way::Return => "ok",
        Way::OneWay => "lead",
        Way::Out => "bad",
    }
}

/// The other maps to turn to, at the foot of the side; none while there is only the galaxy.
pub fn seg(p: &mut P, s: &Sight, now: Chart) {
    let all = charts(s.seen);
    if all.len() < 2 {
        return;
    }
    p.el("div", &["row acts seg"], |p| buttons(p, &all, now));
}

pub fn buttons(p: &mut P, all: &[Chart], now: Chart) {
    for &chart in all.iter().rev() {
        let name = match chart {
            Chart::Galaxy => "Galaxy",
            Chart::System => "System",
            Chart::Planet => "Planet",
            Chart::Surface => "Ground",
        };
        press(p, &[when(chart == now, "on")], Ask::Chart(chart), name);
    }
}

pub fn map<'a>(p: &mut P<'a>, s: Sight<'a>, ground: &'a MapView) {
    let all = charts(s.seen);
    let now = s.desk.chart.filter(|c| all.contains(c)).unwrap_or(all[0]);
    p.el("div", &["split"], |p| {
        p.el("div", &["frame"], |p| {
            p.el("div", &["stage"], |p| match now {
                Chart::Galaxy => p.grip(&["own"], Act::Do(Ask::Galaxy), move |pen| galaxy(pen, &s)),
                Chart::System => p.grip(&["own"], Act::Do(Ask::System), move |pen| system(pen, &s)),
                Chart::Planet => planet_stage(p, s),
                Chart::Surface => surface::stage(p, s, ground),
            });
        });
        p.el("div", &["side"], |p| match now {
            Chart::Galaxy => {
                match &s.desk.picked {
                    Some(picked) => place_picked(p, &s, picked),
                    None => {
                        near(p, &s);
                        p.el("div", &["row acts"], |p| press(p, &[when(s.desk.camera.get().follows, "on")], Ask::ToShip, "Ship"));
                    }
                }
                seg(p, &s, now);
            }
            Chart::System => {
                system_side(p, &s);
                seg(p, &s, now);
            }
            Chart::Planet => {
                planet_side(p, &s);
                seg(p, &s, now);
            }
            Chart::Surface => surface::side(p, &s, &all),
        });
    });
}

fn near(p: &mut P, s: &Sight) {
    let stars = s.near_stars(8, Way::Return);
    let beyond = s.near_stars(4usize.saturating_sub(stars.len()).max(1), Way::OneWay);
    if stars.is_empty() && beyond.is_empty() {
        return p.el("div", &["scroll"], |p| p.say("p", &["dim"], "Tap a star for its distance and the fuel it takes."));
    }
    let title = |p: &mut P, words: &str, name: &str| {
        p.el("div", &["label row", name], |p| {
            p.say("span", &["grow"], words);
            p.say("span", &["num"], "Away");
            p.say("span", &["num"], "Fuel");
        });
    };
    let row = |p: &mut P, n: &NearStar| {
        let at = n.star.place();
        p.button(&["card row"], Act::Do(Ask::Star(at)), |p| {
            chip(p, star_colour(n.star.star_class));
            p.say("b", &["h grow", if n.has_lead { "lead" } else { "place" }], &at.key());
            p.say("span", &["h num dim"], &round(n.trip.distance).to_string());
            p.say("b", &["h num", if n.trip.way == Way::Return { "lead" } else { "bad" }], &format!("{:.1}", n.trip.fuel));
        });
    };
    p.el("div", &["scroll gap tight"], |p| {
        if stars.is_empty() {
            p.say("p", &["lead"], "Nothing new in reach there and back");
        } else {
            title(p, "New stars", "");
            stars.iter().for_each(|n| row(p, n));
        }
        if !beyond.is_empty() {
            title(p, "No way back", "bad");
            beyond.iter().for_each(|n| row(p, n));
        }
    });
}

fn figure(p: &mut P, value: f64, name: &str, words: &str) {
    p.el("div", &["fig"], |p| {
        p.say("b", &["f", name], &format!("{value:.1}"));
        p.say("span", &["dim"], words);
    });
}

fn small_globe(p: &mut P, s: &Sight, at: Globe, units: f32, names: &[&str]) {
    pic(p, s, &globe_name(at), [64.0, 64.0], whole(s, units, 64.0), names);
}

fn place_picked(p: &mut P, s: &Sight, picked: &Picked) {
    let at = picked.at;
    let star = s.star(at);
    let planets = if star.is_some() { s.planets(at) } else { Vec::new() };
    let globes = s.known.art.as_ref().and_then(|a| a.systems.get(&at)).into_iter().flatten().filter(|g| g.0 != STARPORT);
    let globes: Vec<Globe> = globes.copied().collect();
    let leads: Vec<_> = s.open_leads().filter(|l| l.system == Some(at)).collect();
    let pilot = &s.seen.pilot;
    p.el("div", &["scroll gap"], |p| {
        p.el("div", &["row"], |p| {
            if let Some(star) = star {
                chip(p, star_colour(star.star_class));
            }
            p.say("b", &["h place"], &format!("{} {}", if star.is_some() { "Star" } else { "Point" }, at.key()));
        });
        if let Some(trip) = s.trip(at) {
            p.say("b", &["h", way_name(trip.way)], trip.text());
            p.el("div", &["card three"], |p| {
                figure(p, trip.distance, "", "Away");
                figure(p, trip.fuel, "lead", "Fuel");
                figure(p, trip.left, if trip.left < 0.0 { "bad" } else { "ok" }, "Home");
            });
        }
        if star.is_some() {
            let count = if globes.is_empty() { "No planets".into() } else { many(globes.len(), "planet") };
            let seen = planets.iter().filter(|p| p.log.is_some_and(|l| l.state != Default::default())).count();
            let been = if planets.is_empty() { "not visited".into() } else { format!("{seen} visited") };
            p.say("div", &["label"], &format!("{count}, {been}"));
        }
        if !globes.is_empty() {
            p.el("div", &["row wrap globes"], |p| globes.iter().for_each(|&g| small_globe(p, s, g, 9.0, &[])));
        }
        for l in &leads {
            p.button(&["card"], Act::Do(Ask::Lead(l.id.clone())), |p| {
                let planet = l.planet.map_or(String::new(), |n| format!(": planet {n}"));
                let site = l.site.as_ref().map_or(String::new(), |s| format!(" {}", s.text));
                p.say("b", &["lead"], &format!("Lead{planet}{site}"));
            });
        }
        let named = |id: &String| leads.iter().any(|l| l.id == *id);
        for o in s.log().iter().flat_map(|l| &l.objectives).filter(|o| !o.done && o.leads.iter().any(named)) {
            p.say("p", &["lead"], &o.title);
        }
    });
    if pilot.known {
        button(p, &["go"], pilot.fly, Ask::Fly, |p| p.text("Fly here"));
    }
    p.el("div", &["row acts fit"], |p| {
        press(p, &[], Ask::AddStop, "Route");
        if star.is_some() && s.route().is_some_and(|r| r.home != at) {
            press(p, &[], Ask::SetHome, "Set home");
        }
        press(p, &[], Ask::Unpick, "Close");
    });
}

const STATION: &str = "Trade, crew, repairs";

fn system_side(p: &mut P, s: &Sight) {
    let Some(at) = s.state().and_then(|s| s.location.galaxy) else { return };
    let pilot = &s.seen.pilot;
    let mut planets = s.planets(at);
    if let Some(picked) = planets.iter().find(|p| p.index.is_some() && p.index == s.desk.planet) {
        return planet_picked(p, s, picked);
    }
    p.el("div", &["label row"], |p| {
        p.say("span", &["grow"], &many(planets.iter().filter(|p| !p.is_station).count(), "planet"));
        p.say("span", &[], "Tap one");
    });
    planets.sort_by_key(|p| p.is_station);
    p.el("div", &["tiles"], |p| {
        for one in &planets {
            let (word, name) = match been_word(one.been) {
                _ if one.is_station => (STATION, "ok"),
                (_, "dim") => ("New", "dim"),
                known => known,
            };
            p.button(&["card tile", when(one.is_station, "port")], Act::Do(Ask::Planet(one.index.unwrap_or(0))), |p| {
                if let Some(at) = one.globe {
                    small_globe(p, s, at, 9.0, &[]);
                }
                p.el("span", &["grow stack"], |p| {
                    p.say("b", &["h"], &if one.is_station { "Starport".into() } else { one.number.map_or(String::new(), |n| n.to_string()) });
                    p.say("span", &[name], word);
                });
            });
        }
    });
    if pilot.known {
        p.el("div", &["row acts"], |p| button(p, &[], pilot.local, Ask::Do(json!({ "kind": "leave" })), |p| p.text("Leave system")));
    }
}

fn planet_picked(p: &mut P, s: &Sight, one: &PlanetFacts) {
    let pilot = &s.seen.pilot;
    let index = one.index.unwrap_or(0);
    p.el("div", &["scroll gap"], |p| {
        p.el("div", &["row"], |p| {
            if let Some(at) = one.globe {
                small_globe(p, s, at, 26.0, &[]);
            }
            p.el("div", &["grow"], |p| {
                p.say("b", &["h"], &one.name);
                let (word, name) = if one.is_station { (STATION, "ok") } else { been_word(one.been) };
                p.say("div", &[name], word);
            });
        });
        if !facts(p, s, one, false) {
            if one.is_station {
                p.say("p", &["dim"], "Fly onto it to dock.");
            } else {
                gauges(p, None, None);
                p.say("p", &["dim"], "Not scanned yet: go into orbit, then Scan.");
            }
        }
    });
    p.el("div", &["row acts"], |p| {
        if pilot.planets.iter().any(|p| p.1 == index) {
            button(p, &["go"], pilot.local, Ask::Do(json!({ "kind": "planet", "index": index })), |p| p.text("Fly"));
        }
        press(p, &[], Ask::Planet(index), "Back");
    });
}

/// Minerals and life on the game's own scale of 0 to 127, or question marks before a scan.
fn gauges(p: &mut P, minerals: Option<i32>, life: Option<i32>) {
    let gauge = |p: &mut P, words: &str, n: Option<i32>, colour: &str, name: &str| {
        p.el("div", &["gauge"], |p| {
            p.el("div", &["row"], |p| {
                p.say("span", &["grow"], words);
                p.say("b", &["f", if n.is_some() { colour } else { "dim" }], &n.map_or("?".into(), |n| n.to_string()));
            });
            level(p, n.unwrap_or(0) as f64 / 127.0 * 100.0, name);
        });
    };
    p.el("div", &["card two-up gauges"], |p| {
        gauge(p, "Minerals", minerals, "lead", "minerals");
        gauge(p, "Life", life, "ok", "life");
    });
}

/// The readouts worth a line: the game's other ones only repeat where the planet is.
fn air_and_water(p: &mut P, log: Option<&KnownPlanet>, names: &[&str]) -> bool {
    let found = |name| log.and_then(|l| readout(l, name));
    let rows = [("Air", found("ATMOSPHERE")), ("Water", found("HYDROSPHERE"))];
    let rows: Vec<_> = rows.into_iter().filter_map(|(name, found)| Some((name, found?))).collect();
    if rows.is_empty() {
        return false;
    }
    p.el("div", &[names, &["facts"]].concat(), |p| {
        for (name, found) in rows {
            let words: Vec<String> = found.iter().map(|t| capital(&t.to_lowercase())).collect();
            p.say("span", &["dim"], name);
            p.say("b", &[], &words.join(", "));
        }
    });
    true
}

/// What costs the ship stands before all else that is said of a planet.
fn crush(p: &mut P, s: &Sight, one: &PlanetFacts) -> bool {
    let crushes = s.crushes(one.log) == Some(true);
    if crushes {
        p.el("div", &["card"], |p| p.say("b", &["h bad"], "Landing here crushes the ship"));
    }
    crushes
}

/// What the scans found on a planet, in the game's own words, with what its elements sell for. `pictured`: the air, the water
/// and the danger stand elsewhere. False when there was nothing to say.
pub fn facts(p: &mut P, s: &Sight, one: &PlanetFacts, pictured: bool) -> bool {
    let mut any = !pictured && crush(p, s, one);
    let [life, minerals] = s.richness(one.log);
    if minerals.is_some() {
        gauges(p, minerals, life);
        any = true;
    }
    let named = named_ore(one.log);
    if let Some((_, elements)) = one.log.and_then(|l| l.minerals.as_ref()) {
        any = true;
        if named.is_empty() {
            p.say("p", &["dim"], "The sensors missed the air, the water and the ore: Scan again. A trained Science officer misses less.");
        } else {
            // Each in the colour of its place in the planet's record, the first one where it is named twice.
            let slot = |e: i32| elements.iter().position(|&x| x == e).unwrap_or(0);
            let mut found: Vec<(Element, usize)> = named.iter().map(|&e| (s.element(e), slot(e))).collect();
            found.sort_by_key(|f| (std::cmp::Reverse(f.0.price.unwrap_or(0)), f.1));
            p.el("div", &["card"], |p| {
                p.el("div", &["row dim"], |p| {
                    p.say("span", &["grow"], "Ore here");
                    p.say("span", &[], "MU each");
                });
                for (e, slot) in found {
                    p.el("div", &["row"], |p| {
                        patch(p, "dot", ink::ORE[slot & 3]);
                        p.say("b", &["grow"], e.name);
                        p.say("b", &["lead"], &price(e.price));
                    });
                }
            });
        }
    }
    any |= !pictured && air_and_water(p, one.log, &["card"]);
    if let Some(log) = one.log.filter(|l| l.landings > 0) {
        any = true;
        p.el("p", &["ok"], |p| {
            p.text(&format!("Landed {}", many(log.landings as usize, "time")));
            if let Some(cell) = log.last_landing {
                p.text(", last at ");
                p.say("span", &["place"], &cell_place(cell));
            }
        });
    }
    any
}

/// Whether Interstel would take the planet or fine the captain. The game's own readings come first: nothing is told before.
fn colony(p: &mut P, c: &Colony) {
    let (good, head, lines) = colony::say(c);
    p.el("div", &["card"], |p| {
        p.say("b", &["h", good.map_or("dim", |good| if good { "ok" } else { "bad" })], head);
        lines.iter().for_each(|line| p.say("span", &[], line));
    });
}

fn planet_stage<'a>(p: &mut P<'a>, s: Sight<'a>) {
    let here = s.planet_here();
    p.drawing(&["own"], move |pen| planet(pen, &s));
    let cursor = s.tracked().filter(|t| t.now.location.class != Class::Surface).and_then(|t| t.surface.as_ref());
    if let Some(at) = cursor {
        p.el("div", &["spot"], |p| {
            p.say("span", &["dim"], "Landing site");
            p.text(" ");
            p.say("b", &["h place"], &format!("{}{} {}{}", at.lat, at.lat_hemisphere, at.lon, at.lon_hemisphere));
        });
    } else {
        let is_station = here.as_ref().is_some_and(|p| p.is_station);
        let (word, name) = been_word(here.as_ref().map_or(Default::default(), |p| p.been));
        p.say("b", &["spot", name], if is_station { STATION } else { word });
    }
    air_and_water(p, here.and_then(|p| p.log), &["spot low"]);
}

fn planet_side(p: &mut P, s: &Sight) {
    let Some(state) = s.state() else { return };
    let here = s.planet_here();
    let log = here.as_ref().and_then(|p| p.log);
    let has = |name: &str| log.is_some_and(|l| readout(l, name).is_some());
    let (is_read, is_analysed) = (has("LITHOSPHERE"), has("TEMPERATURE"));
    let is_station = here.as_ref().is_some_and(|p| p.is_station);
    p.el("div", &["scroll gap"], |p| match &here {
        Some(_) if is_station => {
            p.say("b", &["h"], "Starport");
            p.say("p", &["dim"], "Fly onto it to dock.");
        }
        None => p.say("p", &["dim"], "Coming into orbit."),
        Some(one) if is_read || is_analysed || log.is_some_and(|l| l.minerals.is_some()) => {
            crush(p, s, one);
            let told = s.seen.colony.as_ref();
            if ["ATMOSPHERE", "HYDROSPHERE", "TEMPERATURE"].into_iter().all(has) {
                if let Some(c) = told.filter(|c| Some(c.index) == one.index) {
                    colony(p, c);
                }
            } else if told.is_some() && is_read {
                p.say("p", &["dim"], "Analyse, and what Interstel would say of it shows here.");
            }
            facts(p, s, one, true);
        }
        Some(_) => {
            gauges(p, None, None);
            p.say("b", &["h lead"], "Not scanned yet");
            p.say("p", &["dim"], "Scan reads the minerals, the life, the air, the water and the ore. Analyse then reads the weather and the gravity.");
        }
    });
    if !state.location.in_orbit || is_station {
        return;
    }
    let give = |p: &mut P, id: &str, go: bool| {
        if let Some((o, off)) = ORDERS.iter().zip(&s.seen.pilot.orders).find(|o| o.0.id == id) {
            button(p, &["grow", when(go, "go")], off, order(id), |p| p.text(o.label));
        }
    };
    p.el("div", &["row acts"], |p| {
        give(p, "scan", !is_read);
        give(p, "analyse", is_read && !is_analysed);
    });
    p.el("div", &["row acts"], |p| {
        give(p, "logplanet", false);
        give(p, "land", s.can_land(log));
    });
}

