// SPDX-License-Identifier: GPL-3.0-only
//! BattleTech's second screen: the mission map or the live radar, the mech's status and the mission's objectives.
//!
//! The game's own look is the green capitals of its password page on black. The font lies whole in the ROM; its colours
//! are the palette line the password page loads, which is not there in play, so both are read from the ROM.

mod map;
mod radar;

use crate::panels::{Mech, Missions, Views};
use mdpages::gamestyle::{self, StyleFacts};
use mdpages::map::MapView;
use mdpages::signs::tick_in;
use mdpages::ui::{when, Gesture, Land, Look};
use mdpages::{Act, Console, Entry, Game, Kept, Room, Style};
use std::cell::Cell;
use std::sync::Arc;

const FONT_AT: usize = 0xbe460;
const LINE_AT: usize = 0x49afe;
/// Names in `Kept`.
const LOOK_NAME: &str = "map-look";
const WHOLE: &str = "radarFull";
/// Frames between two looks at the memory.
const EVERY: u64 = 4;

/// Code c is the ASCII character $20 + c, from a space at tile $7A0; '@' and the two arrows at the end are no letters.
const LOOK: StyleFacts = StyleFacts {
    text: 8,
    back: 1,
    shadows: &[0],
    // The game draws no boxes: nine tiles with nothing in them.
    frame: Some([0x100, 0x101, 0x102, 0x103, 0x104, 0x105, 0x106, 0x107, 0x108]),
    frame_line: Some(3),
    accents: &[("white", 3, 3)],
    capitals: true,
    accept: |look| look.back == [0, 0, 0, 255] && mdpages::ui::contrast(look.text, look.back) >= 4.5,
    ..StyleFacts::new(0x7a0, 0x3d, |code| (1..=0x3d).contains(&code).then(|| char::from(0x20 + code as u8)).filter(|&c| c != '@'))
};

