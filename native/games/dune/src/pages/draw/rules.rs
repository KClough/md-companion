// SPDX-License-Identifier: GPL-3.0-only
//! The Rules page: what the game does not tell, one subject at a time.

use super::look::{page, Sight, P};
use crate::pages::tables::RULES;
use crate::pages::Ask;
use mdpages::ui::when;
use mdpages::Act;

pub const STYLE: &str = "
.d-page .tabs { display: flex; flex-wrap: wrap; gap: 0.25em; margin-bottom: 0.5em; }
.d-page .tabs button { flex: 1 0 auto; height: 1.8em; padding: 0 0.3em; }
.d-page .rule-line { display: flex; gap: 0.4em; margin-bottom: 0.3em; }
.d-page .rule-line i { display: block; flex: none; width: 0.3em; height: 0.3em; margin-top: 0.38em; background: var(--head); }
.d-page .rule-line div { flex: 1; min-width: 0; }
";

pub fn rules(p: &mut P, s: &Sight) {
    page(p, "", |p| {
        let Some(facts) = &s.views.facts else { return p.say("div", &[], "Shown on the battlefield.") };
        p.el("div", &["tabs"], |p| {
            for rule in RULES {
                p.button(&[when(rule.id == s.pages.rule, "on lit")], Act::Do(Ask::Rule(rule.id)), |p| p.text(rule.name));
            }
        });
        for rule in RULES.iter().filter(|r| r.id == s.pages.rule) {
            for line in (rule.lines)(&facts.figures) {
                p.el("div", &["rule-line"], |p| {
                    p.el("i", &[], |_| {});
                    p.say("div", &[], &line);
                });
            }
        }
    });
}
