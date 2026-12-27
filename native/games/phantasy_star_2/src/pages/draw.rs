// SPDX-License-Identifier: GPL-3.0-only
//! The pages, drawn from what `read` found.

pub mod art;
pub mod fight;
pub mod guide;
pub mod plan;
pub mod shop;
pub mod trail;

use super::Ask;
use mdpages::ui::Page;
use mdpages::Act;

/// The page being written.
pub type P<'a> = Page<'a, Act<Ask>>;

pub const STYLE: &str = "
.p4 .change { display: flex; align-items: center; gap: 0.35em; white-space: nowrap; }
.p4 .change .to { flex: none; width: 0.4em; height: 0.7em; }
.ps2-nav { display: flex; gap: calc(var(--u) * 1); flex: none; }
.ps2-nav button { flex: 1; min-height: calc(var(--u) * 12); text-align: center; background: #17264d; color: #fff; border: 2px solid #fff; }
.ps2-nav button.set { color: #fff36b; border-color: #fff36b; }
.ps2-nav button.none { opacity: 0.35; }
";

pub const LOOK: &str = "
.look .p4 .t5, .look .p4 .t5 * { font-size: var(--gs-head); }
.look .p4 .box { border-radius: 0; }
.look .ps2-nav button { background: var(--gs-back); color: var(--gs-text); border-color: transparent; border-radius: 0; frame: var(--gs-button-fw); }
.look .ps2-nav button.set { color: #fff36b; }
";

/// "Attack 17", an arrow like the game's own marks, "12" and how much that is.
fn change(p: &mut P, name: &str, now: &str, after: &str, by: i32) {
    p.el("span", &["change", name], |p| {
        p.say("span", &[], now);
        p.ornament(&["to"], |pen| pen.arrow(false));
        p.say("span", &[], after);
        if by != 0 {
            p.say("b", &[if by > 0 { "green" } else { "red" }], &format!("({by:+})"));
        }
    });
}

/// The first letter in capitals.
fn capital(words: &str) -> String {
    let mut letters = words.chars();
    letters.next().map_or(String::new(), |first| first.to_uppercase().chain(letters).collect())
}