const SHEET: &str = "
.bt { display: flex; flex-direction: column; align-items: center; gap: calc(var(--mm) * 1); width: 100%; height: 100%; color: #dfe4ec; }
.bt .head { display: flex; flex-direction: row; align-items: center; gap: calc(var(--mm) * 1.5); width: 100%; height: calc(var(--mm) * 12); flex: none; }
.bt .count { flex: 1; min-width: 0; }
.bt button { flex: none; min-width: calc(var(--mm) * 12); height: calc(var(--mm) * 12); box-sizing: border-box; border: 2px solid #333a4a; border-radius: calc(var(--mm) * 1.5); background: #1b202b; color: #dfe4ec; font-size: calc(var(--mm) * 4); padding: 0 calc(var(--mm) * 1.8); white-space: nowrap; }
.bt .plan { flex: 1; min-height: 0; width: 100%; }
.bt .note { font-size: calc(var(--mm) * 4); line-height: calc(var(--mm) * 5); color: #9aa3b5; }
.bt .legend { flex: none; width: 100%; text-align: center; }
.bt-text { display: flex; flex-direction: column; width: 100%; height: 100%; overflow: auto; color: #dfe4ec; font-size: calc(var(--mm) * 4.4); line-height: calc(var(--mm) * 5.6); }
.bt-text .title { font-weight: 650; }
.bt-text .rows { display: grid; grid-template-columns: 1fr auto 1fr auto; align-items: baseline; column-gap: calc(var(--mm) * 2.5); }
.bt-text .rows span { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.bt-text .rows b { font-weight: 650; color: #c5cad6; text-align: right; }
.bt-text .rows .second { margin-right: calc(var(--mm) * 2); }
.bt-text .rows .warn { color: #ffcc4d; }
.bt-text .rows .bad { color: #ff6b5e; }
.bt-text .goal { display: grid; grid-template-columns: calc(var(--mm) * 5) 1fr auto; column-gap: calc(var(--mm) * 1.5); }
.bt-text .mark { align-self: center; width: calc(var(--mm) * 4); height: calc(var(--mm) * 4); }
.bt-text .done { color: #7f8899; }
.bt-text .now { color: #ffffff; font-weight: 650; }
.bt-text .goal b { font-weight: 650; }
";

const LOOK_SHEET: &str = "
.look .bt, .look .bt-text { color: var(--gs-text); line-height: 1.35; }
.look .bt-text { font-size: calc(var(--mm) * 5.2); }
.look .bt .count, .look .bt .legend { color: var(--gs-text); font-size: calc(var(--mm) * 4); }
.look .bt button { background: var(--gs-back); color: var(--gs-text); border: 2px solid var(--gs-text); border-radius: 0; font-size: calc(var(--mm) * 5.2); }
.look .bt-text .title { color: var(--gs-white); font-size: calc(var(--mm) * 6.4); }
.look .bt-text .rows b { color: var(--gs-text); font-size: calc(var(--mm) * 6.4); }
.look .bt-text .rows .warn { color: #ffcc4d; }
.look .bt-text .rows .bad { color: #ff6b5e; }
.look .bt-text .done { color: var(--gs-text); opacity: 0.8; }
.look .bt-text .now { color: var(--gs-white); }
";

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Ask {
    /// The mission map or the live radar.
    Look,
    Key,
    Map,
}

type P<'a> = mdpages::ui::Page<'a, Act<Ask>>;

pub struct Pages {
    views: Option<Views>,
    look: Option<Look>,
    looked: bool,
    frame: u64,
    /// The mission map's picture and the whole-map radar's, with the squares they were made of.
    lands: Option<(String, Arc<Land>, Arc<Land>)>,
    map: MapView,
    radar: bool,
    whole: bool,
    key: bool,
    /// The turning radar is what was laid out last.
    turning: Cell<bool>,
}

impl Pages {
    /// `ratio` is that of the screen.
    pub fn new(kept: &Kept, ratio: f32) -> Pages {
        Pages {
            views: None,
            look: None,
            looked: false,
            frame: 0,
            lands: None,
            map: MapView::new(ratio),
            radar: kept.get(LOOK_NAME) == Some("radar"),
            whole: kept.is_on(WHOLE, false),
            key: false,
            turning: Cell::new(false),
        }
    }

    pub fn views(&self) -> Option<&Views> {
        self.views.as_ref()
    }
}

impl Game for Pages {
    type Ask = Ask;

    const STYLE: Style = Style { sheets: &[SHEET], letters: [5.2, 6.4], look: &[LOOK_SHEET] };

    fn after_frame(&mut self, c: &Console, kept: &mut Kept) {
        self.whole = kept.is_on(WHOLE, false);
        if !self.looked {
            self.looked = true;
            self.look = gamestyle::from_rom(&LOOK, c.rom, FONT_AT, LINE_AT);
        }
        let jumped = c.frame != self.frame + 1;
        self.frame = c.frame;
        if !jumped && c.frame % EVERY != EVERY - 1 {
            return;
        }
        let views = Views::read(c.ram);
        let squares = &views.map.squares;
        if views.map.on && self.lands.as_ref().is_none_or(|l| &l.0 != squares) {
            self.lands = map::land(&views.map).zip(radar::land(&views.map)).map(|(a, b)| (squares.clone(), Arc::new(a), Arc::new(b)));
        }
        self.views = Some(views);
    }

    fn look(&self) -> Option<&Look> {
        self.look.as_ref()
    }

    fn entries(&self) -> Vec<Entry> {
        let planet = self.views.as_ref().filter(|v| v.mech.on).map(|v| v.mech.planet.to_string());
        vec![Entry::new("map", "Map").label(planet), Entry::new("mech", "Mech"), Entry::new("missions", "Missions")]
    }

    fn page<'a>(&'a self, id: &str, room: Room<'a>, p: &mut P<'a>) {
        self.turning.set(false);
        let Some(views) = &self.views else { return };
        match id {
            "mech" => mech(p, &views.mech),
            "missions" => missions(p, &views.missions),
            _ => self.map_page(p, views, room),
        }
    }

    fn ask(&mut self, ask: Ask, kept: &mut Kept) -> Option<&'static str> {
        match ask {
            Ask::Look => {
                self.radar = !self.radar;
                kept.set(LOOK_NAME, if self.radar { "radar" } else { "map" });
            }
            Ask::Key => self.key = !self.key,
            Ask::Map => {}
        }
        None
    }

    fn moved(&mut self, _ask: Ask, gesture: Gesture, now: f64) {
        self.map.moved(gesture, now);
    }

    fn moving(&self, now: f64) -> bool {
        self.turning.get() || self.map.moving(now)
    }
}

impl Pages {
    fn map_page<'a>(&'a self, p: &mut P<'a>, views: &'a Views, room: Room<'a>) {
        let v = &views.map;
        let ready = v.on && self.lands.is_some();
        p.el("div", &["bt"], |p| {
            p.el("div", &["head"], |p| {
                let count = match (ready, self.radar) {
                    (false, _) => "No mission: the map shows while the mech is on one.".to_string(),
                    (true, false) => map::count(v),
                    (true, true) if self.whole => radar::whole_count(v),
                    (true, true) => radar::count(v),
                };
                p.say("div", &["note", "count"], &count);
                if ready {
                    p.button(&[], Act::Do(Ask::Key), |p| p.text("Key"));
                }
                p.button(&[], Act::Do(Ask::Look), |p| p.text(if self.radar { "Radar" } else { "Mission" }));
            });
            let Some((_, mission, green)) = self.lands.as_ref().filter(|_| v.on) else { return };
            if self.radar && !self.whole {
                self.turning.set(true);
                let now = room.now;
                p.drawing(&["plan"], move |pen| radar::turning(pen, v, radar::sweep_at(now), room.ratio));
            } else {
                let whole = self.radar;
                p.grip(&["plan"], Act::Do(Ask::Map), move |pen| {
                    let (key, land) = if whole { ("radar", green) } else { ("mission", mission) };
                    let shown = mdpages::map::Map {
                        follow: mdpages::map::Follow::Never,
                        ..mdpages::map::Map::new(key, land, None, mdpages::map::Open::Fit)
                    };
                    self.map.draw(pen, room.now, &shown, |pen, at| {
                        if whole {
                            radar::marks(pen, at, v, room.ratio);
                        } else {
                            map::marks(pen, at, v, 1.5 * room.unit * room.ratio);
                        }
                    });
                });
            }
            if self.key {
                p.say("div", &["note", "legend"], if self.radar { radar::LEGEND } else { map::LEGEND });
            }
        });
    }
}

/// The title of the mech's and the missions' pages.
fn title(mission: i32, planet: &str) -> String {
    format!("Mission {mission}: {planet}")
}

/// How a share that is bad when high looks.
fn level(percent: i32) -> &'static str {
    match percent {
        75.. => "bad",
        50.. => "warn",
        _ => "",
    }
}

fn mech<'a>(p: &mut P<'a>, v: &Mech) {
    p.el("div", &["bt-text"], |p| {
        if !v.on {
            return p.say("div", &["title"], "No mission: the mech shows while one is played.");
        }
        p.say("div", &["title"], &title(v.mission, v.planet));
        let mut rows = vec![
            ("Damage".to_string(), format!("{}%", v.damage), level(v.damage)),
            ("Heat".to_string(), format!("{}%", v.heat), level(v.heat)),
        ];
        rows.extend(v.weapons.iter().map(|w| {
            let lost = w.name == "Lost";
            let rounds = if lost { "-".to_string() } else { w.rounds.to_string() };
            (format!("{} {}", w.button, w.name), rounds, if lost { "bad" } else { "" })
        }));
        rows.push(("Lives".to_string(), v.lives.to_string(), if v.lives <= 1 { "warn" } else { "" }));
        for (label, value) in [("Enemy mechs", v.mechs), ("Other enemies", v.enemies), ("Buildings", v.buildings)] {
            rows.push((label.to_string(), value.to_string(), ""));
        }
        let ratio = if v.hit_ratio < 0 { "-".to_string() } else { format!("{}%", v.hit_ratio) };
        rows.push(("Hit ratio".to_string(), ratio, ""));
        p.el("div", &["rows"], |p| {
            for (i, (label, value, level)) in rows.iter().enumerate() {
                p.say("span", &[level], label);
                p.say("b", &[level, when(i % 2 == 0, "second")], value);
            }
        });
    });
}

fn missions<'a>(p: &mut P<'a>, v: &Missions) {
    p.el("div", &["bt-text"], |p| {
        if !v.on {
            return p.say("div", &["title"], "No mission: the objectives show while one is played.");
        }
        p.say("div", &["title"], &title(v.mission, v.planet));
        for o in &v.objectives {
            let class = match (o.done, o.now) {
                (true, _) => "done",
                (_, true) => "now",
                _ => "",
            };
            p.el("div", &["goal", class], |p| {
                match class {
                    "done" => p.ornament(&["mark"], tick_in),
                    "now" => p.ornament(&["mark"], |pen| {
                        let (w, h) = (pen.width, pen.height);
                        pen.polygon(&[[0.0, 0.0], [w, h / 2.0], [0.0, h]], pen.colour);
                    }),
                    _ => p.say("span", &[class], "·"),
                }
                p.say("span", &[class], o.text);
                p.say("b", &[class], o.count.as_deref().unwrap_or(""));
            });
        }
    });
}
