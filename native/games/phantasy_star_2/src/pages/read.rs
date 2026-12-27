// SPDX-License-Identifier: GPL-3.0-only
//! Everything the pages show, read from memory; `draw` has the pages.

pub mod arts;
pub mod atlas;
pub mod battle;
pub mod floors;
pub mod goals;
pub mod maze;
pub mod party;
pub mod shop;
pub mod walk;

use mdpages::say;
use crate::ram::*;
use arts::Art as Technique;
use atlas::Atlas;
use battle::Fight;
use floors::{is_dungeon, Book, CHEST};
use maze::{dungeon_of, Aim, Frame, Left, Maze, Place, Plan};
use mdpages::artmap::Picture;
use party::Names;
use shared::starpages::marks::{Chest, Screen, Stands};
use shared::starpages::{Area, Art, Enemy, Here, Member, Scene};
use shared::pages::PictureShown;
use shared::{blockmap, Bytes};
use shop::{Clones, Shop, Tool};
use std::rc::Rc;
use walk::{Journey, Walk};

/// Where the party stands and what the console shows, in pixels of the map.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Spot {
    pub party: Option<Stands>,
    pub screen: Frame,
}
say::fields!(Spot { party, screen });

/// One of the Guide page's three.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Hint {
    Next,
    Friends,
    Treasure,
}

impl Hint {
    pub const ALL: [(Hint, &'static str, &'static str); 3] =
        [(Hint::Next, "next", "Next"), (Hint::Friends, "friends", "Friends"), (Hint::Treasure, "treasure", "Treasure")];

    /// Its name in `Kept`.
    pub fn name(self) -> &'static str {
        Hint::ALL[self as usize].1
    }

    pub fn named(name: &str) -> Option<Hint> {
        Hint::ALL.iter().find(|h| h.1 == name).map(|h| h.0)
    }
}

/// The hints asked for, and no others.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Guide {
    pub page: Option<&'static str>,
    pub next: Option<String>,
    pub friends: Option<Vec<goals::Friend>>,
    pub treasure: Option<Vec<Left>>,
}
say::fields!(Guide { page, next, friends, treasure });

#[derive(Clone, PartialEq)]
pub struct Views {
    pub party: Vec<Member>,
    pub scene: Scene,
    /// The last map shown stays through a battle, a menu or a building.
    pub area: Area,
    pub area_title: String,
    pub spot: Option<Spot>,
    pub chests: Option<Vec<Chest>>,
    /// Only in a battle.
    pub enemies: Option<Vec<Enemy>>,
    pub fight: Option<Fight>,
    pub technique: Option<Technique>,
    pub shop: Option<Shop>,
    pub tools: Option<Tool>,
    pub clone: Option<Clones>,
    /// The next step of the story, when the player wants it above the map.
    pub goal: Option<String>,
    pub guide: Option<Guide>,
    pub plan: Option<Plan>,
    /// In a dungeon with the near map chosen.
    pub near: Option<bool>,
    pub journey: Option<Journey>,
    pub art: Option<Art>,
    pub loading: Option<bool>,
    pub map_style: Option<&'static str>,
    pub unexplored: Option<&'static str>,
}
say::fields!(Views {
    party, scene, area, area_title, spot, chests, enemies, fight, technique, shop, tools, clone, goal, guide, plan, near, journey, art,
    loading, map_style, unexplored
});

/// What the player has chosen.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Chosen {
    /// The next step above the map.
    pub goal: bool,
    pub guide: Option<Hint>,
    /// In a dungeon the whole floor, not the near map.
    pub whole: bool,
    /// The help on it.
    pub ways: bool,
    /// Another floor of the dungeon than the party's, and the chest to go to.
    pub show: Option<i32>,
    pub chest: Option<i32>,
    pub simple: bool,
    pub hidden: bool,
}

struct Where {
    area: Area,
    title: String,
    spot: Option<Spot>,
    chests: Vec<Chest>,
}

/// What the cartridge has, looked for once.
struct Tables {
    names: Option<i32>,
    atlas: Option<Rc<Atlas>>,
}

#[derive(Default)]
pub struct Reader {
    /// The game's picture on the main screen.
    pub picture: PictureShown,
    pub book: Book,
    pub walk: Walk,
    tables: Option<Tables>,
    last: Option<Where>,
    maze: Option<Maze>,
    /// The dungeon floor the party was on.
    on: Option<i32>,
}

