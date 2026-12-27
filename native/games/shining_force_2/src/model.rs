// SPDX-License-Identifier: GPL-3.0-only
//! What the pages show of a playthrough, built from its log alone, one event after the other.

use crate::decode::{Area, Member};
use crate::log::{Entry, Event, Gains, Spot};
use crate::mapcopy::Roof;
use crate::ram::MAP_BLOCKS;
use crate::seen::{self, Grid, Rect};
use std::collections::{BTreeMap, BTreeSet};

#[derive(Clone, Debug, PartialEq)]
pub struct LevelUp {
    pub level: i32,
    pub gains: Gains,
    pub at: u64,
}

pub struct Shop {
    pub shop: i32,
    pub map: i32,
    pub items: Vec<i32>,
}

/// A battle fought, or being fought.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Fought {
    pub battle: i32,
    pub started: Option<u64>,
    pub ended: Option<u64>,
    /// As in `Event::BattleEnded`, or "in progress", or "interrupted".
    pub result: String,
    pub rounds: i32,
    /// Those of the player's side who fell, and how many foes did.
    pub fell: BTreeSet<i32>,
    pub beaten: usize,
    pub enemies_seen: BTreeSet<i32>,
    pub level_ups: Vec<(i32, i32)>,
    pub gold: i32,
}

pub struct Map {
    pub seen: Grid,
    pub squares: usize,
    /// The smallest rectangle that holds everything seen.
    pub bounds: Option<Rect>,
    pub last_position: Option<Spot>,
    pub last_at: u64,
}

impl Map {
    fn new() -> Map {
        Map { seen: seen::blank(), squares: 0, bounds: None, last_position: None, last_at: 0 }
    }

    fn count(&mut self) {
        (self.squares, self.bounds) = (0, None);
        for s in seen::marked(&self.seen) {
            let (x, y) = (s as i32 % MAP_BLOCKS, s as i32 / MAP_BLOCKS);
            let b = self.bounds.get_or_insert(Rect { x0: x, y0: y, x1: x, y1: y });
            *b = Rect { x0: b.x0.min(x), y0: b.y0.min(y), x1: b.x1.max(x), y1: b.y1.max(y) };
            self.squares += 1;
        }
    }
}

/// A copy of a map kept beside the log.
#[derive(Clone, Debug, PartialEq)]
pub struct Source {
    pub file: String,
    pub backdrop: i32,
    pub roof: Option<Roof>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct JournalLine {
    pub seq: i64,
    pub map: i32,
    pub battle: Option<i32>,
    /// "dialogue", "system" or "battle".
    pub kind: String,
    pub speaker: Option<i32>,
    pub text: String,
}

struct Session {
    name: String,
    first: u64,
    last: u64,
    first_seq: i64,
    last_seq: i64,
}

/// What the session before this one did.
pub struct Recap {
    pub from: u64,
    pub to: u64,
    pub battles: Vec<(i32, String)>,
    pub joined: Vec<i32>,
    pub levels: Vec<(i32, i32)>,
    pub maps: Vec<i32>,
    pub saves: usize,
    pub lines: usize,
    pub last_lines: Vec<JournalLine>,
}

#[derive(Default)]
pub struct Model {
    pub roster: BTreeMap<i32, Member>,
    joined: BTreeMap<i32, u64>,
    pub growth: BTreeMap<i32, Vec<LevelUp>>,
    pub storage: Vec<i32>,
    pub money: Option<i32>,
    /// In the order they were first looked in.
    pub shops: Vec<Shop>,
    pub battles: Vec<Fought>,
    pub maps: BTreeMap<i32, Map>,
    /// The newest copy of each map, and of each battle's field.
    pub pictures: BTreeMap<i32, Source>,
    pub fields: BTreeMap<i32, Source>,
    pub journal: Vec<JournalLine>,
    /// Names the player gave in an earlier version.
    pub map_labels: BTreeMap<i32, String>,
    pub speaker_labels: BTreeMap<i32, String>,
    /// What is easily missed may be shown.
    pub secrets: bool,
    saves: Vec<u64>,
    /// What was seen of each map when the game was saved in a slot.
    slot_seen: BTreeMap<usize, BTreeMap<i32, Grid>>,
    sessions: Vec<Session>,
}

impl Model {
    /// The battle being fought, if the log says so.
    pub fn open_battle(&mut self) -> Option<&mut Fought> {
        self.battles.last_mut().filter(|b| b.result == "in progress")
    }

