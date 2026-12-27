// SPDX-License-Identifier: GPL-3.0-only
//! Fight: the foe's strength against the hero's and what each spell would do, or the foes of this stretch.

use super::{Sight, P};
use crate::fight::Fight;
use crate::kit::n;
use mdpages::ui::{when, Pen};

fn strength(pen: &mut Pen, share: f32) {
    pen.fill(0.0, 0.0, pen.width, pen.height, [0x2a, 0x2f, 0x45, 255]);
    if share > 0.0 {
        let least = (pen.height / 7.0).round();
        pen.fill(0.0, 0.0, (pen.width * share.min(1.0)).round().max(least), pen.height, [0xff, 0x7a, 0x5c, 255]);
    }
}

fn figure(p: &mut P, label: &str, [now, most]: [i32; 2], low: bool) {
    p.el("div", &[], |p| {
        p.say("span", &["gold"], &format!("{label} "));
        p.say("span", &[when(low, "loss")], &format!("{now} / {most}"));
    });
}

pub fn fight<'a>(p: &mut P<'a>, s: Sight<'a>, v: &'a Fight) {
    p.el("div", &["sov"], |p| {
        p.el("div", &["words"], |p| {
            p.el("div", &["halves"], |p| {
                figure(p, "HP", [v.hp, v.max_hp], v.hp * 4 <= v.max_hp);
                figure(p, "MP", [v.mp, v.max_mp], false);
            });
            if v.now { battle(p, v) } else { around(p, s, v) }
        });
    });
}

fn battle<'a>(p: &mut P<'a>, v: &'a Fight) {
    let Some(foe) = &v.foe else { return };
    let two = v.standing.len() > 1;
    let title = if two && !v.boss { format!("{}, {} left", foe.name, v.standing.len()) } else { foe.name.into() };
    p.say("div", &["title"], &title);
    p.el("div", &[if two { "halves" } else { "" }], |p| {
        for &hp in &v.standing {
            p.el("div", &["foe"], |p| {
                p.ornament(&["strength"], move |pen| strength(pen, hp as f32 / foe.hp.max(1) as f32));
                p.say("span", &[], &n(hp));
            });
        }
    });
    if v.boss && v.standing.is_empty() {
        p.say("div", &[], "How much strength is left cannot be read.");
    }
    match foe.hits {
        None => p.say("div", &["loss"], "You wear no sword: you cannot strike"),
        Some(hits) if foe.hp > 0 => {
            let (whom, about) = (if v.boss && two { "each half" } else { "one" }, if v.boss { "about " } else { "" });
            let plural = if hits == 1 { "" } else { "s" };
            p.say("div", &[], &format!("Your sword fells {whom} in {about}{} hit{plural} from full", n(hits)));
        }
        _ => {}
    }
    // The hit at which he falls, rounded up.
    let stand = (v.hp + foe.takes - 1) / foe.takes;
    let falls = if stand <= 1 { "the next one fells you".into() } else { format!("you fall at hit {}", n(stand)) };
    p.say("div", &[when(stand <= 3, "loss")], &format!("Its hit takes {} HP: {falls}", n(foe.takes)));
    if !v.boss {
        p.say("div", &[], &format!("Each gives {} experience and {} kims", n(foe.exp), n(foe.kims)));
    }
    if v.cursed {
        return p.say("div", &["loss"], "No spell works while you wear a cursed piece");
    }
    if v.spells.is_empty() {
        return;
    }
    p.el("div", &["spells"], |p| {
        ["Spell", "Harm", "", "MP"].iter().for_each(|head| p.say("div", &["gold"], head));
        for spell in &v.spells {
            let colour = when(spell.resisted, "loss");
            p.say("div", &[if spell.readied { "gain" } else { colour }], &spell.name);
            p.say("div", &[colour], &n(spell.damage));
            p.say("div", &[colour], if spell.resisted { "it resists" } else { spell.what });
            let mp = format!("{}{}", spell.mp, if spell.short { " short" } else { "" });
            p.say("div", &[when(spell.short, "loss"), colour], &mp);
        }
    });
}

fn around<'a>(p: &mut P<'a>, s: Sight<'a>, v: &'a Fight) {
    if v.around.is_empty() {
        return p.say("div", &[], "Foes are told on the road, in caves and in a fight.");
    }
    p.say("div", &["title"], "Foes on this stretch");
    p.el("div", &["foes"], |p| {
        p.say("div", &[], "");
        ["HP", "Hits", "Takes", "Exp", "Kims"].iter().for_each(|head| p.say("div", &["gold"], head));
        for foe in &v.around {
            p.say("div", &["name"], foe.name);
            p.say("div", &[], &n(foe.hp));
            p.say("div", &[], &foe.hits.map_or("none".into(), n));
            p.say("div", &[when(foe.takes * 4 >= v.hp, "loss")], &n(foe.takes));
            p.say("div", &[], &n(foe.exp));
            p.say("div", &[], &n(foe.kims));
        }
    });
    p.say("div", &[], "Hits: of your sword to fell one. Takes: HP a hit costs you in this armour.");
    if s.v.party.sword.is_none() {
        p.say("div", &["loss"], "You wear no sword");
    }
}
