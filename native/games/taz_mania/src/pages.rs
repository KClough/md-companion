// SPDX-License-Identifier: GPL-3.0-only
//! The second screen: Taz's figures, and a map of the land the console has shown round him.

use crate::status::{Reader, Status, MOST_HEALTH};
use crate::trail::{HEIGHT, WIDTH};
use mdpages::gamestyle::{StyleFacts, StyleWatch};
use mdpages::map::UNSEEN;
use mdpages::ui::{contrast, when, Colour, Look, Own, Page, Pen};
use mdpages::{Act, Console, Entry, Game, Kept, Room, Style};
use shared::watched::Watched;
use widescreen::Machine;

const STYLE: &str = "
.taz { display: flex; flex-direction: column; gap: .55em; overflow: auto; height: 100%; color: #ffecc4; font-size: calc(var(--mm) * 5); line-height: 1.3; }
.taz strong { color: #ffbf5c; font-size: 1.25em; font-weight: bold; }
.taz b { font-weight: bold; }
.taz .line { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: .25em; }
.taz .track { background: #433135; height: calc(var(--mm) * 2); flex: none; }
.taz .track .full { height: 100%; background: #f6aa43; }
.taz .track.low .full { background: #ff7765; }
.taz-map { height: 100%; }
";

/// The game draws no boxes round its words.
const LOOK: &str = "
.themed .pp-nav .pp-name, .themed .pp-nav .pp-chev, .themed .pp-list button, .themed .pp-list button.on { font-size: var(--gs-body); border: 2px solid var(--gs-grey); frame: none; }
.look .taz { color: var(--gs-text); line-height: 1.35; }
.look .taz strong { font-size: var(--gs-head); color: var(--gs-orange); }
.look .taz .line span { color: var(--gs-tan); }
.look .taz .line b { font-size: var(--gs-large); }
.look .taz .track { background: var(--gs-grey); }
.look .taz .track .full { background: var(--gs-orange); }
.look .taz .track.low .full { background: #ff7765; }
";

/// The capitals of the title's menu, which stay in video memory: tile $760 + c is the character c. Two signs are solid shapes.
const FACTS: StyleFacts = StyleFacts {
    text: 12,
    back: 15,
    // Their grey right edge.
    shadows: &[13, 0],
    // No window: nine spaces.
    frame: Some([0x780; 9]),
    frame_line: Some(1),
    // Taz's fur, and that edge.
    accents: &[("orange", 1, 2), ("tan", 1, 1), ("grey", 1, 13)],
    still_lines: &[1],
    accept: |look| look.back[..3] == [0; 3] && contrast(look.text, look.back) >= 15.0,
    ..StyleFacts::new(0x760, b'Z' as usize, |code| Some(code as u8 as char).filter(|&c| c > ' ' && c != '&' && c != '@'))
};

/// Empty, partly filled and full cells.
const LAND: [Colour; 3] = [[0x2c, 0x3c, 0x4b, 255], [0x8d, 0x83, 0x78, 255], [0xf6, 0xc8, 0x86, 255]];
const VIEW: Colour = [0x6e, 0xff, 0xe0, 255];

type P<'a> = Page<'a, Act<()>>;

pub struct Pages {
    pub watched: Watched<Reader>,
    look: StyleWatch,
}

impl Default for Pages {
    fn default() -> Self {
        Pages { watched: Watched::new(Reader::default()), look: StyleWatch::default() }
    }
}

fn status_page(p: &mut P, status: Option<&Status>) {
    p.el("div", &["taz"], |p| {
        let Some(s) = status else { return p.text("Start a level to see this.") };
        let line = |p: &mut P, label: &str, value: &str| {
            p.el("div", &["line"], |p| {
                p.say("span", &[], label);
                p.say("b", &[], value);
            });
        };
        let bar = |p: &mut P, percent: f32, low: bool| {
            p.el("div", &["track", when(low, "low")], |p| p.sized("div", &["full"], Own::percent(percent), |_| {}));
        };
        p.say("strong", &[], &format!("Level {}", s.level));
        line(p, "Health", &format!("{} / {MOST_HEALTH}", s.health));
        bar(p, 100.0 * s.health as f32 / MOST_HEALTH as f32, s.health <= 4);
        line(p, "Lives", &s.lives.to_string());
        line(p, "Safety timer", &if s.timer == 0 { "Off".into() } else { s.timer.to_string() });
        line(p, "Camera", &format!("{}%", s.position));
        bar(p, s.position as f32, false);
    });
}

fn map(pen: &mut Pen, terrain: &[u8], ratio: f32) {
    let unit = (pen.width / WIDTH as f32).min(pen.height / HEIGHT as f32).floor().max(1.0);
    let (left, top) = (((pen.width - WIDTH as f32 * unit) / 2.0).floor(), ((pen.height - HEIGHT as f32 * unit) / 2.0).floor());
    pen.fill(left, top, WIDTH as f32 * unit, HEIGHT as f32 * unit, UNSEEN);
    for (y, row) in terrain.chunks(WIDTH as usize).enumerate() {
        let mut x = 0;
        for run in row.chunk_by(|a, b| a == b) {
            if run[0] != 0 {
                pen.fill(left + x as f32 * unit, top + y as f32 * unit, run.len() as f32 * unit, unit, LAND[run[0] as usize - 1]);
            }
            x += run.len();
        }
    }
    // What the console shows: 40 by 28 cells.
    pen.edge(left + 30.0 * unit, top + 14.0 * unit, 40.0 * unit, 28.0 * unit, 2.0 * ratio, VIEW);
}

impl Game for Pages {
    type Ask = ();

    const STYLE: Style = Style { sheets: &[STYLE], letters: [5.2, 6.4], look: &[LOOK] };
    const STRIP: &'static str = "status";

    fn after_frame(&mut self, c: &Console, _kept: &mut Kept) {
        self.look.after_frame(&FACTS, c);
        self.watched.view.trail.after_frame(&Machine { rom: c.rom, ram: c.ram, vdp: c.vdp }, c.frame);
        self.watched.after_frame(c);
    }

    fn look(&self) -> Option<&Look> {
        self.look.look()
    }

    fn entries(&self) -> Vec<Entry> {
        vec![Entry::new("status", "Status"), Entry::new("map", "Map")]
    }

    fn page<'a>(&'a self, id: &str, room: Room<'a>, p: &mut P<'a>) {
        let Some(status) = self.watched.seen() else { return };
        if id != "map" {
            return status_page(p, status.as_ref());
        }
        let Some(terrain) = status.as_ref().and_then(|s| s.terrain.as_ref()) else {
            return p.say("div", &["taz"], "Waiting for terrain");
        };
        p.drawing(&["taz-map"], move |pen| map(pen, terrain, room.ratio));
    }

    fn ask(&mut self, _ask: (), _kept: &mut Kept) -> Option<&'static str> {
        None
    }

    fn set_state(&mut self, _state: &str, _frame: u64) {
        self.watched.view.trail = Default::default();
    }
}
