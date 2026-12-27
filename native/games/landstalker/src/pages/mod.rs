// SPDX-License-Identifier: GPL-3.0-only
//! Landstalker's second screen: Nigel and the foes around him, the room's plan, the place with its rooms joined, the next
//! goal and the way there, gear, Life Stocks, and what a shop has. What helps too much waits for a tap.

mod map;
mod write;

use crate::look::Watch;
use crate::view::{Guide, LandViews, Reader};
use map::{Lie, Look as MapLook};
use mdpages::ui::{Gesture, Look, Page};
use mdpages::{Act, Console, Entry, Game, Kept, Room, Style, Wanted};
use shared::opened::Opened;
use shared::watched::Watched;
use shared::writer::{Letters, Writer};
use shared::zoom::{self, Zoom};
use std::cell::Cell;

/// What can be pressed.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Ask {
    /// The maps tilted, or from above.
    Look,
    /// The area's map itself.
    Area,
    /// All of the place, or the rooms round Nigel.
    Whole,
    How,
    Answer,
    Marks,
    Gear,
    Life,
}

/// The pages that are always there.
const ALL: [(&str, &str); 6] = [("status", "Status"), ("map", "Map"), ("area", "Area"), ("goals", "Goals"), ("gear", "Gear"), ("life", "Life")];

/// Names in `Kept`: the choice "Map heights", and the maps' look.
pub const HEIGHTS: &str = "heights";
const MAP_VIEW: &str = "mapView";

impl Opened for Guide {
    fn all(&mut self) -> Vec<(&'static str, &mut bool)> {
        vec![("how", &mut self.how), ("answer", &mut self.answer), ("marks", &mut self.marks), ("gear", &mut self.gear), ("life", &mut self.life)]
    }
}

pub struct Pages {
    pub watched: Watched<Reader>,
    style: Watch,
    look: MapLook,
    /// The floors' colours on the room's plan tell their height for Nigel.
    from_nigel: bool,
    /// The area's map: None until the player has chosen, which shows the rooms round Nigel. Inside, None for all of it.
    zoom: Option<Option<Zoom>>,
    /// How the area's map lay when it was drawn last, and whether it was larger than all of the place would be.
    lie: Cell<Option<Lie>>,
    is_near: Cell<bool>,
    /// The page shown last that is not the shop.
    before: Cell<&'static str>,
    differs: Cell<bool>,
}

type P<'a> = Page<'a, Act<Ask>>;

/// What a page is written from.
#[derive(Clone, Copy)]
struct Sight<'a> {
    pages: &'a Pages,
    views: &'a LandViews,
    room: Room<'a>,
}

impl Sight<'_> {
    fn letters(&self) -> Letters {
        // Two tiles tall, eight rows above the line and three below: the lines stand further apart than usual.
        Letters { line: 1.28, base: 0.8, ..Letters::of(&self.room, LETTERS) }
    }
}

impl Pages {
    pub fn new(kept: &Kept) -> Pages {
        Pages {
            watched: Watched::new(Reader::new(Guide::from_kept(kept))),
            style: Watch::default(),
            look: MapLook::read(kept.get(MAP_VIEW)),
            from_nigel: false,
            zoom: None,
            lie: Cell::new(None),
            is_near: Cell::new(true),
            before: Cell::new(""),
            differs: Cell::new(true),
        }
    }

    /// Called as the area's map is drawn. The words of a button on the page follow from it, so the page is written again.
    fn show_lie(&self, lie: Lie, near: bool) {
        self.lie.set(Some(lie));
        if self.is_near.replace(near) != near {
            self.differs.set(true);
        }
    }

    fn change(&mut self, kept: &mut Kept, one: impl FnOnce(&mut Guide)) {
        let guide = &mut self.watched.view.guide;
        one(guide);
        guide.keep(kept);
        let guide = *guide;
        // The buttons answer at once, and the rest comes with the next look at the game.
        if let Some(views) = self.watched.seen_mut() {
            std::rc::Rc::make_mut(views).guide = Some(guide);
        }
    }
}

/// The sizes of letters and headings in the game's look, in layout units.
const LETTERS: [f32; 2] = [5.0, 6.2];

