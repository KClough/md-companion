// SPDX-License-Identifier: GPL-3.0-only
//! The second screen: Rolo's figures, and the ground round him.

use crate::look;
use crate::status::{Ground, Info, Reader, COLUMNS, ROWS};
use mdpages::ui::{thousands, Look, Page, Pen};
use mdpages::{Act, Console, Entry, Game, Kept, Room, Style};
use shared::watched::Watched;

const STYLE: &str = "
.rolo { display: flex; flex-direction: column; height: 100%; overflow: auto; color: #e9f3df; font-size: calc(var(--mm) * 5); line-height: 1.35; }
.rolo .line { flex: none; display: flex; justify-content: space-between; align-items: center; gap: 1em; padding: .32em 0; border-bottom: 1px solid #385451; }
.rolo b { flex: none; color: #ffdc77; font-weight: bold; }
.rolo .room { flex: 1; min-height: 0; margin: .25em 0; }
.rolo .note { flex: none; color: #b0d8d5; }
";

/// The game draws no boxes round its words.
const LOOK: &str = "
.themed .pp-nav .pp-name, .themed .pp-nav .pp-chev, .themed .pp-list button, .themed .pp-list button.on { font-size: var(--gs-body); border: 2px solid var(--gs-red); frame: none; }
.look .rolo { color: var(--gs-text); }
.look .rolo b { font-size: var(--gs-head); }
.look .rolo .line { border-bottom: 1px solid var(--gs-blue); }
.look .rolo .line b { color: var(--gs-green); font-size: var(--gs-large); }
.look .rolo .note { color: var(--gs-text); }
";

/// A block on the map, in layout units at most.
const BLOCK: f32 = 10.0;

type P<'a> = Page<'a, Act<()>>;

pub struct Pages {
    pub watched: Watched<Reader>,
    look: Option<Look>,
}

fn status_page(p: &mut P, info: Option<&Info>) {
    p.el("div", &["rolo"], |p| {
        let Some(i) = info else { return p.text("Enter a level to see status.") };
        let rows = [
            ("Lives", i.lives as u32),
            ("Friends", i.friends as u32),
            ("Score", i.score),
            ("Next life", i.next),
            ("Points to go", i.remaining),
        ];
        for (label, value) in rows {
            p.el("div", &["line"], |p| {
                p.text(label);
                p.say("b", &[], &thousands(value));
            });
        }
    });
}

fn ground(pen: &mut Pen, map: &Ground, unit: f32) {
    let size = (pen.width / COLUMNS as f32).min(pen.height / ROWS as f32).min(BLOCK * unit).floor().max(1.0);
    let (left, top) = (((pen.width - COLUMNS as f32 * size) / 2.0).floor(), ((pen.height - ROWS as f32 * size) / 2.0).floor());
    let at = |x: i32, y: i32| (left + x as f32 * size, top + y as f32 * size);
    pen.fill(left, top, COLUMNS as f32 * size, ROWS as f32 * size, [0x13, 0x29, 0x32, 255]);
    for (y, row) in (0..).zip(&map.rows) {
        for x in (0..COLUMNS).filter(|x| row >> x & 1 != 0) {
            let (x, y) = at(x, y);
            pen.fill(x, y, size, size, [0x46, 0x79, 0x64, 255]);
            pen.fill(x, y, size, (size / 6.0).ceil(), [0x9e, 0xd5, 0x9a, 255]);
        }
    }
    let (x, y) = at(map.x, map.y);
    pen.fill(x, y, size, size, [0xff, 0xcf, 0x59, 255]);
}

impl Pages {
    pub fn new(rom: &[u8]) -> Pages {
        Pages { watched: Watched::new(Reader), look: look::read(rom) }
    }
}

impl Game for Pages {
    type Ask = ();

    const STYLE: Style = Style { sheets: &[STYLE], letters: [5.2, 6.4], look: &[LOOK] };

    fn after_frame(&mut self, c: &Console, _kept: &mut Kept) {
        self.watched.after_frame(c);
    }

    fn look(&self) -> Option<&Look> {
        self.look.as_ref()
    }

    fn entries(&self) -> Vec<Entry> {
        vec![Entry::new("status", "Status"), Entry::new("map", "Map")]
    }

    fn page<'a>(&'a self, id: &str, room: Room<'a>, p: &mut P<'a>) {
        let Some(v) = self.watched.seen() else { return };
        if id != "map" {
            return status_page(p, v.info.as_ref());
        }
        p.el("div", &["rolo"], |p| {
            let Some(map) = &v.map else { return p.text("No terrain in this scene.") };
            p.say("b", &[], "Nearby platforms");
            p.drawing(&["room"], move |pen| ground(pen, map, room.unit));
            p.say("div", &["note"], "Gold marks the player. Green shows terrain blocks, including slopes and branches.");
        });
    }

    fn ask(&mut self, _ask: (), _kept: &mut Kept) -> Option<&'static str> {
        None
    }
}
