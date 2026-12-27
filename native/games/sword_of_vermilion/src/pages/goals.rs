// SPDX-License-Identifier: GPL-3.0-only
//! Goals: the story's next step, how to take it at a tap, the rings, and what is worth a detour.

use super::{how_button, Sight, P};
use crate::story::Story;

pub fn goals<'a>(p: &mut P<'a>, s: Sight<'a>, v: &'a Story) {
    let guide = s.guide();
    p.el("div", &["sov"], |p| {
        p.el("div", &["words"], |p| {
            p.say("div", &["gold"], "Next");
            p.say("div", &["title"], v.aim);
            if !guide.how {
                return p.say("div", &[], "Tap Show how for where to look, who to ask and what to bring.");
            }
            v.how.iter().for_each(|line| p.say("div", &["how"], line));
            if !v.extras.is_empty() {
                p.say("div", &["gold"], "Worth a detour");
            }
            for extra in &v.extras {
                p.say("div", &["sky"], extra.aim);
                extra.how.iter().for_each(|line| p.say("div", &["how"], line));
            }
        });
        let rings = match v.rings.len() {
            0 => "Rings of good: none yet".into(),
            held => format!("Rings of good, {held} of 8: {}", v.rings.join(", ")),
        };
        p.say("div", &["gold"], &rings);
        p.el("div", &["bar"], |p| how_button(p, guide, ["Show how", "Hide how"]));
    });
}
