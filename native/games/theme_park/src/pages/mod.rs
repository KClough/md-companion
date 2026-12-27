// SPDX-License-Identifier: GPL-3.0-only
//! Theme Park's second screen: the park's figures and map, its rides and bank, and the pages that speak before money is
//! spent and before things go wrong. A tap on the map moves the game's pointer there.
//!
//! In the game's own look the pages have the white capitals that the game writes over its park and menus, on the black of
//! their shadow. The game draws no boxes round its words, so what can be pressed is outlined in the letters' white.

mod advice;
mod choose;
mod park;

pub use advice::Topic;
pub use choose::List;

use crate::guide::{read_guide, Guide};
use crate::park::{read_park, Park};
use choose::Choice;
use mdpages::gamestyle::{self, StyleFacts};
use mdpages::ui::{Look, Tap};
use mdpages::{Act, Console, Entry, Game, Kept, Room, Style, Wanted, Wish};
use std::cell::Cell;

/// What can be pressed.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Ask {
    /// The park's map in place of its figures, and back.
    Figures,
    Map,
    /// One kind of ground on the map, shown or not: its letter in `Park::plan`.
    Key(char),
    List(List),
    Pick(i32),
    /// The map of the visitors who want one thing.
    Want(&'static str),
    Back,
    Topic(Topic),
    /// What research brings next: shown or not.
    Next,
}

/// Names in `Kept`.
const NEXT: &str = "next";
/// Frames between two looks at the memory.
const EVERY: u64 = 4;

/// The ROM holds the font that stays in video memory from tile $7A0 on (code c is tile $7A0 + c), and its palette line.
const FONT_AT: usize = 0x10dd20;
const LINE_AT: usize = 0x70fb4;

/// Capitals in colour 6 with a shadow in colour 1, the black the pages stand on; colour 0 is see-through. Codes `&` and
/// `@` hold a low bar rather than their marks.
const LOOK: StyleFacts = StyleFacts {
    text: 6,
    back: 1,
    shadows: &[0],
    // No frame: nine tiles that stay empty.
    frame: Some([0x2100, 0x2101, 0x2102, 0x2103, 0x2104, 0x2105, 0x2106, 0x2107, 0x2108]),
    frame_line: Some(1),
    capitals: true,
    accept: |look| look.back == [0, 0, 0, 255] && mdpages::ui::contrast(look.text, look.back) >= 7.0,
    ..StyleFacts::new(0x7a0, 0x5a, |code| match code {
        0x26 | 0x40 => None,
        0x21..=0x5a => Some(code as u8 as char),
        _ => None,
    })
};

