// SPDX-License-Identifier: GPL-3.0-only
//! What the pages share: their styles, and the buttons for tabs and settings.
//!
//! With the game's own look, text has the normal letter size and names the larger one. Nothing is smaller, and
//! nothing that is to be read is grey.

use crate::pages::{Ask, Level, Pages, Switch};
use crate::views::{Companion, Settings};
use mdpages::ui::{when, Page};
use mdpages::{Act, Room, Style};

const SHEET: &str = "
.mm2 { position: relative; display: flex; gap: calc(var(--mm) * 2); width: 100%; height: 100%; }
.mm2.tall, .mm2.list { flex-direction: column; }
.mm2 .chart { flex: none; display: flex; box-sizing: border-box; }
.mm2 .chart canvas { flex: 1; }
.mm2 .side { flex: 1; min-width: 0; min-height: 0; display: flex; flex-direction: column; gap: calc(var(--mm) * 1); overflow: hidden; }
.mm2 .title { font-weight: 650; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.mm2.map .title { white-space: normal; line-clamp: 2; }
.mm2 .small, .mm2 .dim, .mm2 .more, .mm2 .warn, .mm2 .card div { font-size: calc(var(--mm) * 4); line-height: calc(var(--mm) * 5.2); }
.mm2 .small, .mm2 .dim, .mm2 .more { color: #9aa3b5; }
.mm2 .warn, .mm2 .lack, .mm2 .hurt { color: #e0b15a; }
.mm2 .ok, .mm2 .better { color: #7fd08f; }
.mm2 .down, .mm2 .worse { color: #d07070; }
.mm2 .grow { flex: 1; min-height: 0; overflow-y: auto; }
.mm2 .buttons { flex: none; display: flex; flex-wrap: wrap; gap: calc(var(--mm) * 2); }
.mm2 button { flex: 1; min-width: calc(var(--mm) * 12); min-height: calc(var(--mm) * 12); box-sizing: border-box; border: 2px solid #333a4a; border-radius: calc(var(--mm) * 1.5); background: #1b202b; color: #dfe4ec; font-size: calc(var(--mm) * 4); line-height: calc(var(--mm) * 4.4); padding: 0 calc(var(--mm) * 1); }
.mm2 button.on { border-color: #66aaff; background: #182a44; color: #fff; }
.mm2 button.off { color: #5d6577; }
.mm2 .pins { flex: 1; display: flex; flex-wrap: wrap; align-content: stretch; gap: calc(var(--mm) * 2); }
.mm2 .pins button { flex-basis: 30%; font-size: calc(var(--mm) * 5); }
.mm2.dash { font-size: calc(var(--mm) * 4); line-height: calc(var(--mm) * 5.2); gap: calc(var(--mm) * 0.5); }
.mm2 .scroll { flex: 1; min-height: 0; overflow-y: auto; padding-right: calc(var(--mm) * 2); }
.mm2 .title, .mm2 h2 { flex: none; }
.mm2.world .title { white-space: normal; }
.mm2 .line, .mm2 .card, .mm2 .member { padding: calc(var(--mm) * 1) 0; border-top: 1px solid #262c3a; }
.mm2 .line.unseen { color: #a9b1c4; }
.mm2 .member { display: grid; grid-template-columns: minmax(0, 1fr) auto; column-gap: calc(var(--mm) * 2); }
.mm2 .member b, .mm2 .card b { font-weight: 650; }
.mm2 .more { grid-column: 1 / -1; }
.mm2 .nums, .mm2 .hp { color: #c5cad6; }
.mm2 .summary { min-height: calc(var(--mm) * 12); display: flex; align-items: center; }
.mm2 .item { display: inline-block; padding: calc(var(--mm) * 1.5) calc(var(--mm) * 1); text-decoration: underline dotted; }
.mm2 .item.on { color: #7fd08f; }
.mm2 h2 { margin: calc(var(--mm) * 2) 0 0; font-weight: 650; }
.mm2.recap h2 { margin-top: 0; }
.mm2.recap button { margin-top: calc(var(--mm) * 3); flex: none; }
.mm2 .spells .line, .mm2 .town .line, .mm2 .hirelings .line { font-size: calc(var(--mm) * 4); line-height: calc(var(--mm) * 5.2); }
.mm2 .spell { display: grid; grid-template-columns: minmax(0, 1fr) auto; column-gap: calc(var(--mm) * 3); }
.mm2 .spell b { font-weight: 650; }
.mm2 .spell .does, .mm2 .spell .who { grid-column: 1 / -1; }
.mm2 .spells .level { margin-top: calc(var(--mm) * 2); color: #e0b15a; }
.mm2 .odds { display: grid; grid-template-columns: minmax(0, 1fr) auto auto; column-gap: calc(var(--mm) * 3); margin: calc(var(--mm) * 1) 0; }
.mm2 .odds .chance { text-align: right; }
.mm2 .codexpane { flex: 1; min-height: 0; display: flex; flex-direction: column; gap: calc(var(--mm) * 1); }
.mm2 .codexrow { flex: none; display: flex; align-items: center; gap: calc(var(--mm) * 2); }
.mm2 .codexrow button { flex: none; min-width: calc(var(--mm) * 18); white-space: nowrap; font-size: calc(var(--mm) * 5); }
.mm2 .codexrow button.search { flex: 1; min-width: 0; text-align: left; padding: 0 calc(var(--mm) * 2); overflow: hidden; text-overflow: ellipsis; }
.mm2 .codexrow .ct { flex: 1; min-width: 0; font-size: calc(var(--mm) * 5.5); font-weight: 650; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.mm2 .keys { flex: none; display: flex; gap: calc(var(--mm) * 0.8); }
.mm2 .keys button { flex: 1 1 0; min-width: 0; font-size: calc(var(--mm) * 5); }
.mm2 .keys button.wide { flex: 3 1 0; }
.mm2 .codexlist { display: grid; grid-template-columns: 1fr 1fr; gap: calc(var(--mm) * 1) calc(var(--mm) * 2); align-content: start; }
.mm2 .codexlist > .dim { grid-column: 1 / -1; }
.mm2 .codexlist button { min-width: 0; text-align: left; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-size: calc(var(--mm) * 5); padding: 0 calc(var(--mm) * 2); }
.mm2 .codexdetail div, .mm2 .codexlist > .dim { font-size: calc(var(--mm) * 5); line-height: calc(var(--mm) * 6.4); padding: calc(var(--mm) * 0.5) 0; color: #dfe4ec; }
.mm2 .line.haswalk { display: flex; align-items: center; gap: calc(var(--mm) * 2); }
.mm2 .line.haswalk span { flex: 1; min-width: 0; }
.mm2 button.walkbtn { flex: none; min-width: calc(var(--mm) * 16); }
.mm2 .buttons button.wholerow { flex-basis: 100%; }
.mm2.list > .buttons { gap: calc(var(--mm) * 1); }
.mm2.list > .buttons button { flex: 1 1 auto; }
.mm2.map .buttons button:not(.wholerow) { flex: 1 1 auto; }
.mm2.list > .buttons button.sharedrow, .mm2.tall .buttons button.sharedrow { flex-basis: 40%; }
.mm2 .walkline { flex: none; color: #dfe4ec; }
.mm2 .walkline.stopped { color: #e0b15a; }
.mm2 .walkline.arrived { color: #7fd08f; }
.mm2 .walkrow { flex: none; display: flex; align-items: center; gap: calc(var(--mm) * 2); }
.mm2 .walkrow .walkline { flex: 1; min-width: 0; }
.mm2-compare { width: 100%; height: 100%; display: flex; }
.mm2-compare canvas { flex: 1; }
";

/// The game's look: carved wood round royal blue, silver letters, gold for names and for what is on.
const LOOK: &str = "
.look .mm2 .title, .look .mm2 h2, .look .mm2 .member b, .look .mm2 .card b, .look .mm2 .codexrow .ct { font-size: var(--gs-head); }
.look .mm2 .title, .look .mm2 h2, .look .mm2 .codexrow .ct { color: var(--gs-gold); }
.look .mm2 button { padding: calc(var(--mm) * 0.8) calc(var(--mm) * 2); line-height: 1.15; background: var(--gs-back); color: var(--gs-text); border-color: transparent; border-radius: 0; frame: var(--gs-button-fw); }
.look .mm2.map .buttons button { padding: calc(var(--mm) * 0.6) calc(var(--mm) * 1.2); --gs-button-fw: calc(var(--gs-step) * 1.6); }
.look .mm2.list > .buttons button { padding: calc(var(--mm) * 0.6) calc(var(--gs-step) * 1.4); --gs-button-fw: calc(var(--gs-step) * 1.6); }
.look .mm2 .keys button { padding: calc(var(--mm) * 0.6) 0; --gs-button-fw: calc(var(--gs-step) * 1.6); }
.look .mm2 .nums, .look .mm2 .hp { color: var(--gs-text); }
.look .mm2 .small, .look .mm2 .dim, .look .mm2 .more, .look .mm2 .line, .look .mm2 .card div { line-height: 1.25; }
.look .mm2 .small, .look .mm2 .dim, .look .mm2 .more, .look .mm2 .line.unseen, .look .mm2 .walkline, .look .mm2 .codexdetail div { color: var(--gs-text); }
.look .mm2 .warn, .look .mm2 .lack, .look .mm2 .hurt, .look .mm2 .walkline.stopped, .look .mm2 .spell b, .look .mm2 .spells .level { color: var(--gs-gold); }
.look .mm2 .ok, .look .mm2 .better, .look .mm2 .item.on, .look .mm2 .walkline.arrived { color: #7fd08f; }
.look .mm2 .down, .look .mm2 .worse { color: #ff8888; }
.look .mm2 button.on { color: var(--gs-gold); }
.look .mm2 button.off { opacity: 0.45; }
.look .mm2 .line, .look .mm2 .card, .look .mm2 .member { border-top-color: var(--gs-wood); }
.look .mm2 .codexrow button.search { frame: none; border-color: var(--gs-tan); }
.look .mm2 .chart { border: 2px solid var(--gs-wood); }
";

pub const STYLE: Style = Style { sheets: &[SHEET], letters: [5.0, 6.2], look: &[LOOK] };

/// A page being laid out.
pub type P<'a> = Page<'a, Act<Ask>>;

/// What a page is laid out from. `seen!` adds a method for each view.
#[derive(Clone, Copy)]
pub struct Sight<'a> {
    pub pages: &'a Pages,
    pub companion: &'a Companion,
    pub settings: &'a Settings,
    pub room: Room<'a>,
}

/// A button with a label, highlighted while `on`.
pub fn button(p: &mut P, names: &[&str], on: bool, ask: Ask, words: &str) {
    let names: Vec<&str> = names.iter().copied().chain([when(on, "on")]).collect();
    p.button(&names, Act::Do(ask), |p| p.text(words));
}

/// The button of a setting. `short` replaces its value's label where the row has no room for it.
pub fn level(p: &mut P, s: &Sight, names: &[&str], on: bool, level: Level, title: &str, short: Option<&str>) {
    let word = short.unwrap_or(level.word(s.settings));
    button(p, names, on, Ask::Level(level), &format!("{title}: {word}"));
}

pub fn switch(p: &mut P, names: &[&str], on: bool, switch: Switch, title: &str) {
    button(p, names, on, Ask::Switch(switch), &format!("{title}: {}", if on { "On" } else { "Off" }));
}

/// The warning that records are not being saved, if any.
pub fn unsaved(p: &mut P, s: &Sight) {
    if !s.companion.unsaved.is_empty() {
        p.say("div", &["small warn"], &s.companion.unsaved);
    }
}

/// "5,6: " before words about a square, where it is known.
pub fn square(x: Option<i32>, y: Option<i32>) -> String {
    x.zip(y).map_or(String::new(), |(x, y)| format!("{x},{y}: "))
}

pub fn walking(s: &Sight) -> bool {
    s.walk().state == "walking"
}

/// Whether a walk can be started here and now.
pub fn can_walk(s: &Sight) -> bool {
    s.walk().on && s.walk().refused.is_empty()
}

/// The Tap to walk line: how the walk goes or why it stopped, or with a square picked why none can be started.
pub fn walk_line<'a>(s: &Sight<'a>, picked: bool) -> &'a str {
    let walk = s.walk();
    if !walk.on {
        ""
    } else if walk.state != "idle" && !walk.text.is_empty() {
        &walk.text
    } else if picked {
        &walk.refused
    } else {
        ""
    }
}
