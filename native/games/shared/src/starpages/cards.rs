// SPDX-License-Identifier: GPL-3.0-only
//! The party's cards of Phantasy Star II and III: a name, a level and two bars for each member, and in a battle a short row
//! for each member and each enemy.

use super::{Enemy, Member};
use mdpages::ui::{when, Own, Page};

pub const STYLE: &str = "
.ps4-party { height: 100%; display: grid; grid-template-columns: max-content 1fr; align-content: start; align-items: center; gap: calc(var(--mm) * 1.4) calc(var(--mm) * 2); font-size: calc(var(--mm) * 5); line-height: 1.1; }
.ps4-party .bars { display: flex; flex-direction: column; gap: calc(var(--mm) * 0.8); }
.ps4-party .who { display: flex; flex-direction: column; min-width: 0; }
.ps4-party .who b { font-size: calc(var(--mm) * 6); font-weight: bold; white-space: nowrap; }
.ps4-party .who span { white-space: nowrap; }
.ps4-party .bar { position: relative; display: block; height: calc(var(--mm) * 7); background: #2a2f3b; border-radius: calc(var(--mm) * 1); overflow: hidden; }
.ps4-party .bar i { position: absolute; left: 0; top: 0; bottom: 0; background: #2f7a44; }
.ps4-party .bar.tp i { background: #3d6aa8; }
.ps4-party .bar.gone i { background: #a04848; }
.ps4-party .bar.foe i { background: #a0502e; }
.ps4-party .bar em { position: relative; display: block; line-height: calc(var(--mm) * 7); padding: 0 calc(var(--mm) * 1.2); white-space: nowrap; color: #f2f4f8; }
.ps4-party .odd b, .ps4-party .odd .cond { color: #e0b15a; }
.ps4-party .down b, .ps4-party .down .cond { color: #ff8a8a; }
.ps4-party .two { display: grid; grid-template-columns: 1fr 1fr; gap: calc(var(--mm) * 2); }
.ps4-party.narrow { grid-template-columns: 1fr; }
.ps4-party.narrow .who { flex-direction: row; align-items: baseline; gap: calc(var(--mm) * 2); }
.ps4-party.narrow .bars { flex-direction: row; }
.ps4-party.narrow .bar { flex: 1 1 0; }
";

pub const LOOK: &str = "
.look .ps4-party .who b { font-size: var(--gs-head); }
.look .ps4-party .bar { border-radius: 0; }
";

fn bar<A>(p: &mut Page<A>, kind: &str, now: i32, most: i32, words: &str) {
    let full = if most > 0 { (now as f32 / most as f32 * 100.0).round().clamp(0.0, 100.0) } else { 0.0 };
    p.el("span", &["bar", kind], |p| {
        p.sized("i", &[], Own::percent(full), |_| {});
        p.say("em", &[], words);
    });
}

fn state(m: &Member) -> (&'static str, String) {
    let first = [(m.down, "down"), (m.poisoned, "poisoned")].into_iter().filter(|w| w.0).map(|w| w.1);
    let all: Vec<&str> = first.chain(m.conditions.iter().flatten().copied()).collect();
    (if m.down { "down" } else if all.is_empty() { "" } else { "odd" }, all.join(", "))
}

pub fn party<A>(p: &mut Page<A>, members: &[Member], narrow: bool) {
    if members.is_empty() {
        return p.say("p", &[], "No party");
    }
    let figures = |now: i32, most: i32| if most > 0 { format!("{now} / {most}") } else { "-".into() };
    p.el("div", &["ps4-party", when(narrow, "narrow")], |p| {
        for m in members {
            let (kind, words) = state(m);
            p.el("div", &["who", kind], |p| {
                p.say("b", &[], &m.name);
                p.el("span", &[], |p| {
                    p.text(&format!("Lv {}{}", m.level, if words.is_empty() { "" } else { ", " }));
                    if !words.is_empty() {
                        p.say("span", &["cond"], &words);
                    }
                });
            });
            p.el("div", &["bars"], |p| {
                bar(p, when(m.down, "gone"), m.hp, m.hp_max, &format!("HP {}", figures(m.hp, m.hp_max)));
                bar(p, "tp", m.tp, m.tp_max, &format!("TP {}", figures(m.tp, m.tp_max)));
            });
        }
    });
}

pub fn battle<A>(p: &mut Page<A>, members: &[Member], enemies: &[Enemy], tight: bool) {
    let figures = |name: &str, now: i32, most: i32| match (tight, most) {
        (true, 1..) => format!("{now}/{most}"),
        (true, _) => "-".into(),
        (false, 1..) => format!("{name} {now}/{most}"),
        (false, _) => format!("{name} -"),
    };
    p.el("div", &["ps4-party battle"], |p| {
        for m in members {
            let (kind, words) = state(m);
            p.el("div", &["who", kind], |p| {
                p.say("b", &[], &m.name);
                if !words.is_empty() {
                    p.say("span", &["cond"], &words);
                }
            });
            p.el("div", &["two"], |p| {
                bar(p, when(m.down, "gone"), m.hp, m.hp_max, &figures("HP", m.hp, m.hp_max));
                bar(p, "tp", m.tp, m.tp_max, &figures("TP", m.tp, m.tp_max));
            });
        }
        for e in enemies {
            p.el("div", &["who"], |p| p.say("b", &[], &e.name));
            p.el("div", &["two"], |p| bar(p, "foe", e.hp, e.hp_max, &figures("HP", e.hp, e.hp_max)));
        }
    });
}
