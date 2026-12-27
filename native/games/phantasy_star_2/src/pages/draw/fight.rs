// SPDX-License-Identifier: GPL-3.0-only
//! The Party page in a battle: each group of enemies and what it does, each member and what the group would take from them.

use super::{capital, P};
use crate::pages::read::battle::{Blow, Fight, Fighter, Group, Hit};
use mdpages::ui::{when, Page};
use shared::starpages::look::{bar, health, page};

pub const STYLE: &str = "
.ps2-fight .across { display: grid; grid-template-columns: 1fr; gap: calc(var(--u) * 1.2); }
.ps2-fight .across.two { grid-template-columns: repeat(2, 1fr); }
.ps2-fight .foes { flex: none; }
.ps2-fight .foes > .box { padding: calc(var(--u) * 0.8) calc(var(--u) * 1.2); }
.ps2-fight .hps { display: flex; gap: calc(var(--u) * 0.6); }
.ps2-fight .hps .bar { flex: 1 1 0; min-width: 0; }
.ps2-fight .hps .gone { opacity: 0.4; }
.ps2-fight .side { display: flex; flex-direction: column; gap: calc(var(--u) * 0.8); }
.ps2-fight .one { padding: calc(var(--u) * 0.4) calc(var(--u) * 1.2); flex: none; }
.ps2-fight .one .head { display: grid; grid-template-columns: 5em 1fr 1fr; gap: calc(var(--u) * 1.5); align-items: center; }
.p4 .sure { color: var(--green); }
.ps2-fight .tech { color: #9fe6ff; }
";

/// Units across under which the groups stand one below the other.
const SIDE_BY_SIDE: f32 = 90.0;

pub fn range(low: i32, high: i32) -> String {
    if low == high { low.to_string() } else { format!("{low}-{high}") }
}

/// "12-16 all 90% KO"
pub fn figure(h: Hit, ends: bool, more: &str) -> String {
    let chance = if h.chance < 100 { format!(" {}%", h.chance) } else { String::new() };
    format!("{}{more}{chance}{}", range(h.low, h.high), if ends { " KO" } else { "" })
}

fn reaches(b: Blow) -> String {
    if b.all {
        " all".into()
    } else if b.shots > 1 {
        format!(" x{}", b.shots)
    } else {
        String::new()
    }
}

pub fn fight<'a>(p: &mut P<'a>, f: &'a Fight, units: f32) {
    let two = when(f.groups.len() == 2 && units >= SIDE_BY_SIDE, "two");
    page(p, "ps2-fight", false, |p| {
        p.el("div", &["foes", "across", two], |p| f.groups.iter().for_each(|g| group(p, g)));
        p.el("div", &["side", "scroll"], |p| f.party.iter().for_each(|m| fighter(p, m, two)));
    });
}

fn group(p: &mut P, g: &Group) {
    let always = g.other.as_ref().is_some_and(|o| o.often == 100);
    p.el("div", &["box"], |p| {
        p.say("div", &["gold", "cut"], &g.name);
        p.el("div", &["hps"], |p| {
            for foe in &g.foes {
                match foe.hp {
                    0 => bar(p, 0, foe.max, "gone", "-", 0),
                    hp if g.foes.len() > 2 => bar(p, hp, foe.max, health(hp, foe.max), &hp.to_string(), 0),
                    hp => bar(p, hp, foe.max, health(hp, foe.max), &format!("{hp}/{}", foe.max), 0),
                }
            }
        });
        p.say("div", &[], g.kind);
        if !always {
            p.say("div", &[], &format!("Hits {}", range(g.blow.low, g.blow.high)));
        }
        if let Some(o) = &g.other {
            let often = if always { String::new() } else { format!(" {}%", o.often) };
            p.say("div", &["red"], &format!("{}{often}", capital(&o.what)));
        }
    });
}

fn fighter(p: &mut P, m: &Fighter, two: &str) {
    p.el("div", &["box", "one"], |p| {
        p.el("div", &["head"], |p| {
            p.say("span", &["cut"], &m.name);
            bar(p, m.hp, m.hp_max, health(m.hp, m.hp_max), &format!("{}/{}", m.hp, m.hp_max), 0);
            bar(p, m.tp, m.tp_max, "tp", &format!("{} TP", m.tp), 0);
        });
        if !m.state.is_empty() {
            p.say("div", &["red"], &capital(m.state));
        }
        if m.hp == 0 {
            return;
        }
        p.el("div", &["across", two], |p| {
            for (against, best) in m.blows.iter().zip(&m.best) {
                p.el("div", &[], |p| {
                    match against.hit {
                        None => p.say("div", &[], "No weapon"),
                        Some(b) if b.stuns.is_some() => p.say("div", &[], &format!("Paralyses {}%", b.chance)),
                        Some(b) => {
                            let hit = Hit { low: b.low, high: b.high, chance: b.chance };
                            hurts(p, "", hit, against.ends, &reaches(b));
                        }
                    }
                    if let Some(t) = best {
                        hurts(p, &t.name, t.hit, t.ends, if t.all { " all" } else { "" });
                    }
                });
            }
        });
    });
}

/// `name`: the technique's; empty for a blow.
fn hurts<A>(p: &mut Page<A>, name: &str, hit: Hit, ends: bool, more: &str) {
    p.el("div", &[when(!name.is_empty(), "tech")], |p| {
        if !name.is_empty() {
            p.text(&format!("{name} "));
        }
        p.say("span", &[when(ends, "sure")], &figure(hit, ends, more));
    });
}
