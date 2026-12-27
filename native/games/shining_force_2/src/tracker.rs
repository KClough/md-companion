// SPDX-License-Identifier: GPL-3.0-only
//! Works out what happened from one look at the memory to the next. A break in time is told to it first, and nothing is
//! concluded across one, so that a loaded state never gives an item or loses a battle.

use crate::decode::{decode, flag, shop_list, Member, State};
use crate::log::{Event, Gains, Spot};
use crate::ram::{BATTLE_DONE};
use crate::scene::Scene;
use crate::seen::{view_squares, Rect, Seen, SEEN_SCENES};
use std::collections::{BTreeMap, BTreeSet};

/// Frames between two entries for the members' records when nothing more important happens, and for what was seen.
const PARTY_EVERY: u64 = 600;
const SEEN_EVERY: u64 = 120;
/// Between two looks no further apart than this, in pixels, the camera passed over what lies between.
const NEAR: i32 = 96;

struct Fight {
    battle: i32,
    /// How often the leader had fallen when it began, and whether the leader fell since.
    defeats: i32,
    leader_fell: bool,
    /// The battle had been won before.
    done_before: bool,
}

#[derive(Default)]
pub struct Tracker {
    pub state: Option<State>,
    /// The next look is not a continuation, and why.
    pub jump: Option<&'static str>,
    pub seen: Seen,
    /// The enemies that were on the screen in this battle.
    pub enemies_seen: BTreeSet<i32>,
    /// The round's order, once the game has finished it.
    pub order: Option<Vec<i32>>,
    /// Rounds since the battle began, 0 when it is not known.
    pub round: i32,
    rounds_known: bool,
    fight: Option<Fight>,
    last_shop: (i32, Vec<i32>),
    /// The list seen last, and the one `order` was taken from; none once its round is over.
    candidate: Vec<i32>,
    confirmed: Option<Vec<i32>>,
    last_place: Option<usize>,
    turn_of: Option<i32>,
    logged_party: BTreeMap<i32, Member>,
    party_frame: Option<u64>,
    logged_storage: Vec<i32>,
    seen_frame: Option<u64>,
    last_view: Option<(i32, (i32, i32))>,
    fallen: BTreeSet<i32>,
}

impl Tracker {
    fn begin_fight(&mut self, ram: &[u8], now: &State) {
        self.fight = now.battle.as_ref().map(|b| Fight {
            battle: b.index,
            defeats: now.party.first().map_or(0, |m| m.defeats),
            leader_fell: false,
            done_before: flag(ram, BATTLE_DONE + b.index),
        });
    }

    /// Returns each event with the map it is about.
    pub fn look(&mut self, frame: u64, scene: &Scene, ram: &[u8]) -> Vec<(i32, Event)> {
        let now = decode(ram);
        let mut out = Vec::new();
        let before = self.state.take();
        let continues = before.as_ref().filter(|_| self.jump.is_none());
        match continues {
            None => {
                let reason = if before.is_none() { "first_snapshot" } else { self.jump.unwrap_or("") };
                out.push(Event::StateJump { reason: reason.into() });
                self.begin_fight(ram, &now);
                self.last_shop = Default::default();
            }
            Some(before) => {
                if now.map != before.map {
                    out.push(Event::MapEntered { from: Some(before.map) });
                }
                self.battle(before, &now, ram, &mut out);
                party(before, &now, &mut out);
                if now.money != before.money {
                    out.push(Event::MoneyChanged { delta: now.money - before.money, money: now.money });
                }
                if (scene.kind, scene.detail) == ("shop", "buy list") {
                    let list = shop_list(ram);
                    if !list.1.is_empty() && list != self.last_shop {
                        out.push(Event::ShopSeen { shop: list.0, items: list.1.clone() });
                        self.last_shop = list;
                    }
                }
            }
        }
        self.records(frame, &now, continues.is_none(), &mut out);
        let mut out: Vec<_> = out.into_iter().map(|e| (now.map, e)).collect();
        self.squares(frame, scene, continues, &now, &mut out);
        let mut more = Vec::new();
        self.rounds(scene, continues, &now, out.iter().any(|e| matches!(e.1, Event::BattleStarted { .. })), &mut more);
        out.extend(more.into_iter().map(|e| (now.map, e)));
        self.jump = None;
        self.state = Some(now);
        out
    }

