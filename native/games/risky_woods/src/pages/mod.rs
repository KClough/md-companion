// SPDX-License-Identifier: GPL-3.0-only
//! The second screen: the ground of the whole stage in the game's own tiles, and the player's place on it. The other things
//! of the stage are not shown.

use crate::level::{playing, Stage, FIELD};
use crate::view::{Place, Reader};
use mdpages::artmap::{Builder, Facts, Pace};
use mdpages::map::{At, Folding, Follow, Map, MapView, Open};
use mdpages::ui::{Gesture, Page, Pen};
use mdpages::{Act, Console, Entry, Game, Kept, Room, Style, Wanted};
use shared::watched::Watched;
use shared::Bytes;

const STYLE: &str = "
.rw { display: flex; flex-direction: column; height: 100%; font-size: calc(var(--mm) * 5.4); line-height: 1.15; color: #fff; }
.rw-map { width: 100%; height: 100%; }
.rw-wait { padding: 1em; }
";
/// Pixels of the stage across the page when it is not shown in rows.
const ACROSS: f32 = 1024.0;
/// The dot of the player, in layout units.
const DOT: f32 = 2.1;

fn key(stage: i32) -> String {
    format!("stage {stage}")
}

pub struct Art;

impl Facts for Art {
    fn key(&mut self, c: &Console) -> String {
        key(c.ram.u16(0x14c4) as i32)
    }

    /// The part above the status bar: the rows below it are never shown.
    fn size(&mut self, c: &Console) -> Option<[usize; 2]> {
        Stage::read(c.ram).map(|stage| [stage.end() as usize * 8, FIELD as usize])
    }

    fn in_play(&mut self, c: &Console) -> bool {
        playing(c.ram).is_some()
    }

    /// The ground alone: the background moves at speeds of its own.
    fn cell(&self, c: &Console, _layer: usize, x: i32, y: i32) -> u16 {
        Stage::read(c.ram).map_or(0, |stage| stage.foreground(c.ram, x, y) as u16)
    }
}

/// The part the console shows as a white frame, and the player as a dot.
fn marks(pen: &mut Pen, on: &At, room: Room, at: &Place) {
    let ratio = room.ratio;
    for [x, y, w, h] in on.parts([at.screen_x, 0, 320, FIELD].map(|v| v as f32)) {
        pen.edge(x, y, w, h, 1.5 * ratio, [0xff, 0xff, 0xff, 0xff]);
    }
    let r = DOT * room.unit;
    let [x, y] = on.mark([at.x as f32, at.y as f32], r);
    pen.circle(x, y, r + 0.5 * ratio, 0.0, [0, 0, 0, 0xff]);
    pen.circle(x, y, r - 0.5 * ratio, 0.0, [0xff, 0x4a, 0x3d, 0xff]);
}

pub struct Pages {
    pub watched: Watched<Reader>,
    art: Builder<Art>,
    view: MapView,
}

impl Pages {
    pub fn new(ratio: f32, run: u32) -> Pages {
        Pages { watched: Watched::new(Reader), art: Builder::new(Art, Pace::default(), run), view: MapView::new(ratio) }
    }
}

/// The map is only dragged and pinched: nothing is pressed.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Ask;

impl Game for Pages {
    type Ask = Ask;

    const STYLE: Style = Style { sheets: &[STYLE], letters: [5.4, 6.0], look: &[] };

    fn after_frame(&mut self, c: &Console, _kept: &mut Kept) {
        self.art.after_frame(c);
        self.watched.after_frame(c);
    }

    fn entries(&self) -> Vec<Entry> {
        vec![Entry::new("map", "Map")]
    }

    fn wanted(&self) -> Option<Wanted> {
        self.watched.seen()?.at.as_ref()?;
        Some(Wanted { page: "map", scene: "" })
    }

    fn page<'a>(&'a self, _id: &str, room: Room<'a>, p: &mut Page<'a, Act<Ask>>) {
        let wait = |p: &mut Page<'a, Act<Ask>>, words| p.el("div", &["rw"], |p| p.say("div", &["rw-wait"], words));
        let Some(at) = self.watched.seen().and_then(|v| v.at.as_ref()) else {
            return wait(p, "Start a game to see the map of the stage.");
        };
        let stage = format!("{}#", key(at.stage));
        let Some(made) = self.art.picture().filter(|made| made.key.starts_with(&stage)) else {
            return wait(p, "Drawing the stage…");
        };
        p.el("div", &["rw"], |p| {
            p.grip(&["rw-map"], Act::Do(Ask), move |pen| {
                // A long stage shows whole in rows; a guardian's short one opens round the player.
                let map = Map {
                    follow: Follow::After(4.0),
                    fold: Folding::Far,
                    ..Map::new(&made.key, &made.land, Some([at.x as f32, at.y as f32]), Open::At(pen.width / ACROSS))
                };
                self.view.draw(pen, room.now, &map, |pen, on| marks(pen, on, room, at));
            });
        });
    }

    fn ask(&mut self, _ask: Ask, _kept: &mut Kept) -> Option<&'static str> {
        None
    }

    fn moved(&mut self, _ask: Ask, gesture: Gesture, now: f64) {
        self.view.moved(gesture, now);
    }

    fn set_state(&mut self, _state: &str, _frame: u64) {
        self.art.reset();
    }

    fn moving(&self, now: f64) -> bool {
        self.view.moving(now)
    }
}
