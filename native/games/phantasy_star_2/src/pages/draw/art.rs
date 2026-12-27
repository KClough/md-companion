// SPDX-License-Identifier: GPL-3.0-only
//! The page of the technique under the cursor.

use super::fight::figure;
use super::P;
use crate::pages::read::arts::Art;
use mdpages::ui::when;

pub const STYLE: &str = "
.ps2-tech { display: flex; flex-direction: column; gap: calc(var(--mm) * 3); overflow: auto; height: 100%; font-size: calc(var(--mm) * 4.4); line-height: 1.4; }
.ps2-tech > * { flex: none; }
.ps2-tech .row { display: flex; align-items: center; justify-content: space-between; gap: var(--mm); flex-wrap: wrap; }
.ps2-tech .spell { font-size: 1.2em; color: #ffdc72; }
.ps2-tech .price { padding: calc(var(--mm) * 2) 0; border-top: 2px solid #fff; border-bottom: 2px solid #fff; }
.ps2-tech .gain { color: #80ffce; }
.ps2-tech .warning { color: #ffbb8a; }
";

fn row(p: &mut P, left: &str, name: &str, right: &str) {
    p.el("div", &["row"], |p| {
        p.say("span", &[], left);
        p.say("span", &[name], right);
    });
}

pub fn art(p: &mut P, t: &Art) {
    p.el("div", &["ps2-tech"], |p| {
        p.el("div", &["row", "spell"], |p| {
            p.say("span", &[], &t.name);
            p.say("span", &[], &format!("{} TP", t.cost));
        });
        p.say("div", &[when(t.danger, "warning")], t.effect);
        p.el("div", &["price"], |p| {
            p.say("div", &[], &format!("{}  {} TP", t.caster, t.tp));
            if t.casts > 0 {
                p.say("div", &[], &format!("{} TP left after one use", t.tp - t.cost));
            } else {
                p.say("div", &["warning"], &format!("Need {} more TP", t.cost - t.tp));
            }
            if t.casts > 1 {
                p.say("div", &[], &format!("{} casts available", t.casts));
            }
        });
        for foe in &t.reach {
            let ends = foe.reach.ends;
            let (name, does) = match foe.reach.hit {
                None => ("warning", "No effect".to_string()),
                Some(hit) if foe.reach.text.is_empty() => (when(ends, "gain"), figure(hit, ends, "")),
                Some(hit) => (when(ends, "gain"), format!("Ends it {}%", hit.chance)),
            };
            row(p, &format!("{}  {} HP", foe.name, foe.most), name, &does);
        }
        for m in &t.targets {
            let good = m.result.starts_with('+') || m.result == "Cure poison";
            row(p, &format!("{}  {}/{}", m.name, m.hp, m.max), when(good, "gain"), &m.result);
        }
    });
}