    fn battle(&mut self, before: &State, now: &State, ram: &[u8], out: &mut Vec<Event>) {
        let was = before.battle.as_ref().map(|b| b.index);
        match &now.battle {
            Some(b) => {
                if was != Some(b.index) {
                    out.push(Event::BattleStarted { battle_index: b.index });
                    self.begin_fight(ram, now);
                }
                if let Some(fight) = &mut self.fight {
                    fight.leader_fell |= b.unit(0).is_some_and(|u| u.hp == 0);
                }
            }
            None => {
                let Some(battle) = was else { return };
                // The game marks a battle as won a little before it ends, and counts the leader's falls. Neither: the
                // player left.
                let result = match self.fight.take().filter(|f| f.battle == battle) {
                    None => "unknown",
                    Some(f) if flag(ram, BATTLE_DONE + battle) && !f.done_before => "won",
                    Some(f) if f.leader_fell || now.party.first().map_or(0, |m| m.defeats) > f.defeats => "lost",
                    Some(_) => "retreated",
                };
                out.push(Event::BattleEnded { battle_index: battle, result: result.into() });
            }
        }
    }

    /// The members' records and the Caravan as they stand.
    fn records(&mut self, frame: u64, now: &State, jumped: bool, out: &mut Vec<Event>) {
        let urgent = jumped || out.iter().any(|e| !matches!(e, Event::MoneyChanged { .. } | Event::ShopSeen { .. }));
        if urgent || self.party_frame.is_none_or(|f| frame >= f + PARTY_EVERY) {
            let members: Vec<Member> =
                now.party.iter().filter(|m| jumped || self.logged_party.get(&m.index) != Some(m)).cloned().collect();
            let gone = |i: &&i32| !now.party.iter().any(|m| m.index == **i);
            let left: Vec<i32> = if jumped { Vec::new() } else { self.logged_party.keys().filter(gone).copied().collect() };
            if jumped || !members.is_empty() || !left.is_empty() {
                self.logged_party = now.party.iter().map(|m| (m.index, m.clone())).collect();
                self.party_frame = Some(frame);
                out.push(Event::PartyUpdate { full: jumped, members, left });
            }
        }
        if now.storage != self.logged_storage || jumped && !now.storage.is_empty() {
            self.logged_storage.clone_from(&now.storage);
            out.push(Event::StorageUpdate { items: now.storage.clone() });
        }
    }

    /// The squares of the map that the screen showed.
    fn squares(&mut self, frame: u64, scene: &Scene, before: Option<&State>, now: &State, out: &mut Vec<(i32, Event)>) {
        let shows = SEEN_SCENES.contains(&scene.kind) && (scene.kind != "battle-map" || now.battle.is_some());
        let last = self.last_view.take().filter(|_| shows && before.is_some());
        let area = now.battle.as_ref().map(|b| b.area);
        if shows {
            let (x, y) = now.camera;
            let near = |&(map, (lx, ly)): &(i32, (i32, i32))| map == now.map && (lx - x).abs() <= NEAR && (ly - y).abs() <= NEAR;
            if let Some(r) = view_squares((x, y), last.filter(near).map_or((x, y), |l| l.1)) {
                // In a battle the screen counts from the battlefield's corner.
                let on_map = area.map_or(r, |a| Rect {
                    x0: a.x + r.x0,
                    y0: a.y + r.y0,
                    x1: a.x + r.x1.min(a.width - 1),
                    y1: a.y + r.y1.min(a.height - 1),
                });
                self.seen.mark(now.map, on_map);
            }
            self.last_view = Some((now.map, now.camera));
        }
        if before.is_some_and(|b| b.map != now.map) || self.seen_frame.is_none_or(|f| frame >= f + SEEN_EVERY) {
            self.seen_frame = Some(frame);
            let quarter = |at: f64, corner: i32| (at * 4.0 + 0.5).floor() / 4.0 + f64::from(corner);
            let corner = area.map_or((0, 0), |a| (a.x, a.y));
            let position = now.position.map(|p| Spot { x: quarter(p.x, corner.0), y: quarter(p.y, corner.1) });
            for new in self.seen.take_new() {
                let position = position.filter(|_| new.map == now.map);
                out.push((new.map, Event::MapSeen { squares: new.squares, count: new.count, position, placed: true }));
            }
        }
    }