    fn begin(&mut self, battle: i32, at: u64) -> &mut Fought {
        // One left open: the program was closed in the middle of it, or another moment was loaded.
        if let Some(open) = self.open_battle() {
            open.result = "interrupted".into();
        }
        self.battles.push(Fought { battle, started: Some(at), result: "in progress".into(), ..Fought::default() });
        self.battles.last_mut().unwrap()
    }

    /// The open battle, if it is this one; else it is open from here on.
    fn in_battle(&mut self, battle: i32, at: u64) -> &mut Fought {
        if self.open_battle().is_some_and(|b| b.battle == battle) {
            return self.battles.last_mut().unwrap();
        }
        self.begin(battle, at)
    }

    fn map(&mut self, map: i32, at: u64) -> &mut Map {
        let m = self.maps.entry(map).or_insert_with(Map::new);
        m.last_at = m.last_at.max(at);
        m
    }

    /// `area_of` gives the part of its map that a battle is fought on.
    pub fn take(&mut self, e: &Entry, area_of: impl Fn(i32) -> Option<Area>) {
        let at = e.t;
        match self.sessions.last_mut() {
            Some(s) if s.name == e.session => (s.last, s.last_seq) = (at, e.seq),
            _ => self.sessions.push(Session { name: e.session.clone(), first: at, last: at, first_seq: e.seq, last_seq: e.seq }),
        }
        match &e.event {
            // Another moment of the same battle carries it on.
            Event::StateJump { .. } => {
                if let Some(open) = self.open_battle().filter(|b| e.at.battle != Some(b.battle)) {
                    open.result = "interrupted".into();
                }
            }
            Event::MapEntered { .. } => {
                self.map(e.at.map, at);
            }
            Event::BattleStarted { battle_index } => {
                self.begin(*battle_index, at);
            }
            Event::BattleEnded { battle_index, result } => {
                let open = self.open_battle().filter(|b| b.battle == *battle_index);
                match open {
                    Some(open) => (open.result, open.ended) = (result.clone(), Some(at)),
                    None => {
                        self.battles.push(Fought { battle: *battle_index, ended: Some(at), result: result.clone(), ..Fought::default() })
                    }
                }
            }
            Event::PartyUpdate { full, members, left } => {
                if *full {
                    self.roster.retain(|i, _| members.iter().any(|m| m.index == *i));
                }
                for m in members.iter().filter(|m| (0..32).contains(&m.index)) {
                    self.joined.entry(m.index).or_insert(at);
                    self.roster.insert(m.index, m.clone());
                }
                self.roster.retain(|i, _| !left.contains(i));
            }
            Event::LevelGained { member, level, gains } => {
                let ups = self.growth.entry(*member).or_default();
                // The same level seen again, after a state from before it, is not a second gain.
                if !ups.iter().any(|u| u.level == *level) {
                    ups.push(LevelUp { level: *level, gains: *gains, at });
                    ups.sort_by_key(|u| u.level);
                }
                if let Some(open) = self.open_battle() {
                    open.level_ups.push((*member, *level));
                }
            }
            Event::StorageUpdate { items } => self.storage.clone_from(items),
            Event::MoneyChanged { delta, money } => {
                self.money = Some(*money);
                if let Some(open) = self.open_battle() {
                    open.gold += delta;
                }
            }
            Event::ShopSeen { shop, items } => match self.shops.iter_mut().find(|s| s.shop == *shop) {
                Some(s) => (s.items, s.map) = (items.clone(), e.at.map),
                None => self.shops.push(Shop { shop: *shop, map: e.at.map, items: items.clone() }),
            },
            Event::MapSeen { squares, position, placed, .. } => {
                let corner = e.at.battle.filter(|_| !placed).and_then(area_of).map_or((0, 0), |a| (a.x, a.y));
                let m = self.map(e.at.map, at);
                for s in seen::decode(squares) {
                    let (x, y) = (s as i32 % MAP_BLOCKS + corner.0, s as i32 / MAP_BLOCKS + corner.1);
                    if x < MAP_BLOCKS && y < MAP_BLOCKS {
                        m.seen[(y * MAP_BLOCKS + x) as usize] = true;
                    }
                }
                m.count();
                if let Some(p) = position {
                    m.last_position = Some(Spot { x: p.x + f64::from(corner.0), y: p.y + f64::from(corner.1) });
                }
            }
            Event::MapPicture { file, backdrop, roof, .. } => {
                let source = Source { file: file.clone(), backdrop: *backdrop, roof: Roof::read(roof) };
                match e.at.battle {
                    Some(battle) => drop(self.fields.insert(battle, source)),
                    // An old copy made in a battle without its number shows the field, not the map.
                    None if e.at.scene.starts_with("battle") => {}
                    None => drop(self.pictures.insert(e.at.map, source)),
                }
                self.maps.entry(e.at.map).or_insert_with(Map::new);
            }
            Event::BattleRound { battle_index, round, .. } => {
                let open = self.in_battle(*battle_index, at);
                open.rounds = open.rounds.max(*round);
            }
            Event::BattleTurn { battle_index, .. } => {
                self.in_battle(*battle_index, at);
            }
            Event::EnemySeen { battle_index, combatant, .. } => {
                self.in_battle(*battle_index, at).enemies_seen.insert(*combatant);
            }
            Event::UnitFell { battle_index, combatant, side, .. } => {
                let open = self.in_battle(*battle_index, at);
                if side == "enemy" {
                    open.beaten += 1;
                } else {
                    open.fell.insert(*combatant);
                }
            }
            Event::TextLine { kind, speaker, text, .. } => self.journal.push(JournalLine {
                seq: e.seq,
                map: e.at.map,
                battle: e.at.battle,
                kind: kind.clone(),
                speaker: *speaker,
                text: text.clone(),
            }),
            Event::LabelSet { what, index, label } => match what.as_str() {
                "secrets" => self.secrets = label == "on",
                "map" => drop(self.map_labels.insert(*index, label.clone())),
                "speaker" => drop(self.speaker_labels.insert(*index, label.clone())),
                _ => {}
            },
            Event::GameSaved { slot } => {
                self.saves.push(at);
                self.slot_seen.insert(*slot, self.maps.iter().map(|(map, m)| (*map, m.seen.clone())).collect());
            }
            // The maps go back to what was seen when that save was made, if this log knows it.
            Event::GameLoaded { slot } => {
                if let Some(kept) = self.slot_seen.get(slot) {
                    for (map, m) in &mut self.maps {
                        m.seen = kept.get(map).cloned().unwrap_or_else(seen::blank);
                        m.count();
                    }
                }
            }
            Event::MemberJoined { .. } | Event::ItemGained { .. } | Event::ItemLost { .. } => {}
        }
    }

