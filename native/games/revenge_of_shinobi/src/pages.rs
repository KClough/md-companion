// SPDX-License-Identifier: GPL-3.0-only
//! The second screen of The Revenge of Shinobi: the ground of the whole stage in the game's own tiles, the player's place,
//! and the doors of the last maze with, on asking, where each comes out.

use crate::pieces::same_code;
use crate::plan::Layer;
use crate::wideview::DOING;
use mdpages::artmap::{Builder, Facts, Pace};
use mdpages::map::{At, Follow, Folding, Map, MapView, Open};
use mdpages::ui::{when, Colour, Gesture, Page, Pen};
use mdpages::{Act, Console, Entry, Game, Kept, Room, Style};
use shared::watched::Watched;
use shared::{serde_json, Bytes, View};

const STAGE: i32 = 0xff20;
const PLAYER_X: i32 = 0xc010;
const PLAYER_Y: i32 = 0xc014;
const CAMERA_X: i32 = 0xe090;
const CAMERA_Y: i32 = 0xe0b0;
/// The stage with the doors, counted from 0, and their table: nine words a door, four doors a room.
const MAZE: i32 = 22;
const DOORS: i32 = 0x3bb26;
const ROOMS: i32 = 8;
/// The room that ends the stage: it has no door, and one door leads to it.
const LAST_ROOM: i32 = 8;

/// A door of the last maze, 48 pixels wide and 64 high.
#[derive(Clone, Copy)]
pub struct Door {
    /// Its top left corner, in pixels of the stage.
    pub x: i32,
    pub y: i32,
    /// Where the player comes out.
    pub to_x: i32,
    pub to_y: i32,
    /// Counts the doors of its room, from 0.
    pub nth: usize,
    /// The door to the end of the stage.
    pub out: bool,
}
say::fields!(Door { x, y, to_x, to_y, nth, out });

fn doors(rom: &[u8]) -> Vec<Door> {
    (0..ROOMS * 4)
        .filter_map(|i| {
            let at = DOORS + i * 18;
            let room = rom.u16(at + 4);
            let door = Door {
                x: rom.u16(at),
                y: rom.u16(at + 2),
                to_x: rom.u16(at + 6),
                to_y: rom.u16(at + 8),
                nth: (i & 3) as usize,
                out: room == LAST_ROOM,
            };
            (room <= LAST_ROOM).then_some(door)
        })
        .collect()
}

#[derive(Clone, Copy)]
pub struct Place {
    /// Counted from 0: three to a district.
    pub stage: i32,
    pub x: i32,
    pub y: i32,
    pub screen_x: i32,
    pub screen_y: i32,
}
say::fields!(Place { stage, x, y, screen_x, screen_y });

pub struct Seen {
    pub at: Option<Place>,
    pub doors: Vec<Door>,
}
say::fields!(Seen { at, doors });

#[derive(Default)]
pub struct Reader;

impl View for Reader {
    type Seen = Seen;

    fn read(&mut self, rom: &[u8], ram: &[u8], _frame: u64) -> Seen {
        let at = (ram.u16(DOING) == 2).then(|| Place {
            stage: ram.u16(STAGE),
            x: ram.s16(PLAYER_X),
            y: ram.s16(PLAYER_Y),
            screen_x: ram.s16(CAMERA_X),
            screen_y: ram.s16(CAMERA_Y),
        });
        let maze = at.is_some_and(|a| a.stage == MAZE) && same_code(rom);
        Seen { at, doors: if maze { doors(rom) } else { Vec::new() } }
    }
}

/// The ground alone: what is behind it moves at a speed of its own.
#[derive(Default)]
struct Ground {
    layer: Layer,
}

impl Facts for Ground {
    fn key(&mut self, c: &Console) -> String {
        format!("stage {}", c.ram.u16(STAGE))
    }

    fn size(&mut self, c: &Console) -> Option<[usize; 2]> {
        self.layer = Layer::read(c.ram, 0);
        (self.layer.width > 0 && self.layer.height > 0).then(|| [self.layer.width as usize * 8, self.layer.height as usize * 8])
    }

    fn in_play(&mut self, c: &Console) -> bool {
        same_code(c.rom) && c.ram.u16(DOING) == 2 && c.vdp.reg[1] & 0x40 != 0 && c.ram.u16(STAGE) < 24
    }

