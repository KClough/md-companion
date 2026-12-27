// SPDX-License-Identifier: GPL-3.0-only
//! What the pages share: the styles, portraits and the party's cards.
//!
//! Letters: what is read at a glance is of the plain size, `t5` or `t6`; `t3` is for a note that can be passed over.
//! What can be pressed is 12 units high.

use crate::pages::read::{Card, More, Views};
use crate::pages::{Ask, Pages};
use mdpages::ui::{when, Own, Page};
use mdpages::{signs, Act, Room};
pub use shared::starpages::look::{bar, health, page};

pub const STYLE: &str = "
.p4 .face, .p4 .icon { display: block; flex: none; }
.p4 .party { display: flex; gap: calc(var(--u) * 1); flex: none; }
.p4 .party > .box { flex: 1 1 0; display: flex; flex-direction: row; justify-content: flex-start; gap: calc(var(--u) * 1); padding: calc(var(--u) * 0.5); align-items: center; position: relative; min-height: calc(var(--u) * 11.5); }
.p4 .party > .box > div { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: calc(var(--u) * 0.4); }
.p4 .party > .tight { flex: 1 1 auto; }
.p4 .party .small .row { display: flex; gap: calc(var(--u) * 0.6); align-items: center; }
.p4 .party .small .bars { flex: 1 0 2.75em; min-width: 0; display: flex; flex-direction: column; gap: calc(var(--u) * 0.5); }
.p4 .party .small .under { text-align: center; }
.p4 .party .down { opacity: 0.55; }
.p4 .turn { display: inline-block; min-width: 1.1em; text-align: center; background: var(--gold); color: #000; padding: 0 0.12em; box-sizing: border-box; }
.p4 .party .turn { position: absolute; top: 0; left: 0; }
.p4 .quests { display: flex; flex-direction: column; gap: calc(var(--u) * 0.9); padding-right: var(--u); }
.p4 .q-goal { display: flex; gap: calc(var(--u) * 1.2); padding: calc(var(--u) * 1.2); }
.p4 .q-done { display: flex; flex-direction: column; gap: calc(var(--u) * 0.6); }
.p4 .q-before { display: flex; gap: calc(var(--u) * 1.2); }
.p4 .tick { flex: none; width: 0.9em; height: 0.9em; color: var(--green); }
.p4 .q-guild { border-top: 2px solid var(--dark); margin-top: calc(var(--u) * 0.6); padding-top: calc(var(--u) * 1); }
.p4 .q-job { display: flex; flex-direction: column; gap: calc(var(--u) * 0.4); }
.p4 .q-job.box { padding: calc(var(--u) * 1) calc(var(--u) * 1.2); }
.p4 .q-job.line { flex-direction: row; padding-left: calc(var(--u) * 3); }
.p4 .q-head { margin-top: calc(var(--u) * 0.8); }
.p4.narrow .under { font-size: calc(var(--u) * 3.5); }
";

/// In the game's own look: its letters as large as the headings of most games, as they are thin.
pub const LOOK: &str = "
.themed .pp-title, .themed .pp-list button, .themed .pp-list button.on { font-size: var(--gs-head); }
.look .p4 * { font-size: var(--gs-head); }
.look .p4 .t3, .look .p4 .t3 * { font-size: var(--gs-body); }
.look .p4 .t5, .look .p4 .t5 * { font-size: calc(var(--gs-step) * (var(--gs-kh) + 1)); }
.look .p4 .t6, .look .p4 .t6 * { font-size: calc(var(--gs-step) * (var(--gs-kh) + 2)); }
.look .p4 .box { border-radius: 0; }
";

/// The page being written.
pub type P<'a> = Page<'a, Act<Ask>>;

/// All a page is written from.
#[derive(Clone, Copy)]
pub struct Sight<'a> {
    pub pages: &'a Pages,
    pub views: &'a Views,
    pub room: Room<'a>,
}