/// The party and the console's picture on a map of this size in blocks.
fn spot(ram: &[u8], [width, height]: [i32; 2]) -> Spot {
    // The object's place is the corner of a cell of 16 pixels.
    let (x, y) = (ram.u16(LEADER + X) + 8, ram.u16(LEADER + Y) + 8);
    let inside = x < width << 5 && y < height << 5 && (x > 8 || y > 8);
    let angle = match ram.u16(LEADER + FACING) {
        0 => 270,
        6 => 180,
        9 => 0,
        _ => 90,
    };
    let [left, top] = CAMERA.map(|at| ram.u16(at));
    Spot { party: inside.then_some(Stands { x, y, angle }), screen: Frame { x: left, y: top, width: 320, height: 224 } }
}

fn chests(ram: &[u8]) -> Vec<Chest> {
    let all = OBJECTS.step_by(OBJECT_BYTES).filter(|&at| CHEST.contains(&ram.u16(at)));
    // Opening a chest sets bit 0 of its byte.
    let opened = |at: i32| ram.u8(CHESTS + ram.u8(at + 0x2f)) & 1 != 0;
    all.map(|at| Chest { x: ram.u16(at + X), y: ram.u16(at + Y), opened: opened(at), white: false }).collect()
}

impl Reader {
    pub fn reset(&mut self) {
        self.book.reset();
        self.walk.reset();
    }

    /// `picture`: the last map made in the game's own tiles.
    pub fn look(&mut self, rom: &[u8], ram: &[u8], frame: u64, chosen: &mut Chosen, picture: Option<&Picture>) -> Views {
        let tables = self.tables.get_or_insert_with(|| Tables { names: Names::find(rom), atlas: Atlas::new(rom).map(Rc::new) });
        let atlas = tables.atlas.clone();
        let names = Names::new(rom, tables.names);
        self.walk.look(ram, frame);
        let shown = self.book.look(ram, frame).clone();
        let map = shown.map;
        let (walking, battle) = (on_map(ram), ram.u8(MODE) == MODE_BATTLE);
        let size = (crate::wideview::LAYOUT.size)(ram);
        let title = |map: i32| Some(maze::place_name(map)).filter(|n| !n.is_empty()).unwrap_or_else(|| format!("Map {map}"));
        if shown.on {
            let area = shown.area();
            let old = self.last.take().filter(|_| !walking);
            let (spot, chests) = old.map_or_else(|| (Some(spot(ram, size)), chests(ram)), |w| (w.spot, w.chests));
            self.last = Some(Where { area, title: title(map), spot, chests });
        } else if walking && !is_dungeon(map) && size[0] > 0 && size[1] > 0 {
            let spot = spot(ram, size);
            let party = spot.party.map(|p| Here { x: p.x >> 5, y: p.y >> 5, facing: 4 });
            let cells = self.book.seen(map, size[0], size[1]);
            let area = Area { on: true, width: size[0], height: size[1], cells, party, field: true, ..Area::off(map, 32) };
            self.last = Some(Where { area, title: title(map), spot: Some(spot), chests: chests(ram) });
        }
        let none = || Where { area: shown.area(), title: "No map yet".into(), spot: None, chests: Vec::new() };
        let known = self.last.get_or_insert_with(none);
        let party = party::party(ram);
        let item = |id: i32| shop::item_name(rom, id);
        let mut views = Views {
            scene: if battle { Scene::Battle } else if walking { Scene::Walking } else { Scene::Other },
            area: known.area.clone(),
            area_title: known.title.clone(),
            spot: known.spot,
            chests: known.spot.map(|_| known.chests.clone()),
            enemies: battle.then(|| party::enemies(ram, &names)),
            fight: battle::fight(rom, ram, &party, &names),
            technique: arts::art(rom, ram, &party, &names),
            shop: shop::shop(rom, ram),
            tools: shop::tool(rom, ram),
            clone: shop::clones(rom, ram),
            goal: if chosen.goal && !battle { goals::goal(ram) } else { None },
            guide: (!party.is_empty()).then(|| guide(chosen.guide, atlas.as_deref(), ram, item)),
            plan: None,
            near: None,
            journey: None,
            art: None,
            loading: None,
            map_style: None,
            unexplored: None,
            party,
        };
        let Some(spot) = views.spot else { return views };
        let area = &views.area;
        let key = blockmap::key(crate::land::NAME, area.map, area.width, area.height);
        let picture = picture.filter(|p| p.key.split('#').next() == Some(&key));
        let art = picture.map_or_else(Art::default, |p| Art {
            on: true,
            key: p.key.clone(),
            width: p.land.width() as i32,
            height: p.land.height() as i32,
            party: spot.party,
            screen: Some(Screen::at(spot.screen.x, spot.screen.y, self.picture)),
            chests: known.chests.clone(),
            places: Vec::new(),
        });
        if views.scene == Scene::Walking {
            views.journey = picture.and_then(|p| self.walk.journey(&shown, p, &known.chests));
        }
        let atlas = atlas.filter(|_| area.map != 0x12 && dungeon_of(area.map).is_some());
        if chosen.whole {
            views.plan = atlas.and_then(|atlas| self.plan(atlas, ram, area.map, spot, chosen, &item));
        } else {
            views.near = atlas.map(|_| true);
        }
        views.loading = Some(!art.on);
        views.art = Some(art);
        views.map_style = Some(if chosen.simple { "simple" } else { "art" });
        views.unexplored = Some(if chosen.hidden { "hidden" } else { "shown" });
        views
    }