const STYLE: &str = "
.land { width: 100%; height: 100%; display: flex; flex-direction: column; gap: calc(var(--mm) * 1.1); overflow: hidden; font-size: calc(var(--mm) * 5.2); line-height: 1.25; }
.land .sheet, .land .plan { flex: 1; min-height: 0; width: 100%; }
.land button { min-height: calc(var(--mm) * 12); padding: 0 calc(var(--mm) * 2); color: #ffe5a1; background: #2b2140; border: 2px solid #6a5a8c; border-radius: calc(var(--mm) * 1.5); white-space: nowrap; align-items: center; justify-content: center; }
.land .bar { flex: none; display: flex; gap: calc(var(--mm) * 1.5); }
.land .land-head { flex: none; display: flex; align-items: center; gap: calc(var(--mm) * 2); }
.land .title { flex: 1; min-width: 0; text-align: center; color: #ffe5a1; font-size: calc(var(--mm) * 6.4); font-weight: bold; }
.land .compass { flex: none; width: calc(var(--mm) * 12); height: calc(var(--mm) * 12); color: #ffe5a1; }
.land .notes { flex: none; display: flex; flex-direction: column; align-items: center; gap: calc(var(--mm) * 1); text-align: center; }
";

/// The bevel's grey is under the heading, as the box's frame uses it. The letters are 15 rows high with the tail of a
/// \"g\": the low buttons of the row at the bottom take them a size smaller, or the frame has no room round them.
const LOOK: &str = "
.look .land { color: var(--gs-text); line-height: 1.25; }
.look .land .title { color: var(--gs-text); font-size: var(--gs-head); border-bottom: 2px solid var(--gs-grey); }
.look .land button { padding: 0 calc(var(--mm) * 5); background: var(--gs-back); color: var(--gs-text); border-color: transparent; border-radius: 0; frame: var(--gs-button-fw); }
.look .land .compass { color: var(--gs-text); }
.themed .pp-nav .pp-name, .themed .pp-nav .pp-title { font-size: var(--gs-small); }
";

/// What will stand on a page, while there is no room yet: at the title and in the menu before a game.
const WAITING_MAP: &str = "The plan of the room Nigel is in comes here once your game begins.";

fn waiting(id: &str) -> &'static str {
    match id {
        "area" => "The map of the place Nigel is in comes here once your game begins.",
        "goals" => "What to do next comes here once your game begins.",
        "gear" => "Swords, armour, boots and rings with their figures come here once your game begins.",
        "life" => "The count of your Life Stocks comes here once your game begins.",
        "shop" => "",
        _ => "Nigel's hearts, gold and gear, and the foes around him, come here once your game begins.",
    }
}

/// A button for something that a tap opens or puts away.
fn guide_button(p: &mut P, ask: Ask, on: bool, show: &str, hide: &str) {
    p.button(&[], Act::Do(ask), |p| p.text(if on { hide } else { show }));
}

/// A page of writing over its row of buttons: for each what it asks for, whether it is open, and its two names.
fn written<'a>(p: &mut P<'a>, s: Sight<'a>, buttons: &[(Ask, bool, &str, &str)], write: impl Fn(&mut Writer, i32) -> bool + 'a) {
    let letters = s.letters();
    p.el("div", &["land"], |p| {
        p.drawing(&["sheet"], move |pen| Writer::fit(pen, letters, &write));
        if !buttons.is_empty() {
            p.el("div", &["bar"], |p| buttons.iter().for_each(|&(ask, on, show, hide)| guide_button(p, ask, on, show, hide)));
        }
    });
}

impl Game for Pages {
    type Ask = Ask;

    const STYLE: Style = Style { sheets: &[STYLE], letters: LETTERS, look: &[LOOK] };
    const FIRST: &'static str = "map";

    fn after_frame(&mut self, c: &Console, kept: &mut Kept) {
        self.style.after_frame(c);
        let from_nigel = kept.get(HEIGHTS) == Some("nigel");
        if self.watched.after_frame(c) || self.from_nigel != from_nigel {
            self.differs.set(true);
        }
        self.from_nigel = from_nigel;
    }

    fn look(&self) -> Option<&Look> {
        self.style.look()
    }

    fn entries(&self) -> Vec<Entry> {
        let shop = self.watched.seen().is_some_and(|v| v.shop.is_some()).then_some(("shop", "Shop"));
        ALL.into_iter().chain(shop).map(|(id, title)| Entry::new(id, title)).collect()
    }

    /// Where things are for sale their prices and effects come forward, and afterwards the page before.
    fn wanted(&self) -> Option<Wanted> {
        let page = if self.watched.seen()?.shop.is_some() { "shop" } else { self.before.get() };
        (!page.is_empty()).then_some(Wanted { page, scene: "" })
    }

    fn page<'a>(&'a self, id: &str, room: Room<'a>, p: &mut P<'a>) {
        let Some(views) = self.watched.seen() else { return };
        if let Some((id, _)) = ALL.iter().find(|page| page.0 == id) {
            self.before.set(id);
        }
        let s = Sight { pages: self, views, room };
        let guide = views.guide.unwrap_or_default();
        match (id, &views.room) {
            ("map", _) => return map::room(p, s),
            ("status", Some(here)) => return written(p, s, &[], move |w, _| write::status(w, views, here)),
            _ => {}
        }
        match id {
            "area" if views.area.is_some() => {
                if let Some(area) = views.area.as_deref() {
                    map::area(p, s, area);
                }
            }
            "goals" if views.story.is_some() => {
                let buttons = [(Ask::How, guide.how, "Show how", "Hide how"), (Ask::Answer, guide.answer, "Show answer", "Hide answer")];
                written(p, s, &buttons, move |w, less| views.story.as_ref().is_none_or(|v| write::goals(w, v, views.room.as_ref(), guide, less)));
            }
            "gear" if views.gear.is_some() => {
                let buttons = [(Ask::Gear, guide.gear, "Show where", "Hide where")];
                written(p, s, &buttons, move |w, _| views.gear.as_ref().is_none_or(|v| write::gear(w, v, guide)));
            }
            "life" if views.life.is_some() => {
                let buttons = [(Ask::Life, guide.life, "Show where", "Hide where")];
                let way = views.life_way.as_ref();
                written(p, s, &buttons, move |w, _| views.life.as_ref().is_none_or(|v| write::life(w, v, views.place, way, guide)));
            }
            "shop" if views.shop.is_some() => written(p, s, &[], move |w, _| views.shop.as_ref().is_none_or(|v| write::shop(w, v))),
            // In play with a cartridge whose tables are at no known place it stays empty.
            _ if views.room.is_some() && views.guide.is_none() => {
                written(p, s, &[], |w, _| w.say("This page needs the US or the French cartridge."));
            }
            _ => {
                let words = waiting(id);
                written(p, s, &[], move |w, _| w.say(words));
            }
        }
    }

    fn ask(&mut self, ask: Ask, kept: &mut Kept) -> Option<&'static str> {
        self.differs.set(true);
        match ask {
            Ask::Area => {}
            Ask::Look => {
                self.look = if self.look == MapLook::Top { MapLook::Tilted } else { MapLook::Top };
                kept.set(MAP_VIEW, self.look.name());
            }
            Ask::Whole => {
                let lie = self.lie.get()?;
                // Near again even where the whole place shows almost as large.
                let near = lie.near().unwrap_or(Zoom { cell: (lie.land.plan(None).cell * 1.5).ceil(), centre: None });
                self.zoom = Some((!self.is_near.get()).then_some(near));
            }
            Ask::How => self.change(kept, |g| g.how = !g.how),
            Ask::Answer => self.change(kept, |g| g.answer = !g.answer),
            Ask::Marks => self.change(kept, |g| g.marks = !g.marks),
            Ask::Gear => self.change(kept, |g| g.gear = !g.gear),
            Ask::Life => self.change(kept, |g| g.life = !g.life),
        }
        None
    }

    fn moved(&mut self, _ask: Ask, gesture: Gesture, _now: f64) {
        let Some(lie) = self.lie.get() else { return };
        let zoom = self.zoom.unwrap_or_else(|| lie.near());
        let at = [gesture.at[0] - lie.at[0], gesture.at[1] - lie.at[1]];
        self.zoom = Some(zoom::moved(|zoom| lie.land.plan(zoom), zoom, lie.land.room, Gesture { at, ..gesture }));
        self.differs.set(true);
    }

    fn changed(&mut self) -> bool {
        self.differs.take()
    }
}