    fn cell(&self, c: &Console, _layer: usize, x: i32, y: i32) -> u16 {
        self.layer.entry(c.ram, x, y) as u16
    }
}

/// What can be pressed.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Ask {
    Map,
    /// Where the doors lead.
    Lead,
}

/// Name in `Kept`: whether the player asked where the doors lead.
const LEAD: &str = "doors-lead";

pub fn earlier(record: &mut dyn FnMut(&str) -> Option<Vec<u8>>, kept: &mut Kept) {
    if let Some(bytes) = record(LEAD) {
        let on = bytes.first() == Some(&1) || serde_json::from_slice::<bool>(&bytes).unwrap_or(false);
        kept.fill(LEAD, if on { "on" } else { "off" });
    }
}

const STYLE: &str = "
.rs { display: flex; flex-direction: column; height: 100%; font-size: calc(var(--mm) * 5.4); line-height: 1.15; color: #ffffff; }
.rs .doors { flex: none; height: calc(var(--mm) * 15); box-sizing: border-box; display: flex; align-items: center; gap: calc(var(--mm) * 4); padding: calc(var(--mm) * 1) calc(var(--mm) * 1.5); white-space: nowrap; }
.rs button { height: calc(var(--mm) * 13); padding: 0 calc(var(--mm) * 5); font-weight: bold; color: #ffffff; background: #7a1f1a; border: 2px solid #ffb9a8; border-radius: calc(var(--mm) * 2); }
.rs button.on { background: #1c4a2c; border-color: #5dff8a; }
.rs b { color: #5dff8a; }
.rs .room { flex: 1; min-height: 0; }
.rs .wait { padding: 1em; }
";

/// Pixels of the stage across the page to begin with: about twice what the wide picture shows.
const ACROSS: f32 = 1024.0;
/// Seconds until the map goes back to the player.
const HOLD: f64 = 4.0;
/// The map's own letters, in layout units: Size 4 on the handheld's second screen.
const LETTER: f32 = 5.2;
/// A door on the map, until the player asks where they lead, and the way out.
const WHITE: Colour = [255; 4];
const OUT: Colour = [0x5d, 0xff, 0x8a, 255];
/// The doors of one room are told apart by these.
const LINES: [Colour; 4] = [[0xff, 0xe2, 0x5b, 255], [0x6f, 0xe0, 0xff, 255], [0xff, 0x9a, 0xde, 255], [0xff, 0xa0, 0x4d, 255]];
const PLAYER: Colour = [0xff, 0x4a, 0x3d, 255];
const BLACK: Colour = [0, 0, 0, 255];

fn colour(d: &Door, lead: bool) -> Colour {
    match (lead, d.out) {
        (false, _) => WHITE,
        (true, true) => OUT,
        (true, false) => LINES[d.nth & 3],
    }
}

fn dot(pen: &mut Pen, to: &At, at: [i32; 2], radius: f32, fill: Colour, ratio: f32) {
    let [x, y] = to.mark(at.map(|v| v as f32), radius);
    pen.circle(x, y, radius + ratio / 2.0, 0.0, BLACK);
    pen.circle(x, y, radius - ratio / 2.0, 0.0, fill);
}

fn marks(pen: &mut Pen, to: &At, room: &Room, at: Place, doors: &[Door], lead: bool) {
    let (ratio, letter) = (room.ratio, LETTER * room.unit);
    // The doors the player sees on the console's picture.
    let seen = |d: &Door| {
        lead && d.x + 48 > at.screen_x && d.x < at.screen_x + 320 && d.y + 64 > at.screen_y && d.y < at.screen_y + 224
    };
    for d in doors {
        let thick = if seen(d) || (lead && d.out) { 2.5 } else { 1.5 };
        to.frame(pen, [d.x as f32, d.y as f32, 48.0, 64.0], thick * ratio, colour(d, lead));
    }
    // The player's feet are at their place; a door's arrival is counted the same way.
    for d in doors.iter().filter(|d| seen(d)) {
        let from = to.to([(d.x + 24) as f32, (d.y + 32) as f32]);
        let end = to.to([d.to_x as f32, (d.to_y - 24) as f32]);
        pen.line(from, end, 2.5 * ratio, colour(d, true));
        dot(pen, to, [d.to_x, d.to_y - 24], 5.0 * ratio, colour(d, true), ratio);
    }
    // Numbers where they would not run together.
    if lead && 96.0 * to.scale[0] >= 1.3 * letter {
        for (n, d) in doors.iter().enumerate() {
            let text = (n + 1).to_string();
            for place in [[d.x + 24, d.y + 32], [d.to_x, d.to_y - 24]] {
                let [x, y] = to.to(place.map(|v| v as f32));
                let (left, base) = (x - pen.width_of(&text, letter) / 2.0, y + letter * 0.35);
                for [dx, dy] in [[-2.0, 0.0], [2.0, 0.0], [0.0, -2.0], [0.0, 2.0]] {
                    pen.text(&text, left + dx * ratio, base + dy * ratio, letter, BLACK);
                }
                pen.text(&text, left, base, letter, colour(d, true));
            }
        }
    }
    to.frame(pen, [at.screen_x as f32, at.screen_y as f32, 320.0, 224.0], 1.5 * ratio, WHITE);
    // Smaller among the doors of the maze.
    let radius = if doors.is_empty() { letter * 0.4 } else { 6.0 * ratio };
    dot(pen, to, [at.x, at.y - 24], radius, PLAYER, ratio);
}

pub struct Pages {
    pub watched: Watched<Reader>,
    builder: Builder<Ground>,
    view: MapView,
    lead: bool,
}

type P<'a> = Page<'a, Act<Ask>>;

impl Pages {
    /// `ratio` is that of the screen; `run` any number, another one each time the program runs.
    pub fn new(kept: &Kept, ratio: f32, run: u32) -> Pages {
        Pages {
            watched: Watched::new(Reader),
            builder: Builder::new(Ground::default(), Pace::default(), run),
            view: MapView::new(ratio),
            lead: kept.is_on(LEAD, false),
        }
    }
}

impl Game for Pages {
    type Ask = Ask;

    const STYLE: Style = Style { sheets: &[STYLE], letters: [5.2, 6.4], look: &[] };

    fn after_frame(&mut self, c: &Console, _kept: &mut Kept) {
        self.watched.after_frame(c);
        self.builder.after_frame(c);
    }

    fn entries(&self) -> Vec<Entry> {
        vec![Entry::new("map", "Map")]
    }

    fn page<'a>(&'a self, _id: &str, room: Room<'a>, p: &mut P<'a>) {
        let Some(seen) = self.watched.seen() else { return };
        p.el("div", &["rs"], |p| {
            let Some(at) = seen.at else {
                return p.say("div", &["wait"], "Start a game to see the map of the stage.");
            };
            let key = format!("stage {}#", at.stage);
            let Some(picture) = self.builder.picture().filter(|picture| picture.key.starts_with(&key)) else {
                return p.say("div", &["wait"], "Drawing the stage…");
            };
            let maze = !seen.doors.is_empty();
            let lead = self.lead;
            p.grip(&["room"], Act::Do(Ask::Map), move |pen| {
                // The maze is shown whole, a long, low stage whole in rows, any other round the player.
                let open = if maze { Open::Fit } else { Open::At(pen.width / ACROSS) };
                let target = Some([at.x as f32, at.y as f32]);
                let map = Map { follow: Follow::After(HOLD), fold: Folding::Far, ..Map::new(&picture.key, &picture.land, target, open) };
                self.view.draw(pen, room.now, &map, |pen, to| marks(pen, to, &room, at, &seen.doors, lead));
            });
            if maze {
                p.el("div", &["doors"], |p| {
                    p.button(&[when(lead, "on")], Act::Do(Ask::Lead), |p| {
                        p.text(if lead { "Hide where doors lead" } else { "Show where doors lead" });
                    });
                    if lead {
                        p.say("b", &[], "Green: the way out");
                    }
                });
            }
        });
    }

    fn ask(&mut self, ask: Ask, kept: &mut Kept) -> Option<&'static str> {
        if ask == Ask::Lead {
            self.lead = !self.lead;
            kept.turn(LEAD, self.lead);
        }
        None
    }

    fn moved(&mut self, _ask: Ask, gesture: Gesture, now: f64) {
        self.view.moved(gesture, now);
    }

    fn set_state(&mut self, _state: &str, _frame: u64) {
        self.builder.reset();
    }

    fn moving(&self, now: f64) -> bool {
        self.view.moving(now)
    }
}
