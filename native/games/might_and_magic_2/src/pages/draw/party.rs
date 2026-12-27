// SPDX-License-Identifier: GPL-3.0-only
//! The Party page: the members with what they wear and carry, a picked item compared with what each wears, the spell
//! book, the hirelings, and the codex.

use super::fight::tone;
use super::style::{button, level, switch, unsaved, Sight, P};
use crate::pages::{Ask, Level, Party, Switch};
use mdpages::ui::when;
use mdpages::Act;

/// The style name of a member's figures: down at 0 hit points or with a condition, hurt below half.
pub fn health(hp: i32, most: i32, condition: &str) -> &'static str {
    if hp == 0 || ails(condition) {
        "down"
    } else {
        when(hp * 2 < most, "hurt")
    }
}

pub fn ails(condition: &str) -> bool {
    !matches!(condition, "" | "Good")
}

fn members(p: &mut P, s: &Sight) {
    let warnings = &s.calendar().warnings;
    if !warnings.is_empty() {
        p.say("div", &["small warn"], &warnings.join(" "));
    }
    if s.companion.party.is_empty() {
        p.say("div", &[], "No party");
    }
    for m in &s.companion.party {
        p.el("div", &["member"], |p| {
            p.say("b", &[], &if m.job.is_empty() { m.name.clone() } else { format!("{} ({})", m.name, m.job) });
            let magic = if m.sp_max > 0 { format!(" SP {}/{}", m.sp, m.sp_max) } else { String::new() };
            let ailing = if ails(&m.condition) { format!(" {}", m.condition) } else { String::new() };
            let nums = format!("Lv {} HP {}/{}{magic}{ailing}", m.level, m.hp, m.hp_max);
            p.say("span", &["nums", health(m.hp, m.hp_max, &m.condition)], &nums);
            let skills = if m.skills.is_empty() { String::new() } else { format!(" Skills: {}", m.skills.join(", ")) };
            p.say("span", &["more"], &format!("Age {} Food {} Gold {}{skills}", m.age, m.food, m.gold));
        });
    }
}

fn gear(p: &mut P, s: &Sight) {
    let v = s.gear();
    if !v.on {
        return p.say("div", &["dim"], v.why);
    }
    for m in &v.members {
        p.el("div", &["line"], |p| {
            p.say("b", &[], &m.name);
            for (label, list) in [("wears", &m.worn), ("carries", &m.pack)] {
                p.text(&format!(" {label}: {}", when(list.is_empty(), "nothing")));
                for (i, item) in list.iter().enumerate() {
                    if i > 0 {
                        p.text(", ");
                    }
                    let on = v.picked.as_ref().is_some_and(|picked| picked.index == item.index);
                    p.press("span", &["item", when(on, "on")], Act::Do(Ask::Item(item.index)), |p| p.text(&item.name));
                }
            }
        });
    }
    p.el("div", &["small compare"], |p| {
        let Some(item) = &v.picked else {
            return p.text("Click an item to compare it with what each member wears.");
        };
        p.say("b", &[], &item.name);
        p.text(&format!(": {}", item.summary));
        for l in &item.lines {
            p.say("div", &[if l.can { tone(l.change) } else { "dim" }], &format!("{}: {}", l.name, l.text));
        }
    });
}

/// By class and level: what each spell does, what it costs, who can cast it now, and where a missing one is learnt.
fn spells(p: &mut P, s: &Sight) {
    let v = s.spells();
    if !v.on || v.parts.is_empty() {
        return p.say("div", &["dim"], v.why);
    }
    for part in &v.parts {
        p.say("h2", &[], part.title);
        part.casters.iter().for_each(|c| p.say("div", &[], c));
        for l in &part.levels {
            let needs = if l.needs.is_empty() { String::new() } else { format!(": {}", l.needs) };
            p.say("div", &["level"], &format!("Level {}{needs}", l.level));
            for spell in &l.spells {
                p.el("div", &["line spell"], |p| {
                    p.say("b", &[], &spell.name);
                    p.say("div", &[], &spell.cost);
                    let when = if spell.when.is_empty() { String::new() } else { format!(" ({})", spell.when) };
                    p.say("div", &["does"], &format!("{}{when}", spell.does));
                    let ready: Vec<&str> = spell.who.iter().filter(|w| w.ok).map(|w| w.name.as_str()).collect();
                    if !ready.is_empty() {
                        p.say("div", &["who ok"], &format!("Can cast it now: {}", ready.join(", ")));
                    }
                    for w in spell.who.iter().filter(|w| !w.ok) {
                        p.say("div", &["who"], &format!("{}: {}", w.name, w.why));
                    }
                    match (spell.who.is_empty(), spell.missing.is_empty()) {
                        (true, true) => p.say("div", &["who"], "Not known"),
                        (true, false) => p.say("div", &["who"], &format!("Not known: {}", spell.missing)),
                        (false, false) => p.say("div", &["who"], &format!("Others: {}", spell.missing)),
                        (false, true) => {}
                    }
                });
            }
        }
    }
}

fn hirelings(p: &mut P, s: &Sight) {
    let v = s.hirelings();
    if !v.on {
        return p.say("div", &["dim"], v.why);
    }
    let hired = if v.hired.is_empty() { "none".into() } else { v.hired.join(", ") };
    p.say("div", &["dim"], &format!("{} of 24 met. In the party: {hired}. Party gold {}. {}", v.met_count, v.gold, v.pay));
    if v.lines.is_empty() {
        p.say("div", &["line dim"], v.why);
    }
    for l in &v.lines {
        let place = match (l.in_party, l.met) {
            (true, _) => "in the party.".into(),
            (_, true) => format!("waits at the inn in {}.", l.waits),
            _ => format!("waits at the inn in {} once found; {}.", l.waits, l.r#where),
        };
        let name = if l.in_party { "ok" } else { when(!l.met, "unseen") };
        p.say("div", &["line", name], &format!("{} ({}, level {}): {place}", l.name, l.job, l.level));
    }
}

pub fn party(p: &mut P, s: &Sight) {
    let (half, set) = (s.pages.party, s.settings);
    p.el("div", &["mm2 list"], |p| {
        if half == Party::Codex {
            return super::codex::codex(p, s);
        }
        p.el("div", &["buttons"], |p| {
            for (is, words) in [(Party::Members, "Members"), (Party::Spells, "Spells"), (Party::Hirelings, "Hirelings")] {
                button(p, &[], half == is, Ask::Party(is), words);
            }
            // The codex has a tab of its own only while its setting is on.
            if set.codex {
                button(p, &[], false, Ask::Party(Party::Codex), "Codex");
            }
            match half {
                Party::Spells => {
                    let short = !set.codex && set.spells == "where";
                    let title = if set.codex { "Spell book" } else { "Spell" };
                    level(p, s, &[], set.spells != "off", Level::Spells, title, Some("Where").filter(|_| short));
                }
                Party::Hirelings => level(p, s, &[], set.hirelings != "off", Level::Hirelings, "Hirelings", None),
                _ => {
                    switch(p, &["wholerow sharedrow"], set.compare, Switch::Compare, "Item compare");
                    switch(p, &["wholerow sharedrow"], set.codex, Switch::Codex, "Codex");
                }
            }
        });
        unsaved(p, s);
        match half {
            Party::Spells => p.el("div", &["scroll spells"], |p| spells(p, s)),
            Party::Hirelings => p.el("div", &["scroll hirelings"], |p| hirelings(p, s)),
            _ => p.el("div", &["scroll members"], |p| {
                members(p, s);
                gear(p, s);
            }),
        }
    });
}
