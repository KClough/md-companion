// SPDX-License-Identifier: GPL-3.0-only
//! The Map page: the whole maze in the game's own art with the player and the kiwi in its cage, and beside it the time
//! until the chaser comes and the air left under water. The hidden way and the letters are marked once the player asks.

use crate::level::{holds_maze, known_cartridge, loaded_round, maze_entry, maze_size, shown_at};
use crate::picture::{marks, words, words_width};
use crate::status::{self, Status};
use mdpages::artmap::Facts;
use mdpages::map::{Follow, Map, Open};
use mdpages::sheet::Sheet;
use mdpages::ui::{when, Gesture, Own, Page};
use mdpages::{Act, Console, Entry, Game, Kept, Room, Style, Wanted};
use shared::stagemap::StageMap;
use shared::watched::Watched;
use shared::View;

/// The name of the setting that the button keeps.
const SECRETS: &str = "secrets-shown";
/// Seconds until the map goes back to the player.
const HOLD: f64 = 3.0;

const STYLE: &str = "
.nzs { display: flex; flex-direction: row; height: 100%; font-size: calc(5.2 * var(--mm)); line-height: 1.4; color: #ffffff; background: #10131c; }
.nzs.tall { flex-direction: column; }
.nzs .maze { flex: 1; min-width: 0; min-height: 0; }
.nzs .side { flex: none; display: flex; flex-direction: column; }
.nzs .words { flex: 1; min-height: 0; }
.nzs button { flex: none; height: calc(11 * var(--mm)); margin: 0 calc(1 * var(--mm)) calc(1 * var(--mm)); font-weight: bold; line-height: 1; color: #ffffff; background: #3b2470; border: 2px solid #c9a8ff; border-radius: .4em; }
.nzs button.on { background: #1c4a2c; border-color: #5dff8a; }
.nzs .wait { flex: 1; align-self: center; padding: 0 1em; text-align: center; }
";

fn key(number: i32) -> String {
    format!("round-{number}")
}

pub struct Seen {
    pub game: Option<Status>,
    /// The player has asked for the hidden way and the letters.
    pub secrets: bool,
}
say::fields!(Seen { game, secrets });

#[derive(Default)]
pub struct Reader {
    secrets: bool,
}

impl View for Reader {
    type Seen = Seen;

    fn read(&mut self, rom: &[u8], ram: &[u8], _frame: u64) -> Seen {
        Seen { game: known_cartridge(rom).then(|| status::read(ram)).flatten(), secrets: self.secrets }
    }
}

#[derive(Default)]
struct Land;

impl Facts for Land {
    fn key(&mut self, c: &Console) -> String {
        key(loaded_round(c.ram).unwrap_or(-1))
    }

    fn size(&mut self, c: &Console) -> Option<[usize; 2]> {
        loaded_round(c.ram).map(|_| maze_size(c.ram).map(|side| side as usize))
    }

    fn in_play(&mut self, c: &Console) -> bool {
        known_cartridge(c.rom) && c.vdp.reg[1] & 0x40 != 0 && holds_maze(c.vdp, c.ram, shown_at(c.vdp))
    }

    /// The maze is on plane B.
    fn cell(&self, c: &Console, layer: usize, x: i32, y: i32) -> u16 {
        if layer == 1 {
            maze_entry(c.ram, x, y) as u16
        } else {
            0
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Ask {
    /// The map is dragged or pinched.
    Map,
    /// Shows and hides the secrets.
    Secrets,
}

type P<'a> = Page<'a, Act<Ask>>;

pub struct Pages {
    pub watched: Watched<Reader>,
    map: StageMap<Land>,
}

impl Pages {
    /// `ratio` is that of the screen; `run` any number, another one each time the program runs.
    pub fn new(kept: &Kept, ratio: f32, run: u32) -> Pages {
        let reader = Reader { secrets: kept.is_on(SECRETS, false) };
        Pages { watched: Watched::new(reader), map: StageMap::new(Land, ratio, run) }
    }
}

/// What earlier versions kept: the button as the player left it, one byte.
pub fn earlier(record: &mut dyn FnMut(&str) -> Option<Vec<u8>>, kept: &mut Kept) {
    if let Some(&[shown, ..]) = record(SECRETS).as_deref() {
        kept.fill(SECRETS, if shown == 1 { "on" } else { "off" });
    }
}

impl Game for Pages {
    type Ask = Ask;

    const STYLE: Style = Style { sheets: &[STYLE], letters: [5.2, 6.4], look: &[] };

    fn after_frame(&mut self, c: &Console, _kept: &mut Kept) {
        self.map.after_frame(c);
        self.watched.after_frame(c);
    }

    fn entries(&self) -> Vec<Entry> {
        vec![Entry::new("map", "Map")]
    }

    fn wanted(&self) -> Option<Wanted> {
        self.watched.seen()?.game.as_ref()?;
        Some(Wanted { page: "map", scene: "" })
    }

    fn page<'a>(&'a self, _id: &str, room: Room<'a>, p: &mut P<'a>) {
        let Some(seen) = self.watched.seen() else { return };
        let (w, h, unit) = (room.width, room.height, room.unit);
        // A page higher than wide has the words under the maze.
        let tall = w < h;
        p.el("div", &["nzs", when(tall, "tall")], |p| {
            let Some(game) = &seen.game else { return p.say("div", &["wait"], "Start a game to see the whole maze here.") };
            let Some(picture) = self.map.built(&key(game.round)) else { return p.say("div", &["wait"], "The map comes up with the round.") };
            let size = [picture.land.width(), picture.land.height()];
            let wide = if tall { w } else { words_width(w, h, size, unit) };
            let high = if tall { h - (w * size[1] as f32 / size[0].max(1) as f32 + 0.5).floor().min((h / 2.0).floor()) } else { h };
            let secrets = seen.secrets;
            p.grip(&["maze"], Act::Do(Ask::Map), move |pen| {
                let target = Some([game.you.x as f32, game.you.y as f32]);
                // The whole maze to begin with; a pinch goes closer.
                let map = Map { follow: Follow::After(HOLD), ..Map::new(&picture.key, &picture.land, target, Open::Fit) };
                self.map.view().draw(pen, room.now, &map, |pen, to| marks(pen, to, game, secrets, unit));
            });
            p.sized("div", &["side"], Own { width: Some(wide), height: Some(high), ..Own::default() }, |p| {
                p.drawing(&["words"], move |pen| words(&mut Sheet::new(pen, 0), game, secrets, unit));
                let label = if secrets { "Hide secrets" } else { "Show secrets" };
                p.button(&[when(secrets, "on")], Act::Do(Ask::Secrets), |p| p.text(label));
            });
        });
    }

    fn ask(&mut self, ask: Ask, kept: &mut Kept) -> Option<&'static str> {
        if ask == Ask::Secrets {
            let secrets = !self.watched.view.secrets;
            self.watched.view.secrets = secrets;
            if let Some(seen) = self.watched.seen_mut() {
                seen.secrets = secrets;
            }
            kept.turn(SECRETS, secrets);
        }
        None
    }

    fn moved(&mut self, _ask: Ask, gesture: Gesture, now: f64) {
        self.map.moved(gesture, now);
    }

    fn set_state(&mut self, _state: &str, _frame: u64) {
        self.map.reset();
    }

    fn moving(&self, now: f64) -> bool {
        self.map.moving(now)
    }
}
