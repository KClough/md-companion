// SPDX-License-Identifier: GPL-3.0-only
//! Party: the hero's figures, kit and spells. Journey: the same in short, for a strip beside the game.

use super::{map, Sight, P};
use crate::kit::n;
use crate::party::Party;
use mdpages::map::Open;
use mdpages::ui::{when, Colour, Own};

fn rows(p: &Party) -> Vec<(&'static str, String)> {
    let worn = |piece: &Option<String>| piece.clone().unwrap_or("none".into());
    let mut rows = vec![
        ("Level", p.level.to_string()),
        ("HP", format!("{} / {}", p.hp, p.max_hp)),
        ("MP", format!("{} / {}", p.mp, p.max_mp)),
        ("Kims", n(p.kims)),
        ("Exp / next", format!("{} / {}", n(p.exp), n(p.next))),
        ("STR / AC", format!("{} / {}", p.str, p.ac)),
        ("INT/DEX/LUK", format!("{}/{}/{}", p.int, p.dex, p.luk)),
    ];
    if p.poisoned {
        rows.push(("Poisoned", "yes".into()));
    }
    rows.extend([("Sword", worn(&p.sword)), ("Shield", worn(&p.shield)), ("Armour", worn(&p.armour)), ("Readied", worn(&p.readied))]);
    rows
}

fn is_low(p: &Party) -> bool {
    p.hp * 4 <= p.max_hp
}

pub fn party<'a>(p: &mut P<'a>, s: Sight<'a>) {
    let party = &s.v.party;
    let list = |p: &mut P, title: &str, names: &[String]| {
        p.say("div", &["gold"], title);
        p.say("div", &["list"], &if names.is_empty() { "none".into() } else { names.join(", ") });
    };
    p.el("div", &["sov"], |p| {
        p.el("div", &["words"], |p| {
            p.say("div", &["title"], "Party");
            if !s.v.travel.hint.is_empty() {
                p.say("div", &["hint"], &s.v.travel.hint);
            }
            p.el("div", &["columns", when(s.room.units() < 135.0, "narrow")], |p| {
                p.el("div", &["rows"], |p| {
                    for (label, value) in rows(party) {
                        let bad = label == "Poisoned" || label == "HP" && is_low(party);
                        p.say("span", &[], label);
                        p.say("b", &[when(bad, "bad")], &value);
                    }
                });
                p.el("div", &["inventory"], |p| {
                    let kit: Vec<String> = party
                        .equipment
                        .iter()
                        .map(|e| {
                            let worn = if e.worn { " (worn)" } else { "" };
                            format!("{}{worn}{}", e.name, if e.cursed { " (cursed)" } else { "" })
                        })
                        .collect();
                    list(p, "Items", &party.items);
                    list(p, "Spells", &party.spells);
                    list(p, "Equipment", &kit);
                });
            });
        });
    });
}

fn gauge(p: &mut P, words: &str, [now, most]: [i32; 2], colour: Colour) {
    p.say("b", &["gauge"], &format!("{words}  {now} / {most}"));
    p.ornament(&["track"], move |pen| {
        let share = (now as f32 / most.max(1) as f32).min(1.0);
        pen.fill(0.0, 0.0, pen.width, pen.height, [0x29, 0x2e, 0x38, 255]);
        pen.fill(0.0, 0.0, pen.width * share, pen.height, colour);
    });
}

/// Units of height a strip needs for the hint, and for the map below the figures in addition to its width.
const HINT_FROM: f32 = 79.0;
const FIGURES: f32 = 82.0;

pub fn journey<'a>(p: &mut P<'a>, s: Sight<'a>) {
    let (party, travel) = (&s.v.party, &s.v.travel);
    if !party.on || travel.place.is_empty() {
        return;
    }
    let room = s.room;
    p.el("div", &["sov journey"], |p| {
        p.say("div", &["title"], &travel.place);
        let health = if is_low(party) { [0xff, 0x72, 0x61, 255] } else { [0x76, 0xd5, 0x9c, 255] };
        gauge(p, "HP", [party.hp, party.max_hp], health);
        gauge(p, "MP", [party.mp, party.max_mp], [0x84, 0xb6, 0xff, 255]);
        p.say("div", &[], &format!("Level {}", party.level));
        if party.next > party.exp {
            p.say("div", &[], &format!("{} XP to go", n(party.next - party.exp)));
        }
        p.say("div", &[], &format!("{} kims", n(party.kims)));
        if s.v.map.on && travel.place != "Battle" && room.height >= room.width + FIGURES * room.unit {
            // 21 squares of the road.
            let square = (room.width / 21.0).floor().max(4.0);
            let open = if super::is_road(&s.v.map) { Open::At(square / map::DOTS) } else { Open::Fit };
            let side = Own { width: Some(room.width), height: Some(room.width), ..Own::default() };
            p.sized("div", &["inset"], side, |p| p.drawing(&[], move |pen| map::draw(pen, s, &s.pages.inset, open, false)));
        }
        if !travel.hint.is_empty() && room.height >= HINT_FROM * room.unit {
            p.say("div", &[], &travel.hint);
        }
    });
}