    pub fn recap(&self, session: &str) -> Option<Recap> {
        let s = self.sessions.iter().rev().find(|s| s.name != session)?;
        let within = |at: &u64| (s.first..=s.last).contains(at);
        let lines: Vec<&JournalLine> = self.journal.iter().filter(|l| (s.first_seq..=s.last_seq).contains(&l.seq)).collect();
        let fought = self.battles.iter().filter(|b| b.started.as_ref().is_some_and(within));
        let ups = self.growth.iter().flat_map(|(member, ups)| ups.iter().map(move |u| (*member, u)));
        Some(Recap {
            from: s.first,
            to: s.last,
            battles: fought.map(|b| (b.battle, b.result.clone())).collect(),
            joined: self.roster.keys().filter(|i| self.joined.get(i).is_some_and(within)).copied().collect(),
            levels: ups.filter(|(_, u)| within(&u.at)).map(|(member, u)| (member, u.level)).collect(),
            maps: self.maps.iter().filter(|(_, m)| within(&m.last_at)).map(|(map, _)| *map).collect(),
            saves: self.saves.iter().filter(|at| within(at)).count(),
            last_lines: lines[lines.len().saturating_sub(3)..].iter().map(|l| (*l).clone()).collect(),
            lines: lines.len(),
        })
    }
}
