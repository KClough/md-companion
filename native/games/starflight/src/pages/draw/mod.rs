// SPDX-License-Identifier: GPL-3.0-only
//! The pages, laid out.

pub mod bridge;
pub mod choice;
pub mod galaxy;
pub mod log;
pub mod map;
pub mod mission;
pub mod pictures;
pub mod planets;
pub mod recap;
pub mod ship;
pub mod style;
pub mod surface;
pub mod system;

use super::sight::{ink, Hurry, Moment, Sight, Way};
use super::Ask;
use crate::pilot::Progress;
use crate::recap::Recap;
use mdpages::map::MapView;
use mdpages::ui::Colour;
use style::{names, press, P};

/// One page. `recap` is the Last time card, which covers it, with the session it is of.
pub fn page<'a>(p: &mut P<'a>, s: Sight<'a>, id: &str, ground: &'a MapView, recap: Option<Option<&'a Recap>>) {
    p.el("div", &names(&s), |p| {
        if let Some(recap) = recap {
            return recap::recap(p, &s, recap);
        }
        if !(id == "ship" && ship::is_choice(&s) && s.room.height < 90.0 * s.room.unit) {
            head(p, &s, id);
        }
        match id {
            "map" => map::map(p, s, ground),
            "goals" => mission::mission(p, &s),
            "systems" => planets::planets(p, &s),
            "journal" => log::log(p, &s),
            "ship" => ship::ship(p, s),
            "fight" => ship::fight(p, s),
            _ => bridge::bridge(p, s),
        }
    });
}

/// The line over every page: where the game is on the left; the fuel on the right, or the starport's balance, or the
/// vehicle's fuel on a planet. An answer to the last tap takes the left side for a while. While the pilot works, what it does
/// stands there, with the button that stops it.
fn head(p: &mut P, s: &Sight, id: &str) {
    let pilot = &s.seen.pilot;
    if pilot.state == Progress::Working {
        return p.el("div", &["head busy"], |p| {
            p.say("span", &["lcd say grow"], &pilot.text);
            press(p, &["go"], Ask::Stop, "Stop");
        });
    }
    let answer = s.desk.answer_at(s.room.now);
    // In a fight the way home can wait.
    let warns = answer.is_empty() && s.moment() != Moment::Meeting && s.is_stranded();
    p.el("div", &["head"], |p| {
        if !answer.is_empty() {
            p.say("span", &["lcd say grow"], answer);
        } else if warns {
            p.say("b", &["lcd warn grow"], "Not enough fuel to get home");
        } else {
            p.say("b", &["h lcd grow cut"], &s.place_text());
        }
        if id == "fight" {
            press(p, &[], Ask::Orders, if s.desk.orders { "Fight" } else { "Bridge" });
        }
        if answer.is_empty() {
            figure(p, s);
        }
    });
}

fn figure(p: &mut P, s: &Sight) {
    let read = |p: &mut P, name: &str, value: &str, colour: Colour| {
        p.ornament(&["lamp"], move |pen| {
            let r = pen.width / 2.0;
            pen.circle(r, r, r, 0.0, [0x2b, 0x2b, 0x2b, 255]);
            pen.circle(r, r, r * 0.75, 0.0, colour);
        });
        p.say("span", &["plate"], name);
        p.say("b", &["h lcd"], value);
    };
    let red: Colour = [0xff, 0x3b, 0x30, 255];
    let state = s.state();
    match s.moment() {
        Moment::Starport if state.is_some_and(|s| s.ship.is_some()) => {
            let balance = state.and_then(|s| s.ship.as_ref()).map_or(0, |x| x.balance);
            return read(p, "MU", &crate::numbers::mu(balance as i32), ink::LEAD);
        }
        Moment::Surface => {
            if let Some(vehicle) = state.and_then(|s| s.vehicle.as_ref()) {
                let colour = match s.way_back().map_or(Hurry::No, |w| w.is) {
                    Hurry::No => ink::OK,
                    Hurry::Soon => ink::LEAD,
                    Hurry::Now => red,
                };
                return read(p, "Vehicle", &format!("{}%", crate::numbers::round(vehicle.fuel)), colour);
            }
        }
        _ => {}
    }
    let Some(fuel) = s.fuel() else { return };
    let home = s.route().filter(|_| s.moment() == Moment::Space).and_then(|r| s.trip(r.home));
    let is_low = fuel < 5.0 || home.is_some_and(|t| t.way == Way::Out);
    read(p, "Fuel", &format!("{fuel:.1}"), if is_low { red } else { ink::OK });
}
