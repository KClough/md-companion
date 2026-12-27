// SPDX-License-Identifier: GPL-3.0-only
//! The pages Status, Rings and Guardian.

use super::{Ask, LOW_AIR, NO_ACT, P};
use crate::act::{Hunt, Stage, RINGS_FOR_STAGE};
use crate::status::Views;
use mdpages::ui::when;
use mdpages::Act;

pub fn status(p: &mut P, v: &Views) {
    p.el("div", &["s2"], |p| {
        let Some(act) = &v.act else { return p.say("h3", &[], NO_ACT) };
        p.say("h3", &[], &act.title);
        if let Some(air) = act.air {
            let low = air <= LOW_AIR;
            p.say("div", &["air", when(low, "low")], &format!("{} {air} s", if low { "Low air" } else { "Air" }));
        }
        p.el("div", &["scores"], |p| {
            let (rings, score, lives) = (act.rings.to_string(), act.score.to_string(), act.lives.to_string());
            for (label, value) in [("Rings", &rings), ("Time", &act.time), ("Score", &score), ("Lives", &lives)] {
                p.say("span", &[], label);
                p.say("b", &[when(label == "Rings" && act.rings == 0, "empty")], value);
            }
        });
    });
}

fn more(n: i32) -> String {
    if n > 0 { format!("{n} more") } else { "Ready".into() }
}

/// What the rings are for, a line each: what it is, how far, and whether it is there.
fn ring_rows(h: &Hunt) -> Vec<(String, String, bool)> {
    let had = h.emeralds.iter().filter(|&&had| had).count();
    let enough = h.rings >= RINGS_FOR_STAGE;
    let mut rows = vec![("Rings held".to_string(), h.rings.to_string(), false)];
    let mut row = |label: &str, value: String, good: bool| rows.push((label.into(), value, good));
    if h.laid != 0 {
        row("In the act", format!("{} of {} left", h.lying, h.laid), false);
    }
    if h.boxed != 0 {
        row("In monitors", h.boxed.to_string(), false);
    }
    if let Some(life) = h.life {
        row(&format!("Extra life at {life}"), more(life - h.rings), false);
    }
    if had < 7 && h.all_posts != 0 {
        row("Special stage at 50", more(RINGS_FOR_STAGE - h.rings), enough && h.posts > 0);
        row("Star posts for it", format!("{} of {}", h.posts, h.all_posts), false);
    }
    if !h.tails {
        let words = if h.is_super {
            "Now".into()
        } else if had < 7 {
            format!("{} emeralds more", 7 - had)
        } else if enough {
            "Jump".into()
        } else {
            more(RINGS_FOR_STAGE - h.rings)
        };
        row("Super Sonic", words, h.is_super || had == 7 && enough);
    }
    rows
}

/// What is still to do in the special stage, and whether it can be done.
fn stage_words(s: &Stage) -> (String, bool) {
    let short = s.wants - s.rings;
    if short <= 0 {
        ("Enough. Keep clear of the bombs.".into(), true)
    } else if s.ahead < short {
        (format!("{short} more, but only {} ahead", s.ahead), false)
    } else {
        (format!("{short} more. {} still ahead", s.ahead), true)
    }
}

/// A diamond for each emerald, green for one that was won.
fn gems(p: &mut P, emeralds: &[bool; 7]) {
    p.el("div", &["gems"], |p| {
        for &had in emeralds {
            p.ornament(&["gem", when(had, "on")], move |pen| {
                let (w, h) = (pen.width, pen.height);
                let diamond = |by: f32| [[w / 2.0, by], [w - by, h / 2.0], [w / 2.0, h - by], [by, h / 2.0]];
                let edge = if had { [255; 4] } else { [0x7f, 0xb4, 0xe8, 255] };
                pen.polygon(&diamond(0.0), edge);
                pen.polygon(&diamond((w / 9.0).max(3.0)), if had { [0x5d, 0xff, 0x8a, 255] } else { [0x10, 0x18, 0x50, 255] });
            });
        }
    });
}

pub fn rings(p: &mut P, v: &Views) {
    p.el("div", &["s2 page"], |p| {
        if let Some(s) = &v.stage {
            let (words, good) = stage_words(s);
            p.say("h3", &[], &format!("Special stage {}", s.stage));
            p.say("p", &[], &format!("Part {} of {}", s.part, s.parts));
            p.say("div", &["huge"], &format!("{} of {}", s.rings, s.wants));
            p.say("p", &[if good { "good" } else { "empty" }], &words);
            return gems(p, &s.emeralds);
        }
        let (Some(act), Some(hunt)) = (&v.act, &v.hunt) else { return p.say("h3", &[], NO_ACT) };
        p.say("h3", &[], &act.title);
        p.el("div", &["scores"], |p| {
            for (label, value, good) in ring_rows(hunt) {
                p.say("span", &[], &label);
                p.say("b", &[when(good, "good")], &value);
            }
        });
        gems(p, &hunt.emeralds);
        if hunt.lying != 0 {
            p.say("p", &[], "All rings of the act: 50000 points");
        }
    });
}

pub fn guardian(p: &mut P, v: &Views, how: bool) {
    p.el("div", &["s2 page"], |p| {
        let Some(g) = &v.guardian else {
            return p.say("p", &[], "A guardian’s hits show here while you fight one.");
        };
        p.say("h3", &[], g.name);
        p.say("div", &["huge"], &g.left.to_string());
        p.say("p", &[], if g.left == 1 { "hit left" } else { "hits left" });
        p.el("div", &["pips"], |p| {
            for n in 0..g.all {
                p.el("i", &[when(n < g.left, "on")], |_| {});
            }
        });
        if how {
            p.say("p", &[if g.open { "good" } else { "empty" }], if g.open { "Can be hit now" } else { "Not now" });
            p.say("p", &[], g.how);
        }
        p.button(&["tap", when(how, "on")], Act::Do(Ask::How), |p| p.text(if how { "Hide how" } else { "Show how" }));
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn what_the_rings_are_for() {
        let mut h = Hunt { rings: 60, laid: 200, lying: 150, boxed: 20, life: Some(100), posts: 1, all_posts: 3, emeralds: [true; 7], tails: false, is_super: false };
        let last = |h: &Hunt| ring_rows(h).pop().unwrap();
        assert_eq!(last(&h), ("Super Sonic".into(), "Jump".into(), true));
        assert!(ring_rows(&h).iter().all(|row| row.0 != "Star posts for it"));
        h.emeralds[3] = false;
        assert_eq!(last(&h), ("Super Sonic".into(), "1 emeralds more".into(), false));
        assert!(ring_rows(&h).contains(&("Special stage at 50".into(), "Ready".into(), true)));
    }
}
