// SPDX-License-Identifier: GPL-3.0-only
//! The Map page: the map with its marks in the middle, the goal above it, and the party's cards below.

use super::look::{card, page, star, Sight, P};
use crate::pages::read::area::Area;
use crate::pages::read::doors::{map_name, Label};
use crate::pages::read::Scene;
use crate::pages::{Ask, MapStyle};
use mdpages::map::{At, Follow, Map, Open, Point, UNSEEN};
use mdpages::ui::{when, Colour, Pen};
use mdpages::{signs, Act};
use shared::starpages::marks::Marks;

pub const STYLE: &str = "
.p4-map .zone { position: relative; flex: 1; min-height: 0; display: flex; flex-direction: column; }
.p4-map .map { flex: 1; min-height: 0; }
.p4-map .story { flex: 1; display: flex; align-items: center; justify-content: center; }
.p4-map .ps4-head { flex: none; display: flex; align-items: center; gap: var(--u); height: calc(var(--u) * 12); }
.p4-map .ps4-where { flex: 1; min-width: 0; display: flex; gap: 0.3em; line-height: 1.12; }
.p4-map .ps4-where .goal { flex: 1; min-width: 0; overflow: hidden; line-clamp: 2; }
.p4-map .ps4-where .goal.whole { line-clamp: 0; }
.p4-map .ps4-head button, .p4-map .ps4-menu button { min-height: calc(var(--u) * 12); min-width: calc(var(--u) * 12); text-align: center; border: 2px solid #333a4a; border-radius: calc(var(--u) * 1.5); background: #1b202b; color: #dfe4ec; }
.p4-map .ps4-menu { position: absolute; top: calc(var(--u) * 12.5); right: 0; max-width: 100%; box-sizing: border-box; background: #10131a; padding: var(--u); display: flex; flex-direction: column; gap: var(--u); }
.p4-map .ps4-menu button { padding: var(--u) calc(var(--u) * 2); }
.p4-map .ps4-menu .hint { text-align: center; }
.p4-map .note { flex: 1; padding: calc(var(--u) * 2) 0; }
.p4-map.narrow .ps4-head { height: calc(var(--u) * 15); }
.p4-map.narrow .ps4-menu { top: calc(var(--u) * 15.5); }
.p4-map.narrow .party .small .row { flex-direction: column; align-items: stretch; }
.p4-map.narrow .party .small .face { align-self: center; }
.p4-map.narrow .ps4-where .goal { line-clamp: 3; line-height: 1; }
.p4-map .chests { position: absolute; left: calc(var(--u) * 0.6); bottom: calc(var(--u) * 0.6); padding: 0.15em 0.4em; background: rgba(0, 34, 102, 0.88); border: 2px solid var(--grey); }
";

/// Added after the rules of `look::LOOK`.
pub const LOOK: &str = "
.look .p4-map .ps4-head button, .look .p4-map .ps4-menu button { background: var(--gs-back); color: var(--gs-text); border-color: transparent; border-radius: 0; frame: var(--gs-button-fw); }
.look .p4-map .ps4-menu { background: var(--gs-back); }
";

const GOLD: Colour = [0xee, 0xcc, 0x22, 255];
const GREY: Colour = [0xaa, 0xaa, 0xaa, 255];
const UNDER_LABEL: Colour = [0, 34, 102, 224];

/// The colours of the simple map, by the digits of `Area::cells`.
pub const CELLS: [Colour; 6] = [
    UNSEEN,
    [0x3d, 0x5c, 0x45, 255],
    [0x6d, 0x5a, 0x46, 255],
    [0xd9, 0xb4, 0x4a, 255],
    UNSEEN,
    [0x3a, 0x40, 0x52, 255],
];

/// The name of a place with what is known of it.
fn title(area: &Area) -> String {
    if !area.on {
        return "No map yet".into();
    }
    let place = map_name(area.map).map_or_else(|| if area.field { "Open field".into() } else { format!("Map {}", area.map) }, String::from);
    match (area.field, area.places.len()) {
        (false, _) => place,
        (true, 0) => place,
        (true, 1) => format!("{place}, 1 place entered"),
        (true, n) => format!("{place}, {n} places entered"),
    }
}

/// The names of the ways out, each where it covers neither the party nor another; the way to the goal in gold, at the
/// edge with an arrow when it lies outside the picture.
fn labels(pen: &mut Pen, at: &At, all: &[Label], keep: Option<(Point, f32)>) {
    type Box = [f32; 4];
    let size = pen.size;
    let pad = (size * 0.2).round();
    let line = (size / 10.0).round().max(2.0);
    let (width, height) = (pen.width, pen.height);
    let mut drawn: Vec<Box> = keep.iter().map(|([x, y], r)| [x - r, y - r, x + r, y + r]).collect();
    let mut sorted: Vec<&Label> = all.iter().collect();
    sorted.sort_by_key(|l| l.goal != Some(true));
    for l in sorted {
        let goal = l.goal == Some(true);
        let to = at.to([l.x as f32, l.y as f32]);
        let outside = !at.inside(to);
        if outside && !goal {
            continue;
        }
        let star = if goal { (size * 0.9).round() } else { 0.0 };
        let arrow = if outside { size } else { 0.0 };
        let text = pen.width_of(&l.label, size).ceil();
        let between = if text > 0.0 { pad } else { 0.0 };
        let w = text + if goal { star + between } else { 0.0 } + if outside { arrow + pad } else { 0.0 } + pad * 2.0;
        let h = (size * 0.95).round() + pad * 2.0;
        let place = |x: f32, y: f32| -> Box {
            let x = x.min(width - w - line).max(line).round();
            let y = y.min(height - h - line).max(line).round();
            [x, y, x + w, y + h]
        };
        let gap = pad * 2.0;
        let mut places = vec![
            place(to[0] - w / 2.0, to[1] + gap),
            place(to[0] + gap * 2.0, to[1] - h / 2.0),
            place(to[0] - w - gap * 2.0, to[1] - h / 2.0),
            place(to[0] - w / 2.0, to[1] - h - gap * 3.0),
        ];
        if let Some(([x, _], r)) = keep {
            places.push(place(x + r + line, to[1] - h / 2.0));
            places.push(place(x - r - w - line, to[1] - h / 2.0));
        }
        let free = |a: &&Box| !drawn.iter().any(|b| a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1]);
        let Some(&spot) = places.iter().find(free).or(places.first().filter(|_| goal)) else { continue };
        drawn.push(spot);
        let [x0, y0, ..] = spot;
        let middle = y0 + h / 2.0;
        let colour = if goal { GOLD } else { [0xee, 0xee, 0xee, 255] };
        pen.fill(x0, y0, w, h, UNDER_LABEL);
        pen.edge(x0, y0, w, h, line, if goal { GOLD } else { GREY });
        let mut x = x0 + pad;
        if goal {
            signs::star(pen, [x + star / 2.0, middle], star / 2.0, colour);
            x += star + between;
        }
        pen.text(&l.label, x, middle + (size * 0.37).round(), size, colour);
        if outside {
            let from = [x0 + w - pad - arrow / 2.0, middle];
            let (sin, cos) = (to[1] - from[1]).atan2(to[0] - from[0]).sin_cos();
            let point = |ahead: f32, side: f32| [from[0] + (ahead * cos - side * sin) * arrow, from[1] + (ahead * sin + side * cos) * arrow];
            pen.polygon(&[point(0.55, 0.0), point(-0.42, -0.4), point(-0.16, 0.0), point(-0.42, 0.4)], colour);
        }
    }
}

/// The map itself with everything on it. `dot`: how many of the game's pixels one of the land's is.
fn draw(pen: &mut Pen, s: &Sight, map: &Map, dot: f32) {
    let art = &s.views.art;
    let marks = Marks { party: art.party, screen: art.screen, chests: &art.chests, places: &art.places };
    let more = s.views.more.as_ref().filter(|_| dot == 1.0);
    s.pages.view.draw(pen, s.room.now, map, |pen, at| {
        marks.draw(pen, at, &s.room, dot, |pen, party| {
            if let Some(more) = more {
                labels(pen, at, &more.doors, party);
            }
        });
    });
}

fn follow(s: &Sight) -> Follow {
    if s.pages.track { Follow::Walking } else { Follow::Never }
}

/// The map in the middle, or why there is none.
fn middle<'a>(p: &mut P<'a>, s: Sight<'a>) {
    let (views, pages) = (s.views, s.pages);
    let party = views.art.party.map(|at| [at.x as f32, at.y as f32]);
    if pages.style == MapStyle::Simple {
        let Some((key, land)) = &pages.simple else { return };
        let dot = views.area.cell_pixels as f32;
        return p.grip(&["map"], Act::Do(Ask::Map), move |pen| {
            let target = party.map(|at| at.map(|v| v / dot));
            draw(pen, &s, &Map { trim: true, follow: follow(&s), ..Map::new(key, land, target, Open::Fit) }, dot);
        });
    }
    let picture = pages.art.picture().filter(|_| views.area.on && views.art.on);
    let Some(picture) = picture else {
        let words = if !views.area.on {
            ""
        } else if views.loading == Some(true) {
            "Loading"
        } else {
            "No map in this scene"
        };
        return p.press("div", &["note"], Act::Do(Ask::Map), |p| p.text(words));
    };
    p.grip(&["map"], Act::Do(Ask::Map), move |pen| {
        let whole = |long: f32, of: f32| (long / of).floor();
        let least = if pages.help.hidden { whole(pen.width, 320.0).min(whole(pen.height, 224.0)).clamp(1.0, 2.0) } else { 1.0 };
        let unseen = pages.unseen.as_ref().filter(|_| pages.help.hidden).map(|u| &u.1);
        let map = Map::new(&picture.key, &picture.land, party, Open::Sharp(least, 4.0));
        draw(pen, &s, &Map { trim: true, follow: follow(&s), unseen, ..map }, 1.0);
    });
}