const SHEET: &str = "
.tp { height: 100%; box-sizing: border-box; overflow: auto; color: #dfe4ec; font-size: calc(var(--mm) * 4.6); line-height: calc(var(--mm) * 5.8); }
.tp h3 { margin: 0 0 var(--mm) 0; color: #f6ce67; font-size: calc(var(--mm) * 5.8); line-height: calc(var(--mm) * 7); }
.tp .heading { display: flex; justify-content: space-between; align-items: center; gap: calc(var(--mm) * 2); }
.tp button { border: 1px solid #63889c; border-radius: calc(var(--mm) * 1.5); background: #213749; color: #dfe4ec; padding: var(--mm) calc(var(--mm) * 2.5); min-height: calc(var(--mm) * 12); box-sizing: border-box; }
.tp .row { display: flex; flex-wrap: wrap; justify-content: space-between; gap: var(--mm) calc(var(--mm) * 4); padding: var(--mm) 0; border-bottom: 1px solid #555f68; }
.tp .row span { color: #bbc9db; }
.tp .row b { color: #92e4ca; }
.tp.small .row { display: grid; gap: 0; }
.tp .wear { flex-basis: 100%; }
.tp p { margin: calc(var(--mm) * 2.5) 0; color: #bbc9db; font-size: calc(var(--mm) * 4.2); }
.tp .good { color: #8ff0a4; }
.tp .bad { color: #ffab66; }
.tp.column { display: flex; flex-direction: column; gap: calc(var(--mm) * 1.5); }
";

const LOOK_SHEET: &str = "
.look .tp, .look .tp h3, .look .tp .row span, .look .tp .row b, .look .tp p, .look .tp strong { color: var(--gs-text); }
.look .tp button { background: var(--gs-back); color: var(--gs-text); border: 2px solid var(--gs-text); border-radius: 0; }
.look .tp button.on, .look .tp .line.on { background: var(--gs-text); color: var(--gs-back); }
.look .tp .plot { background: var(--gs-back); }
";

type P<'a> = mdpages::ui::Page<'a, Act<Ask>>;

/// What the pages show.
pub struct Views {
    pub park: Option<Park>,
    pub guide: Option<Guide>,
}
say::fields!(Views { park, guide });

#[derive(Default)]
pub struct Pages {
    views: Option<Views>,
    look: Option<Look>,
    frame: u64,
    /// The park's map stands in place of its figures.
    map: bool,
    /// The letters of the ground hidden on the map.
    hidden: String,
    /// Left edge, top and square's side of the map as drawn last, in screen pixels.
    plot: Cell<[f32; 3]>,
    choice: Choice,
    /// The visitors whose map is shown.
    want: Option<&'static str>,
    topic: Topic,
    next: bool,
    wish: Option<Wish>,
}

impl Pages {
    pub fn new(kept: &Kept) -> Pages {
        Pages { next: kept.is_on(NEXT, false), ..Pages::default() }
    }

    pub fn views(&self) -> Option<&Views> {
        self.views.as_ref()
    }
}

/// The page that stands alone when there is no park yet.
fn empty(p: &mut P, words: &str) {
    p.el("div", &["tp"], |p| p.say("p", &[], words));
}

impl Game for Pages {
    type Ask = Ask;

    const STYLE: Style = Style { sheets: &[SHEET, park::SHEET, choose::SHEET, advice::SHEET], letters: [5.2, 6.4], look: &[LOOK_SHEET] };
    const STRIP: &'static str = "dashboard";

    fn after_frame(&mut self, c: &Console, _kept: &mut Kept) {
        if self.look.is_none() {
            self.look = gamestyle::from_rom(&LOOK, c.rom, FONT_AT, LINE_AT);
        }
        let jumped = c.frame != self.frame + 1;
        self.frame = c.frame;
        if !jumped && c.frame % EVERY != EVERY - 1 {
            return;
        }
        let views = Views { park: read_park(c.ram), guide: read_guide(c.rom, c.ram) };
        self.choice.follow(views.guide.as_ref());
        let wanted = |id| views.guide.as_ref().is_some_and(|g| g.wants.iter().any(|w| w.id == id));
        self.want = self.want.filter(|&id| wanted(id));
        self.views = Some(views);
    }

    fn look(&self) -> Option<&Look> {
        self.look.as_ref()
    }

    fn entries(&self) -> Vec<Entry> {
        [
            ("park", "Park"),
            ("rides", "Rides"),
            ("bank", "Bank"),
            ("choose", "Choose"),
            ("visitors", "Visitors"),
            ("warnings", "Warnings"),
            ("secrets", "Secrets"),
        ]
        .map(|(id, title)| Entry::new(id, title))
        .into()
    }

    /// The answer in the game's talks, the comparison in its buying menus, a ride about to go.
    fn wanted(&self) -> Option<Wanted> {
        let g = self.views.as_ref()?.guide.as_ref()?;
        let page = if g.talk.is_some() {
            "warnings"
        } else if g.menu.is_some() {
            "choose"
        } else if g.rides.iter().any(|r| r.left <= 3 && !r.mending) {
            "warnings"
        } else {
            return None;
        };
        Some(Wanted { page, scene: "" })
    }

    fn page<'a>(&'a self, id: &str, room: Room<'a>, p: &mut P<'a>) {
        let Some(views) = &self.views else { return };
        let (park, guide) = (views.park.as_ref(), views.guide.as_ref());
        match (id, guide) {
            ("choose", Some(g)) => choose::choose(p, g, &self.choice),
            ("choose", None) => empty(p, "Start a park to compare its rides, shops and staff."),
            ("visitors", Some(g)) => advice::visitors(p, self, g, park, room),
            ("visitors", None) => empty(p, "Start a park to see what its visitors want."),
            ("warnings", Some(g)) => advice::warnings_page(p, g),
            ("warnings", None) => empty(p, "Start a park to be warned in time."),
            ("secrets", Some(g)) => advice::secrets(p, g, self.topic, self.next),
            ("secrets", None) => empty(p, "Start a park to see its hidden rules at work."),
            ("dashboard", _) => {
                if let Some(park) = park {
                    park::dashboard(p, park);
                }
            }
            _ => match park {
                Some(park) if id == "rides" => park::rides(p, park, guide),
                Some(park) if id == "bank" => park::bank(p, park),
                Some(park) if self.map => park::map(p, self, park, None, room),
                Some(park) => park::figures(p, park),
                None => empty(p, "Start a park to see its figures."),
            },
        }
    }

    fn ask(&mut self, ask: Ask, kept: &mut Kept) -> Option<&'static str> {
        match ask {
            Ask::Figures => self.map = !self.map,
            Ask::Map => {}
            Ask::Key(id) => match self.hidden.find(id) {
                Some(at) => drop(self.hidden.remove(at)),
                None => self.hidden.push(id),
            },
            Ask::List(list) => (self.choice.list, self.choice.pick) = (list, None),
            Ask::Pick(kind) => self.choice.pick = Some(kind),
            Ask::Want(id) => self.want = Some(id),
            Ask::Back => self.want = None,
            Ask::Topic(topic) => self.topic = topic,
            Ask::Next => {
                self.next = !self.next;
                kept.turn(NEXT, self.next);
            }
        }
        None
    }

    fn tapped(&mut self, ask: Ask, tap: Tap, kept: &mut Kept) -> Option<&'static str> {
        if ask != Ask::Map {
            return self.ask(ask, kept);
        }
        let [left, top, side] = self.plot.get();
        let [x, y] = [(tap.at[0] - left) / side, (tap.at[1] - top) / side].map(|v| v.floor() as i32);
        let can_pan = self.views.as_ref().and_then(|v| v.park.as_ref()).is_some_and(|p| p.can_pan);
        if can_pan && (1..=46).contains(&x) && (1..=43).contains(&y) {
            self.wish = Some(Wish::Map { x, y });
        }
        None
    }

    fn wish(&mut self) -> Option<Wish> {
        self.wish.take()
    }
}
