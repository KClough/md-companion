// SPDX-License-Identifier: GPL-3.0-only
//! The second screen of Bubsy: the ground of the whole chapter in the game's own tiles, where Bubsy is on it, the yarn
//! still to get and the way out.

use crate::map::{same_code, Ground, CAMERA_X, CAMERA_Y, CHAPTER};
use crate::resting::asleep;
use mdpages::artmap::Facts;
use mdpages::map::{At, Follow, Map, Open};
use mdpages::ui::{Gesture, Page, Pen};
use mdpages::{Act, Console, Entry, Game, Kept, Room, Style};
use shared::stagemap::StageMap;
use shared::watched::Watched;
use shared::{Bytes, View};

/// Bubsy's feet, in the chapter.
const PLAYER_X: i32 = 0x00;
const PLAYER_Y: i32 = 0x04;
/// Kinds of things: up to this one every kind is yarn; and the sign at the chapter's end.
const YARN: i32 = 0x19;
const WAY_OUT: i32 = 0x1e;

const STYLE: &str = "
.bub { display: flex; flex-direction: column; height: 100%; font-size: calc(5.4 * var(--mm)); line-height: 1.15; color: #ffffff; }
.bub .room { flex: 1; min-height: 0; }
.bub .key { flex: none; display: flex; align-items: center; justify-content: space-around; height: calc(7.5 * var(--mm)); }
.bub .key span { display: flex; align-items: center; gap: .4em; }
.bub i { display: inline-block; box-sizing: border-box; width: .8em; height: .8em; border: .12em solid #000000; border-radius: .4em; background: #ffe14a; }
.bub .he i { background: #ff4a3d; border-color: #ffffff; }
.bub .out i { border-radius: 0; background: #4dff88; }
.bub .wait { padding: 1em; }
";

pub struct Place {
    pub chapter: i32,
    /// The middle of Bubsy, and the console's picture, in pixels of the chapter.
    pub x: i32,
    pub y: i32,
    pub screen_x: i32,
    pub screen_y: i32,
    /// Places of the yarn still to get, across and down in turn, and of the way out.
    pub yarn: Vec<i32>,
    pub out: Vec<i32>,
}
say::fields!(Place { chapter, x, y, screen_x, screen_y, yarn, out });

fn place(ram: &[u8]) -> Option<Place> {
    Ground::read(ram)?;
    let (mut yarn, mut out) = (Vec::new(), Vec::new());
    asleep(ram, 0, 0x7f00, |_, x, y, kind| match kind >> 8 {
        ..=YARN => yarn.extend([x, y]),
        WAY_OUT => out.extend([x, y]),
        _ => {}
    });
    Some(Place {
        chapter: ram.u16(CHAPTER),
        x: ram.u16(PLAYER_X),
        y: ram.s16(PLAYER_Y) - 20,
        screen_x: ram.u16(CAMERA_X),
        screen_y: ram.u16(CAMERA_Y),
        yarn,
        out,
    })
}

pub struct Seen {
    pub at: Option<Place>,
}
say::fields!(Seen { at });

#[derive(Default)]
pub struct Reader;

impl View for Reader {
    type Seen = Seen;

    fn read(&mut self, _rom: &[u8], ram: &[u8], _frame: u64) -> Seen {
        Seen { at: place(ram) }
    }
}

fn key(chapter: i32) -> String {
    format!("chapter {chapter}")
}

/// The ground alone: what is behind it moves at a speed of its own.
#[derive(Default)]
struct Land {
    ground: Option<Ground>,
}

impl Facts for Land {
    /// Asked first in every frame.
    fn key(&mut self, c: &Console) -> String {
        self.ground = Ground::read(c.ram);
        key(Bytes::u16(c.ram, CHAPTER))
    }

    fn size(&mut self, _c: &Console) -> Option<[usize; 2]> {
        self.ground.map(|g| g.size().map(|n| n as usize))
    }

    fn in_play(&mut self, c: &Console) -> bool {
        let camera = [CAMERA_X, CAMERA_Y].map(|at| Bytes::s16(c.ram, at));
        same_code(c.rom) && self.ground.is_some_and(|g| g.on_screen(c.vdp, c.ram, c.rom, camera))
    }

    fn cell(&self, c: &Console, _layer: usize, x: i32, y: i32) -> u16 {
        self.ground.map_or(0, |g| g.entry(c.ram, c.rom, x, y)) as u16
    }
}

fn marks(pen: &mut Pen, map: &At, at: &Place, room: &Room) {
    let (mm, dot) = (room.unit, room.ratio);
    // A round mark with a rim half inside and half outside it.
    let round = |pen: &mut Pen, [x, y]: [i32; 2], radius: f32, fill: [u8; 4], rim: [u8; 4]| {
        let ([x, y], r) = (map.to([x as f32, y as f32]), radius * mm);
        let half = (r * 0.4).max(dot) / 2.0;
        pen.circle(x, y, r + half, 0.0, rim);
        pen.circle(x, y, r - half, 0.0, fill);
    };
    for &yarn in at.yarn.as_chunks::<2>().0 {
        round(pen, yarn, 0.7, [0xff, 0xe1, 0x4a, 255], [0, 0, 0, 255]);
    }
    for &[x, y] in at.out.as_chunks::<2>().0 {
        let [x, y] = map.to([x as f32, y as f32]);
        pen.fill(x - 2.3 * mm, y - 2.3 * mm, 4.6 * mm, 4.6 * mm, [0, 0, 0, 255]);
        pen.fill(x - 2.0 * mm, y - 2.0 * mm, 4.0 * mm, 4.0 * mm, [0x4d, 0xff, 0x88, 255]);
    }
    map.frame(pen, [at.screen_x, at.screen_y, 256, 224].map(|n| n as f32), 1.5 * dot, [255; 4]);
    round(pen, [at.x, at.y], 1.6, [0xff, 0x4a, 0x3d, 255], [255; 4]);
}

type P<'a> = Page<'a, Act<()>>;

pub struct Pages {
    pub watched: Watched<Reader>,
    map: StageMap<Land>,
}

impl Pages {
    /// `ratio` is that of the screen; `run` any number, another one each time the program runs.
    pub fn new(ratio: f32, run: u32) -> Pages {
        Pages { watched: Watched::new(Reader), map: StageMap::new(Land::default(), ratio, run) }
    }
}

impl Game for Pages {
    type Ask = ();

    const STYLE: Style = Style { sheets: &[STYLE], letters: [5.2, 6.4], look: &[] };

    fn after_frame(&mut self, c: &Console, _kept: &mut Kept) {
        self.map.after_frame(c);
        self.watched.after_frame(c);
    }

    fn entries(&self) -> Vec<Entry> {
        vec![Entry::new("map", "Map")]
    }

    fn page<'a>(&'a self, _id: &str, room: Room<'a>, p: &mut P<'a>) {
        let Some(v) = self.watched.seen() else { return };
        p.el("div", &["bub"], |p| {
            let here = v.at.as_ref().and_then(|at| Some((at, self.map.picture(&key(at.chapter))?)));
            let Some((at, picture)) = here else { return p.say("div", &["wait"], "The map comes up with the chapter.") };
            p.grip(&["room"], Act::Do(()), move |pen| {
                // It opens with the whole height of the chapter, round Bubsy.
                let land = &picture.land;
                let open = Open::At((pen.height / land.height() as f32).max(pen.width / land.width() as f32));
                let target = Some([at.x as f32, at.y as f32]);
                let map = Map { follow: Follow::After(4.0), ..Map::new(&picture.key, land, target, open) };
                self.map.view().draw(pen, room.now, &map, |pen, to| marks(pen, to, at, &room));
            });
            p.el("div", &["key"], |p| {
                let mut entry = |class: &str, text: &str| {
                    p.el("span", &[class], |p| {
                        p.el("i", &[], |_| {});
                        p.say("b", &[], text);
                    });
                };
                entry("he", "Bubsy");
                entry("yarn", &format!("Yarn left: {}", at.yarn.len() / 2));
                if !at.out.is_empty() {
                    entry("out", "Way out");
                }
            });
        });
    }

    fn ask(&mut self, _ask: (), _kept: &mut Kept) -> Option<&'static str> {
        None
    }

    fn moved(&mut self, _ask: (), gesture: Gesture, now: f64) {
        self.map.moved(gesture, now);
    }

    fn set_state(&mut self, _state: &str, _frame: u64) {
        self.map.reset();
    }

    fn moving(&self, now: f64) -> bool {
        self.map.moving(now)
    }
}