fn head(p: &mut P, s: &Sight) {
    let views = s.views;
    p.el("div", &["ps4-head"], |p| {
        p.press("div", &["ps4-where"], Act::Do(Ask::Where), |p| {
            if views.goal.is_some() {
                star(p, &[]);
            }
            let place = title(&views.area);
            p.say("span", &["goal", when(s.pages.whole, "whole")], views.goal.unwrap_or(&place));
        });
        p.button(&["ps4-options"], Act::Do(Ask::Options), |p| p.text("..."));
    });
}

fn menu(p: &mut P, s: &Sight) {
    let pages = s.pages;
    let simple = pages.style == MapStyle::Simple;
    let mut choice = |ask: Ask, words: &str| p.button(&[], Act::Do(ask), |p| p.text(words));
    choice(Ask::Style, if simple { "Map style: Simple" } else { "Map style: Game art" });
    if !simple {
        choice(Ask::Unexplored, if pages.help.hidden { "Unexplored: Hidden" } else { "Unexplored: Shown" });
    }
    choice(Ask::Track, if pages.track { "Track: On" } else { "Track: Off" });
    if simple {
        choice(Ask::Centre, "Centre");
    }
    p.say("span", &["hint"], "Help in Display > Second screen");
}

pub fn map<'a>(p: &mut P<'a>, s: Sight<'a>) {
    let narrow = s.narrow();
    let views = s.views;
    page(p, "p4-map", narrow, |p| {
        // A scene of the story: the player cannot move.
        let story = views.scene == Scene::Other && views.loading.is_none() && !(views.art.on && views.art.party.is_some());
        if story {
            p.el("div", &["story"], |p| p.say("span", &[], "The map returns when you can move."));
        } else {
            p.el("div", &["zone"], |p| {
                head(p, &s);
                middle(p, s);
                let count = views.area.chest_count.filter(|_| views.art.on && s.pages.style == MapStyle::Art);
                if let Some(count) = count {
                    let all = count.opened >= count.total;
                    let words = if all { "All chests open".into() } else { format!("Chests {}/{}", count.opened, count.total) };
                    p.say("span", &["chests"], &words);
                }
                if s.pages.menu {
                    p.el("div", &["ps4-menu"], |p| menu(p, &s));
                }
            });
        }
        let Some(more) = &views.more else { return };
        if more.party.is_empty() || s.room.height <= s.room.unit * if narrow { 110.0 } else { 60.0 } {
            return;
        }
        p.el("div", &["party"], |p| {
            for m in &more.party {
                p.button(&["box", when(m.down, "down")], Act::Do(Ask::Member(m.id)), |p| card(p, &s, m, more.party.len(), None));
            }
        });
    });
}