    fn plan(&mut self, atlas: Rc<Atlas>, ram: &[u8], map: i32, spot: Spot, chosen: &mut Chosen, item: &dyn Fn(i32) -> String) -> Option<Plan> {
        let party = spot.party?;
        if !self.maze.as_ref().is_some_and(|m| m.maps.contains(&map)) {
            self.maze = Some(Maze::new(atlas, map));
            chosen.chest = None;
        }
        let maze = self.maze.as_ref()?;
        // On another floor the page is back with the party.
        if self.on.replace(map) != Some(map) {
            chosen.show = None;
        }
        let show = chosen.show.filter(|m| maze.maps.contains(m)).unwrap_or(map);
        let f = maze.floor(show);
        Some(maze::plan(
            maze,
            &maze::Wanted {
                show,
                here: Place { map, x: (party.x - 8) >> 4, y: (party.y - 8) >> 4 },
                facing: match party.angle {
                    90 => 0,
                    180 => 12,
                    0 => 8,
                    _ => 4,
                },
                ways: chosen.ways,
                seen: self.book.seen(show, f.width as i32 / 2, f.height as i32 / 2),
                ram,
                aim: if chosen.ways { aim(maze, ram, chosen.chest, item) } else { None },
                item,
                needs: goals::door_needs,
            },
        ))
    }
}

/// The chest asked for, or what the story wants here, or the way out.
fn aim(maze: &Maze, ram: &[u8], wanted: Option<i32>, item: &dyn Fn(i32) -> String) -> Option<Aim> {
    let chests = || maze.maps.iter().flat_map(|&map| maze.floor(map).chests.iter().map(move |c| (map, c)));
    let asked = chests().find(|(_, c)| Some(c.id) == wanted && !chest(ram, c.id)).map(|(map, c)| {
        let what = match (c.item, c.meseta) {
            (0, 0) => "Empty chest".into(),
            (0, meseta) => format!("{meseta} MST"),
            (id, _) => item(id),
        };
        Aim { what, at: Place { map, x: c.x, y: c.y } }
    });
    let out = || {
        let signs = maze.maps.iter().filter(|&&m| dungeon_of(m).is_some()).flat_map(|m| maze.signs[m].iter().map(move |s| (*m, s)));
        let (map, s) = signs.into_iter().find(|(_, s)| !maze.maps.contains(&s.to.map))?;
        Some(Aim { what: "Way out".into(), at: Place { map, x: s.x, y: s.y } })
    };
    asked.or_else(|| goals::story_aim(ram, &maze.maps)).or_else(out)
}

fn guide(page: Option<Hint>, atlas: Option<&Atlas>, ram: &[u8], item: impl Fn(i32) -> String) -> Guide {
    // Without the tables nothing is known of the chests, nor of the names of things.
    let item = |id: i32| if atlas.is_some() { item(id) } else { String::new() };
    let page = page.filter(|&p| p != Hint::Treasure || atlas.is_some());
    Guide {
        page: page.map(Hint::name),
        next: page.filter(|&p| p == Hint::Next).and_then(|_| goals::goal(ram)),
        friends: page.filter(|&p| p == Hint::Friends).map(|_| goals::friends(ram, item)),
        treasure: atlas.filter(|_| page == Some(Hint::Treasure)).map(|atlas| maze::treasure(atlas, ram, item)),
    }
}