    /// The enemies seen, the rounds, the turns and the falls of a battle.
    fn rounds(&mut self, scene: &Scene, before: Option<&State>, now: &State, started: bool, out: &mut Vec<Event>) {
        self.rounds_known &= before.is_some();
        if started {
            self.rounds_known = true;
            self.enemies_seen.clear();
            self.fallen.clear();
            (self.round, self.order, self.confirmed, self.turn_of) = (0, None, None, None);
        }
        let Some(b) = &now.battle else {
            (self.order, self.turn_of, self.last_place) = (None, None, None);
            self.candidate.clear();
            return;
        };
        let battle_index = b.index;
        if scene.kind == "battle-map" {
            for u in b.units.iter().filter(|u| u.is_enemy() && u.on_screen) {
                if self.enemies_seen.insert(u.combatant) {
                    out.push(Event::EnemySeen { battle_index, combatant: u.combatant, kind: u.kind, x: u.x, y: u.y });
                }
            }
        }
        // The game makes the list in two steps a frame apart, so it counts once two looks agree. Before the first round it
        // holds what the last battle left, or the same unit many times.
        let place = b.turn.map(|t| t.0);
        let units: BTreeSet<i32> = b.order.iter().copied().collect();
        let real = !b.order.is_empty() && units.len() == b.order.len() && units.iter().all(|c| b.unit(*c).is_some());
        // The round is over when the place runs past the list or is back at the start.
        if self.order.is_some() && (place.is_none() || place == Some(0) && self.last_place.is_some_and(|p| p > 0)) {
            self.confirmed = None;
        }
        self.last_place = place;
        let begins = place == Some(0) || self.order.is_none();
        if real && begins && b.order == self.candidate && self.confirmed.as_ref() != Some(&b.order) {
            self.confirmed = Some(b.order.clone());
            self.order = Some(b.order.clone());
            self.round = if self.rounds_known { self.round + 1 } else { 0 };
            self.turn_of = None;
            out.push(Event::BattleRound { battle_index, round: self.round, order: b.order.clone() });
        }
        self.candidate.clone_from(&b.order);
        if let Some((_, combatant)) = b.turn.filter(|_| self.confirmed.as_ref() == Some(&b.order)) {
            if self.turn_of.replace(combatant) != Some(combatant) {
                out.push(Event::BattleTurn { battle_index, round: self.round, combatant });
            }
        }
        let fell = |u: &crate::decode::Unit| Event::UnitFell { battle_index, combatant: u.combatant, side: u.side.into(), kind: u.kind };
        // Hit points at 0, or gone from the field while the battle goes on.
        for u in before.and_then(|s| s.battle.as_ref()).filter(|was| was.index == b.index).iter().flat_map(|was| &was.units) {
            if b.unit(u.combatant).is_none() && self.fallen.insert(u.combatant) {
                out.push(fell(u));
            }
        }
        for u in &b.units {
            if u.hp > 0 {
                self.fallen.remove(&u.combatant);
            } else if self.fallen.insert(u.combatant) && before.is_some() {
                out.push(fell(u));
            }
        }
    }
}

/// Who joined, rose a level, or got or lost an item.
fn party(before: &State, now: &State, out: &mut Vec<Event>) {
    for m in &now.party {
        let member = m.index;
        let Some(was) = before.party.iter().find(|b| b.index == member) else {
            out.push(Event::MemberJoined { member });
            continue;
        };
        if m.level > was.level {
            let gains = Gains {
                hp: m.hp_max - was.hp_max,
                mp: m.mp_max - was.mp_max,
                attack: m.base.attack - was.base.attack,
                defence: m.base.defence - was.base.defence,
                agility: m.base.agility - was.base.agility,
            };
            out.push(Event::LevelGained { member, level: m.level, gains });
        }
        let more = |a: &Member, b: &Member| {
            let mut left: Vec<i32> = b.items.iter().map(|i| i.index).collect();
            let mut extra = Vec::new();
            for i in &a.items {
                match left.iter().position(|&l| l == i.index) {
                    Some(at) => drop(left.remove(at)),
                    None => extra.push(i.index),
                }
            }
            extra
        };
        out.extend(more(m, was).into_iter().map(|item| Event::ItemGained { member, item }));
        out.extend(more(was, m).into_iter().map(|item| Event::ItemLost { member, item }));
    }
}
