// SPDX-License-Identifier: GPL-3.0-only
//! The second screen of Chuck Rock: the ground of the whole stage in the game's own tiles, and Chuck's place on it. All
//! of it is read from work RAM and video memory.

use crate::map::{ground, ground_shown, same_code, word, Layers, CAMERA_X, CAMERA_Y, STAGE_HEIGHT};
use mdpages::artmap::Facts;
use mdpages::ui::{Gesture, Page};
use mdpages::{Act, Console, Entry, Game, Kept, Room, Style};
use shared::stagemap::{self, Place, StageMap};
use shared::watched::Watched;
use shared::{Bytes, View};

const WORLD: i32 = 0x05ba;
const STAGE: i32 = 0x05bc;
/// Not zero in a guardian's place, which is one screen.
const GUARDIAN: i32 = 0x05be;
/// Chuck, counted from the first corner of what the game keeps round the camera.
const PLAYER_X: i32 = 0x0680;
const PLAYER_Y: i32 = 0x0684;
/// From there to the middle of Chuck, less the border of seven blocks.
const OFFSET: i32 = 32 - 112;

fn key(ram: &[u8]) -> String {
    format!("stage {}-{}", word(ram, WORLD), word(ram, STAGE))
}

/// Where Chuck is; it means something only while the stage's picture is on the screen.
fn place(ram: &[u8]) -> Place {
    let (screen_x, screen_y) = (word(ram, CAMERA_X), word(ram, CAMERA_Y));
    Place {
        key: key(ram),
        x: ram.s16(PLAYER_X) + (screen_x & !15) + OFFSET,
        y: ram.s16(PLAYER_Y) + (screen_y & !15) + OFFSET,
        screen_x,
        screen_y,
    }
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
        Seen { at: Some(place(ram)) }
    }
}

/// The ground alone: what is behind it moves at a speed of its own.
#[derive(Default)]
struct Land {
    length: i32,
}

impl Facts for Land {
    fn key(&mut self, c: &Console) -> String {
        key(c.ram)
    }

    fn size(&mut self, c: &Console) -> Option<[usize; 2]> {
        self.length = Layers::measure(c.ram, c.rom).length;
        (self.length > 320).then_some([self.length as usize, STAGE_HEIGHT as usize])
    }

    fn in_play(&mut self, c: &Console) -> bool {
        let camera = [CAMERA_X, CAMERA_Y].map(|at| word(c.ram, at));
        same_code(c.rom) && word(c.ram, GUARDIAN) == 0 && ground_shown(c.vdp, c.ram, c.rom, camera)
    }

    fn cell(&self, c: &Console, _layer: usize, x: i32, y: i32) -> u16 {
        ground(c.ram, c.rom, x, y) as u16
    }
}

type P<'a> = Page<'a, Act<()>>;

pub struct Pages {
    pub watched: Watched<Reader>,
    map: StageMap<Land>,
}

impl Pages {
    /// `ratio` is that of the screen; `run` any number, another one each time the program runs.
    pub fn new(ratio: f32, run: u32) -> Pages {
        let mut map = StageMap::new(Land::default(), ratio, run);
        map.words[0] = "The map shows here in a stage.";
        Pages { watched: Watched::new(Reader), map }
    }
}

impl Game for Pages {
    type Ask = ();

    const STYLE: Style = Style { sheets: &[stagemap::STYLE], letters: [5.2, 6.4], look: &[] };

    fn after_frame(&mut self, c: &Console, _kept: &mut Kept) {
        self.map.after_frame(c);
        self.watched.after_frame(c);
    }

    fn entries(&self) -> Vec<Entry> {
        vec![Entry::new("map", "Map")]
    }

    fn page<'a>(&'a self, _id: &str, room: Room<'a>, p: &mut P<'a>) {
        let Some(seen) = self.watched.seen() else { return };
        let at = seen.at.as_ref().filter(|at| self.map.picture(&at.key).is_some());
        self.map.page(p, room, at, ());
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
