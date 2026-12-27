// SPDX-License-Identifier: GPL-3.0-only
//! Last time: what the session before this one came to and what is open. It comes up once over any page after a break, and
//! from Mission whenever it is asked for.

use super::style::{press, P};
use crate::numbers::{mu, round};
use crate::pages::sight::{lead_name, many, Sight};
use crate::pages::Ask;
use crate::recap::Recap;
use mdpages::Act;

const HOUR: f64 = 3_600_000.0;

fn ago(ms: f64) -> String {
    match ms / HOUR {
        h if h < 1.5 => "about an hour ago".into(),
        h if h < 36.0 => format!("about {} hours ago", round(h)),
        h => format!("{} days ago", round(h / 24.0)),
    }
}

fn length(ms: f64) -> String {
    match round(ms / 60_000.0).max(1) {
        n if n < 60 => many(n as usize, "minute"),
        n => format!("{} h {} min", n / 60, n % 60),
    }
}

fn place(name: Option<&str>) -> &'static str {
    match name.unwrap_or("") {
        "starport" => "At the starport",
        "system" => "In a star system",
        "orbit" => "In orbit",
        "surface" => "On a planet",
        "hyperspace" => "In hyperspace",
        "encounter" => "In an encounter",
        _ => "Last seen",
    }
}

/// `r`: none while the log has no earlier session.
pub fn recap(p: &mut P, s: &Sight, r: Option<&Recap>) {
    p.el("div", &["head"], |p| {
        p.say("b", &["h grow"], "Last time");
        if let Some(r) = r {
            p.say("span", &["plate"], &ago(r.away_ms));
        }
    });
    match r {
        Some(r) => p.el("div", &["scroll gap"], |p| session(p, s, r)),
        None => p.el("div", &["scroll"], |p| {
            p.say("p", &[], "No earlier session in this log yet. One ends after half an hour with nothing happening.");
        }),
    }
    p.el("div", &["row acts"], |p| {
        press(p, &["go grow"], Ask::CloseRecap, "Close");
        press(p, &["grow"], Ask::Recaps, if s.options.recap { "Show after a break: on" } else { "Show after a break: off" });
    });
}

fn session(p: &mut P, s: &Sight, r: &Recap) {
    let balance = r.balance.map(|c| c.end - c.start).filter(|&n| n != 0.0);
    let fuel = r.fuel.map(|c| c.end - c.start).filter(|n| n.abs() >= 0.1);
    let sign = |n: f64| if n < 0.0 { "-" } else { "+" };
    let changes = [
        balance.map(|n| (n, format!("{}{}", sign(n), mu(n.abs() as i32)), " MU")),
        fuel.map(|n| (n, format!("{}{:.1}", sign(n), n.abs()), " fuel")),
    ];
    let changes: Vec<_> = changes.into_iter().flatten().collect();
    p.el("div", &["card"], |p| {
        p.say("b", &["h place"], &format!("{}{}", place(r.place), r.at.map_or(String::new(), |at| format!(", {}", at.key()))));
        p.el("div", &["dim"], |p| {
            p.text(&format!("{} of play{} ", length(r.duration_ms), if changes.is_empty() { "" } else { "." }));
            for (n, (by, words, unit)) in changes.iter().enumerate() {
                if n > 0 {
                    p.text(", ");
                }
                p.say("b", &["h", if *by < 0.0 { "bad" } else { "ok" }], words);
                p.text(unit);
            }
        });
    });
    p.el("div", &["three"], |p| {
        let c = &r.counts;
        for (n, one, more) in [(c.distinct_systems, "system", "systems"), (c.landings, "landing", "landings"), (c.planets_scanned, "scan", "scans")] {
            p.el("div", &["card mid"], |p| {
                p.say("b", &["f"], &n.to_string());
                p.say("span", &["dim"], if n == 1 { one } else { more });
            });
        }
    });
    let goals: Vec<_> = s.log().iter().flat_map(|l| &l.objectives).filter(|o| !o.done).take(2).collect();
    if !goals.is_empty() {
        p.say("div", &["label"], "What next");
    }
    for o in goals {
        p.button(&["card"], Act::Do(Ask::Goal(o.id.into())), |p| p.say("b", &[], &o.title));
    }
    if !r.leads.is_empty() {
        p.say("div", &["label"], "Newest leads");
    }
    for l in r.leads.iter().take(3) {
        p.button(&["card"], Act::Do(Ask::LeadMap(l.id.clone())), |p| {
            p.say("b", &["lead"], &lead_name(l));
            p.say("span", &["dim two"], &s.say(&l.sentence));
        });
    }
    if !r.lines.is_empty() {
        p.say("div", &["label"], "Last words read");
        p.el("div", &["card"], |p| r.lines.iter().for_each(|l| p.say("div", &[], &s.say(&l.text))));
    }
}