impl Sight<'_> {
    /// The column beside the game on one screen: too narrow for the full layout.
    pub fn narrow(&self) -> bool {
        self.room.units() < 110.0
    }

    /// Pixels of the screen for one of a picture: `most` on the screen of a Retroid Pocket Duo, with 8.13 to a layout
    /// unit, and fewer on a coarser one.
    pub fn dots(&self, most: f32) -> f32 {
        (most * self.room.unit / 8.13).round().clamp(1.0, most)
    }

    /// The same for pictures in a row that must not get too long: never more than their share, but for a rounding.
    pub fn dots_in_row(&self, most: f32) -> f32 {
        (most * self.room.unit / 8.13 + 0.1).floor().clamp(1.0, most)
    }

    /// A portrait at so many `dots`.
    pub fn face(&self, p: &mut P, id: i32, scale: f32) {
        self.face_as(p, &["face"], id, scale);
    }

    pub fn face_as(&self, p: &mut P, names: &[&str], id: i32, scale: f32) {
        let side = crate::pages::read::rom::FACE as f32 * self.dots(scale);
        match self.room.picture(&format!("face {id}")) {
            Some(face) => p.picture(names, face, side, side),
            None => p.sized("span", names, Own { width: Some(side), height: Some(side), ..Own::default() }, |_| {}),
        }
    }

    /// The picture of an element, `dots` for one of its pixels; none for a word that is no element.
    pub fn icon(&self, p: &mut P, element: &str, dots: f32) {
        if let Some(icon) = self.room.picture(&format!("icon {element}")) {
            let side = ICON as f32 * dots;
            p.picture(&["icon"], icon, side, side);
        }
    }
}

/// Pixels along the picture of an element.
pub const ICON: usize = 11;

/// What the pages say with a cartridge whose tables are not the ones they know.
pub fn unknown(p: &mut P) {
    p.say("p", &[], "This panel needs the American cartridge of the game.");
}

/// What is on a member's card: the portrait with HP and TP on their bars. Up to three members have room for the name and
/// "25/34"; with four or five the portrait says who it is and the bars how full, so the figures keep their size. `under`
/// is the last line in a battle: its style and its words, which may be none.
pub fn card(p: &mut P, s: &Sight, m: &Card, count: usize, under: Option<(&str, &str)>) {
    let narrow = s.narrow();
    let roomy = count <= 3 && !narrow;
    let figure = |now: i32, most: i32| if roomy { format!("{now}/{most}") } else { now.to_string() };
    let bars = |p: &mut P| {
        bar(p, m.hp, m.hp_max, health(m.hp, m.hp_max), &figure(m.hp, m.hp_max), 0);
        if m.tp_max > 0 {
            bar(p, m.tp, m.tp_max, "tp", &figure(m.tp, m.tp_max), 0);
        }
    };
    let last = |p: &mut P| {
        if let Some((style, words)) = under {
            // An empty line keeps its height; without the name on the card it says who it is.
            let words = if !words.is_empty() { words } else if roomy { "\u{a0}" } else { &m.name };
            p.el("span", &["cut under", when(narrow, "t3")], |p| p.say("span", &[style], words));
        }
    };
    if roomy {
        s.face(p, m.id, 2.0);
        p.el("div", &[], |p| {
            p.say("span", &["cut"], &m.name);
            bars(p);
            last(p);
        });
    } else {
        p.el("div", &["small"], |p| {
            p.el("span", &["row"], |p| {
                s.face(p, m.id, if narrow { 1.0 } else { 2.0 });
                p.el("span", &["bars"], bars);
            });
            last(p);
        });
    }
}

pub fn star(p: &mut P, names: &[&str]) {
    p.el("span", names, |p| p.ornament(&["star"], signs::star_in));
}

pub fn name_of(more: &More, id: i32) -> &str {
    more.party.iter().find(|m| m.id == id).map_or("", |m| &m.name)
}

/// Words with one of the styles for colours.
pub fn words(p: &mut P, colour: &str, text: &str) {
    p.say("span", &[colour], text);
}
