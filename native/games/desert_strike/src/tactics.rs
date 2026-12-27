// SPDX-License-Identifier: GPL-3.0-only
//! What the games' tables say that their screens never do: how many shots each weapon needs for each enemy and what its
//! shots take off the player, the danger zones, how long the fuel lasts and how far the next drum is, what each mission
//! counts, what loses the campaign, the co-pilots' figures, and the campaign's code. Where the games differ is in
//! `TacticsFacts`.
//!
//! The record of a kind: +4 armour, +6 its class, +$E its side (bit 4 the enemy's), +$1E, +$22 and +$26 its weapons. A
//! weapon's type: +4 ticks between shots, +6 rounds, +8 damage, +$A 0 for a mine, +$22 its name.

use crate::facts::Strike;
use crate::level::{in_ram, in_rom};
use crate::map::tenths;
use crate::objects::{entry_of, map_list, structures, text, things, MapEntry, Structure, Thing};
use crate::status::StatusView;
use crate::words::{capital, plain_name};
use shared::Bytes;
use std::collections::HashMap;

/// World pixels to a square of the danger maps.
const ZONE: i32 = 512;

/// Shots against one enemy: a number for each of the player's weapons, and the weapon to use, -1 for none.
#[derive(Clone, PartialEq)]
pub struct Shots {
    pub needs: Vec<i32>,
    pub best: i32,
}
say::fields!(Shots { needs, best });

#[derive(Clone, PartialEq)]
pub struct Foe {
    pub kind: i32,
    pub name: String,
    pub left: i32,
    pub armour: i32,
    /// What one of its shots takes.
    pub hit: i32,
    pub normal: Shots,
    pub zone: Shots,
}
say::fields!(Foe { kind, name, left, armour, hit, normal, zone });

impl Foe {
    /// The same in a danger zone or outside: a strong shot takes double there.
    pub fn hit_in(&self, zone: bool) -> i32 {
        hit(self.hit, zone)
    }
}

fn hit(damage: i32, zone: bool) -> i32 {
    if zone && damage >= 20 { damage * 2 } else { damage }
}

/// The nearest enemy.
#[derive(Clone, PartialEq)]
pub struct Near {
    pub kind: i32,
    pub name: String,
    pub armour: i32,
    pub hit: i32,
    pub zone: bool,
    pub shots: Shots,
    /// How many of its hits the player can still take.
    pub last: i32,
}
say::fields!(Near { kind, name, armour, hit, zone, shots, last });

#[derive(Clone, PartialEq)]
pub struct Goal {
    pub mission: i32,
    pub name: String,
    pub done: bool,
    /// The mission the game wants done before it shows this one, 0 for none.
    pub waits: i32,
    /// The one to do now.
    pub first: bool,
    pub needs: String,
    pub why: String,
    /// What it counts, in tenths of a map square.
    pub at: Vec<[i32; 2]>,
}
say::fields!(Goal { mission, name, done, waits, first, needs, why, at });

#[derive(Clone, PartialEq)]
pub struct Way {
    /// In world pixels.
    pub x: i32,
    pub y: i32,
    pub seconds: i32,
}
say::fields!(Way { x, y, seconds });

#[derive(Clone, PartialEq)]
pub struct Weapon {
    pub name: String,
    pub rounds: i32,
    /// Its rounds are not used up.
    pub free: bool,
}
say::fields!(Weapon { name, rounds, free });

#[derive(Clone, PartialEq)]
pub struct CopilotStats {
    pub name: String,
    /// How far off he fires, and how near the winch must be, in pixels up or down the picture.
    pub reach: i32,
    pub winch: i32,
    /// How many times as fast he reloads.
    pub rate: Option<i32>,
    pub missing: bool,
    pub chosen: bool,
}
say::fields!(CopilotStats { name, reach, winch, rate, missing, chosen });

#[derive(Clone, PartialEq)]
pub struct Vehicle {
    pub name: String,
    pub armour: i32,
    pub seats: i32,
    pub weapons: String,
    pub burns: bool,
    pub now: bool,
}
say::fields!(Vehicle { name, armour, seats, weapons, burns, now });

/// A campaign, from 1, and the code that starts it.
#[derive(Clone, Debug, PartialEq)]
pub struct Code {
    pub campaign: i32,
    pub letters: String,
}
say::fields!(Code { campaign, letters });

#[derive(Clone, Default, PartialEq)]
pub struct Tactics {
    pub on: bool,
    pub weapons: Vec<Weapon>,
    pub foes: Vec<Foe>,
    pub near: Option<Near>,
    /// Squares of 512 pixels that are danger zones now.
    pub zones: Vec<[i32; 2]>,
    /// What to shoot to be rid of them, and where it is, in tenths of a map square.
    pub zone_keys: Vec<String>,
    pub zone_at: Vec<[i32; 2]>,
    /// The least the fuel lasts, in seconds; -1 where the vehicle burns none.
    pub fuel_for: i32,
    pub fuel: Option<Way>,
    pub landing: Option<Way>,
    /// 1: go for fuel soon. 2: now.
    pub fuel_low: i32,
    pub load: i32,
    /// People on board at most, and the armour each one landed mends.
    pub seats: i32,
    pub mend: i32,
    pub goals: Vec<Goal>,
    pub losses: Vec<String>,
    /// What must not be shot, in tenths of a map square.
    pub keep: Vec<[i32; 2]>,
    pub copilots: Vec<CopilotStats>,
    pub vehicles: Vec<Vehicle>,
    /// The campaign's code, when memory holds a true one.
    pub code: Option<Code>,
}
say::fields!(Tactics {
    on, weapons, foes, near, zones, zone_keys, zone_at, fuel_for, fuel, landing, fuel_low, load, seats, mend, goals, losses, keep, copilots,
    vehicles, code
});

pub struct Gun {
    pub name: String,
    pub damage: i32,
    pub rounds: i32,
    /// Laid on the ground, not fired.
    pub mine: bool,
}

/// One of the things the player can fly or drive.
pub struct Craft {
    /// The word at `TacticsFacts::craft_at` while it is used.
    pub code: i32,
    pub name: String,
    pub armour: i32,
    pub seats: i32,
    pub guns: Vec<Gun>,
    /// Burns no fuel and uses up no rounds.
    pub free: bool,
}

/// What happens when an item is destroyed or picked up.
#[derive(Default)]
pub struct Effect {
    pub pickup: bool,
    /// It counts for this mission, so many.
    pub mission: Option<(i32, i32)>,
    /// The squares of the danger maps it takes one off.
    pub ends: Vec<i32>,
}

/// RAM places are offsets into work RAM.
pub struct TacticsFacts {
    /// Object: the longs to its three weapons, and their names where a weapon's type has none.
    pub weapons: [i32; 3],
    pub gun_names: Option<[&'static str; 3]>,
    /// A weapon's record: the byte whose bit 4 says that its rounds are not used up.
    pub free_at: Option<i32>,
    /// The clock, a long, a tick a frame: 2 of fuel are taken when it passes a multiple of 256.
    pub clock: i32,
    /// The byte and the bit that say the vehicle burns fuel. None: always.
    pub burns: Option<(i32, i32)>,
    /// Pixels a tick at a cruise, up and down counted double: a little under what was measured.
    pub speed: f64,
    /// The two longs to the danger maps, a byte a square, and the word with a row's length.
    pub zone_maps: [i32; 2],
    pub zone_row: i32,
    /// ROM: a long for each campaign to what loses it; RAM: how many of each are left to lose.
    pub losses: i32,
    pub losses_left: i32,
    /// How far off an enemy still counts as near, by `far`, the game's distance.
    pub near_by: f64,
    pub far: fn(dx: f64, dy: f64) -> f64,
    /// The name of a class in a campaign, from 0; empty for none.
    pub class_name: fn(rom: &[u8], class: i32, campaign: i32) -> String,
    /// Names for enemy kinds that no map list has, and for records of things and of buildings that the classes leave out.
    pub kind_names: &'static [(i32, &'static str)],
    pub own_names: &'static [(i32, &'static str)],
    /// The mission to do first is an open one that ends a danger zone; else the lowest number that is open.
    pub zones_first: bool,
    /// Puts a name as it should read.
    pub properly: fn(&str) -> String,
    /// What a thing or a building still in play does; the last number is the length of a row of the danger maps.
    pub thing_effects: fn(rom: &[u8], ram: &[u8], t: &Thing, row: i32) -> Vec<Effect>,
    pub structure_effects: fn(rom: &[u8], ram: &[u8], s: &Structure, row: i32) -> Vec<Effect>,
    pub is_fuel: fn(&Thing) -> bool,
    /// It is landed at, not winched up.
    pub is_landing: fn(&Thing) -> bool,
    /// The word with the armour a person landed mends.
    pub mend: i32,
    pub copilots: fn(rom: &[u8]) -> Vec<CopilotStats>,
    /// The byte with the co-pilot chosen; the next has a bit for each one missing.
    pub crew: i32,
    pub crafts: fn(rom: &[u8]) -> Vec<Craft>,
    /// The word that says which vehicle is used. None: there is one.
    pub craft_at: Option<i32>,
    /// Where the campaign's code is, and which campaign a true one is for, 0 for none.
    pub code_at: i32,
    pub code_length: usize,
    pub code_of: fn(rom: &[u8], letters: &str) -> i32,
}

fn gun(rom: &[u8], kind: i32, properly: fn(&str) -> String) -> Option<Gun> {
    in_rom(rom, kind, 0x24).then(|| Gun {
        name: properly(&plain_name(&text(rom, kind + 0x22, 12))),
        damage: rom.s16(kind + 8),
        rounds: rom.u16(kind + 6),
        mine: rom.u16(kind + 0xa) == 0,
    })
}

/// The weapons the record of a kind names.
pub fn guns_of(rom: &[u8], kind: i32, properly: fn(&str) -> String) -> Vec<Gun> {
    let long = |at: i32| Some(at).filter(|&at| in_rom(rom, at, 4)).map(|at| rom.address(at));
    let of = |at: i32| gun(rom, long(long(kind + at)?)?, properly);
    [0x1e, 0x22, 0x26].into_iter().filter_map(of).collect()
}

/// How many shots each weapon needs and the one to use: the first that does it in four or fewer, else the one that needs
/// fewest. A weapon without the rounds for it is passed over, and a mine, which must be driven over, is never the choice.
/// In a danger zone a shot takes a quarter; when it needs more than 50, the zone should go first.
fn shots(armour: i32, guns: &[Gun], weapons: &[Weapon], zone: bool) -> Shots {
    let bite = |damage: i32| if zone { damage >> 2 } else { damage }.max(1);
    let needs: Vec<i32> = guns.iter().map(|g| (armour + bite(g.damage) - 1) / bite(g.damage)).collect();
    let can = |&i: &usize| !guns[i].mine && (weapons[i].free || weapons[i].rounds >= needs[i]);
    let can: Vec<usize> = (0..needs.len()).filter(can).collect();
    let few = can.iter().copied().find(|&i| needs[i] <= 4);
    let best = few.or(can.into_iter().min_by_key(|&i| needs[i])).filter(|&i| !zone || needs[i] <= 50);
    Shots { best: best.map_or(-1, |i| i as i32), needs }
}

/// The squares the record of a danger zone covers: its width and height less one, the first square, and what to skip after
/// a row.
pub fn zone_squares(rom: &[u8], at: i32) -> Vec<i32> {
    let (wide, high) = (rom.u16(at).min(31) + 1, rom.u16(at + 2).min(31) + 1);
    let (first, row) = (rom.address(at + 4), wide + rom.address(at + 8));
    (0..high).flat_map(|y| (0..wide).map(move |x| first + y * row + x)).collect()
}

/// "Attack van x5, HARV": names with how many of each, in the order met.
fn counted<'a>(names: impl Iterator<Item = &'a str>) -> Vec<String> {
    let mut all: Vec<(&str, i32)> = Vec::new();
    for name in names {
        match all.iter_mut().find(|a| a.0 == name) {
            Some(one) => one.1 += 1,
            None => all.push((name, 1)),
        }
    }
    all.into_iter().map(|(name, many)| if many > 1 { format!("{name} x{many}") } else { name.into() }).collect()
}

struct Item {
    name: String,
    x: i32,
    y: i32,
    class: i32,
    effects: Vec<Effect>,
    /// In a building still, or yet to come.
    hidden: bool,
    land: bool,
}

impl Item {
    fn at(&self) -> [i32; 2] {
        [tenths(self.x), tenths(self.y)]
    }

    /// How many it counts for a mission, and whether by being picked up.
    fn counts(&self, mission: i32) -> Option<(i32, bool)> {
        let mut own = self.effects.iter().filter_map(|e| Some((e.mission?, e.pickup))).filter(|((number, add), _)| *number == mission && *add > 0);
        let ((_, add), pickup) = own.next()?;
        Some((add, pickup || own.any(|(_, pickup)| pickup)))
    }
}

/// Reads one cartridge's tables, for one look at work RAM after the other.
pub struct Reader {
    strike: &'static Strike,
    facts: &'static TacticsFacts,
    crafts: Vec<Craft>,
    crew: Vec<CopilotStats>,
    lists: Vec<Vec<MapEntry>>,
    /// The name of a kind from the map list of a campaign that has it.
    kinds: HashMap<i32, String>,
    classes: HashMap<(i32, i32), String>,
}

/// What a name is looked up in, apart from the names of classes, which are kept as they are met.
struct Names<'a> {
    rom: &'a [u8],
    facts: &'static TacticsFacts,
    campaign: i32,
    classes: &'a mut HashMap<(i32, i32), String>,
}

impl Names<'_> {
    fn own(&self, record: i32) -> Option<String> {
        self.facts.own_names.iter().find(|n| n.0 == record).map(|n| n.1.into())
    }

    fn class(&mut self, class: i32) -> String {
        let known = self.classes.entry((class, self.campaign));
        known.or_insert_with(|| (self.facts.class_name)(self.rom, class, self.campaign)).clone()
    }
}

impl Reader {
    pub fn new(rom: &[u8], strike: &'static Strike, facts: &'static TacticsFacts) -> Reader {
        let campaigns = strike.level.campaigns;
        let shown = |mut e: MapEntry| {
            e.name = (facts.properly)(&plain_name(&e.name));
            e
        };
        let list = |campaign| map_list(rom, &strike.objects, campaigns, campaign).into_iter().map(shown).collect();
        let lists: Vec<Vec<MapEntry>> = (0..campaigns).map(list).collect();
        let mut kinds: HashMap<i32, String> = facts.kind_names.iter().map(|&(kind, name)| (kind, name.into())).collect();
        for e in lists.iter().flatten().filter(|e| e.mission == 0 && e.kind != 0) {
            kinds.entry(e.kind).or_insert_with(|| e.name.clone());
        }
        Reader { strike, facts, crafts: (facts.crafts)(rom), crew: (facts.copilots)(rom), lists, kinds, classes: HashMap::new() }
    }

    pub fn read(&mut self, rom: &[u8], ram: &[u8], status: &StatusView) -> Tactics {
        let (strike, facts) = (self.strike, self.facts);
        let (objects, records) = (&strike.objects, &strike.objects.records);
        let (chosen, missing) = (ram.u8(facts.crew), ram.u8(facts.crew + 1));
        let person = |(i, c): (i32, &CopilotStats)| CopilotStats { missing: missing >> i & 1 != 0, chosen: i == chosen, ..c.clone() };
        let own = in_ram(ram.u32(strike.helicopter.pointer)).filter(|&at| status.on && at != 0);
        let code = if own.is_none() { -1 } else { facts.craft_at.map_or(0, |at| ram.u16(at)) };
        let vehicle = |v: &Craft| {
            let gun = |g: &Gun| {
                let rounds = if v.free || g.rounds >= 1000 { String::new() } else { format!(" x{}", g.rounds) };
                format!("{} {}{rounds}", g.name, g.damage)
            };
            Vehicle {
                name: v.name.clone(),
                armour: v.armour,
                seats: v.seats,
                weapons: v.guns.iter().map(gun).collect::<Vec<_>>().join(", "),
                burns: !v.free,
                now: v.code == code,
            }
        };
        let mut out = Tactics {
            copilots: (0..).zip(&self.crew).map(person).collect(),
            vehicles: self.crafts.iter().map(vehicle).collect(),
            fuel_for: -1,
            ..Tactics::default()
        };
        let Some(own) = own else { return out };
        out.on = true;

        let position = |object: i32| in_ram(ram.u32(object + strike.helicopter.record)).map(|at| (ram.s16(at), ram.s16(at + 4)));
        let (x, y) = position(own).unwrap_or_default();
        let campaign = ram.u16(strike.level.campaign);
        let none = Vec::new();
        let list = self.lists.get(campaign as usize).unwrap_or(&none);
        let mut names = Names { rom, facts, campaign, classes: &mut self.classes };
        let mut guns = Vec::new();
        for (i, at) in facts.weapons.into_iter().enumerate() {
            let Some(at) = in_ram(ram.u32(own + at)) else { continue };
            let Some(gun) = gun(rom, ram.address(at), facts.properly) else { continue };
            let name = facts.gun_names.map_or(gun.name.clone(), |names| names[i].into());
            let free = facts.free_at.is_some_and(|free| ram.u8(at + free) & 0x10 != 0);
            out.weapons.push(Weapon { name, rounds: ram.u16(at + 0x12), free });
            guns.push(gun);
        }

        // Both danger maps together.
        let wide = ram.u16(facts.zone_row);
        let header = ram.address(strike.pause.score.header);
        let high = if in_rom(rom, header, 8) { rom.u16(header + 4) } else { 0 };
        let maps = facts.zone_maps.map(|at| ram.address(at) & 0xffff);
        let danger = |cell: i32| maps.iter().any(|&map| map != 0 && ram.u8(map + cell) != 0);
        if (1..32).contains(&wide) && high < 32 {
            let squares = (0..high).flat_map(|y| (0..wide).map(move |x| [x, y]));
            out.zones = squares.filter(|[x, y]| danger(y * wide + x)).collect();
        }
        let zones = out.zones.clone();
        let in_zone = |x: i32, y: i32| zones.contains(&[x.div_euclid(ZONE), y.div_euclid(ZONE)]);

        let all = things(ram, rom, objects);
        let place = |t: &Thing| t.object.and_then(position).or(t.moved).unwrap_or((t.x, t.y));
        let mut things = Vec::with_capacity(all.len());
        for t in &all {
            let line = entry_of(list, t).map(|n| &list[n]).filter(|e| e.mission == 0).map(|e| e.name.clone());
            let named = names.own(t.record).or(line).or_else(|| self.kinds.get(&t.kind).cloned());
            let name = named.unwrap_or_else(|| names.class(rom.s16(t.record + 6)));
            let person = objects.people_types.contains(&t.pickup);
            let name = if !name.is_empty() { name } else { if person { "Person" } else { "Target" }.into() };
            things.push((t, name, place(t)));
        }

        let mut nearest = f64::INFINITY;
        for (t, name, (px, py)) in &things {
            if rom.u8(t.record + 0xe) & 0x10 == 0 || !(1..10000).contains(&t.armour) {
                continue;
            }
            let Some(gun) = guns_of(rom, t.record, facts.properly).into_iter().next() else { continue };
            let armour = rom.u16(t.record + 4);
            // Kinds that differ only in how they move are one line.
            let same = out.foes.iter().position(|f| f.name == *name && f.armour == armour && f.hit == gun.damage);
            let n = same.unwrap_or_else(|| {
                let [normal, zone] = [false, true].map(|zone| shots(armour, &guns, &out.weapons, zone));
                out.foes.push(Foe { kind: t.record, name: name.clone(), left: 0, armour, hit: gun.damage, normal, zone });
                out.foes.len() - 1
            });
            out.foes[n].left += 1;
            let far = (facts.far)(f64::from((px - x).abs()), f64::from((py - y).abs()));
            if far < nearest && far <= facts.near_by && t.wakes {
                nearest = far;
                let zone = in_zone(*px, *py);
                let hit = hit(gun.damage, zone);
                out.near = Some(Near {
                    kind: out.foes[n].kind,
                    name: name.clone(),
                    armour: t.armour,
                    hit,
                    zone,
                    shots: shots(t.armour, &guns, &out.weapons, zone),
                    last: (status.armour + hit - 1) / hit.max(1),
                });
            }
        }
        out.foes.sort_by_key(|f| (-f.hit, -f.armour));

        // The way there at a cruise.
        let way = |from: &mut dyn Iterator<Item = (i32, i32)>| {
            let seconds = |(px, py): (i32, i32)| (f64::from(px - x).hypot(f64::from(2 * (py - y))) / facts.speed / 60.0).ceil() as i32;
            from.map(|at| Way { x: at.0, y: at.1, seconds: seconds(at) }).min_by_key(|way| way.seconds)
        };
        let burns = facts.burns.is_none_or(|(at, bit)| ram.u8(at) & bit != 0);
        let steps = (status.fuel + 1) / 2;
        if burns {
            out.fuel_for = if steps > 0 { (steps * 256 - ram.u8(facts.clock + 3)) / 60 } else { 0 };
            let drums = things.iter().filter(|(t, ..)| (facts.is_fuel)(t) && t.armour > 0 && !t.taken && t.wakes);
            out.fuel = way(&mut drums.map(|t| t.2));
            out.fuel_low = match out.fuel_for - out.fuel.as_ref().map_or(0, |f| f.seconds) {
                ..20 => 2,
                ..50 => 1,
                _ => 0,
            };
        }
        out.landing = way(&mut things.iter().filter(|(t, ..)| t.kind != 0 && objects.kinds.landing.contains(&t.kind)).map(|t| t.2));

        // All that still does something when it is shot or picked up.
        let mut items: Vec<Item> = Vec::with_capacity(things.len());
        for (t, name, (x, y)) in things {
            let effects = (facts.thing_effects)(rom, ram, t, wide);
            items.push(Item { name, x, y, class: rom.s16(t.record + 6), effects, hidden: !t.wakes, land: (facts.is_landing)(t) });
        }
        for s in structures(ram, rom, objects).iter().filter(|s| !s.destroyed) {
            let kind = rom.address(ram.address(s.at + records.first) + records.type_at);
            let class = if in_rom(rom, kind, 14) { rom.u16(kind + 0xc) } else { 0 };
            let name = names.own(kind).unwrap_or_else(|| names.class(class));
            let name = if name.is_empty() { "Building".into() } else { name };
            items.push(Item { name, x: s.x, y: s.y, class, effects: (facts.structure_effects)(rom, ram, s, wide), hidden: false, land: false });
        }
        let makers: Vec<&Item> = items.iter().filter(|i| i.effects.iter().any(|e| e.ends.iter().any(|&cell| danger(cell)))).collect();
        let ends_zone = |mission: i32| makers.iter().any(|i| i.effects.iter().any(|e| e.mission.is_some_and(|m| m.0 == mission)));
        out.zone_keys = counted(makers.iter().map(|i| &i.name[..]));
        out.zone_at = makers.iter().map(|i| i.at()).collect();

        let word = |mission: i32| ram.s16(objects.progress + (mission - 1) * 2);
        let done = |mission: i32| mission < 1 || word(mission) >= 0;
        for e in list.iter().filter(|e| (1..=8).contains(&e.mission)) {
            let finished = done(e.mission);
            // What is shot, what is picked up, where to land.
            let mut parts: [Vec<(&Item, i32)>; 3] = Default::default();
            for i in &items {
                if let Some((add, pickup)) = i.counts(e.mission) {
                    parts[if !pickup { 0 } else { 1 + i.land as usize }].push((i, add));
                }
            }
            let mut needs = Vec::new();
            for (what, part) in ["Shoot", "Pick up", "Land at"].into_iter().zip(&parts).filter(|(_, part)| !part.is_empty()) {
                needs.push(format!("{what} {}", counted(part.iter().map(|(i, _)| &i.name[..])).join(", ")));
            }
            let all = parts.concat();
            // Where each counts the same and there are more than it takes, how many of them do.
            let each = all.first().map(|a| a.1).filter(|&add| all.iter().all(|a| a.1 == add));
            let enough = each.map_or(0, |add| (-word(e.mission) + add - 1).max(0) / add);
            if (1..all.len() as i32).contains(&enough) {
                needs.push(format!("Any {enough} will do"));
            }
            // A few entries name themselves or a later mission: the game's map never shows them, but they can be done.
            let waits = if e.after < e.mission && !done(e.after) { e.after } else { 0 };
            let hot = all.iter().filter(|(i, _)| in_zone(i.x, i.y)).count();
            let mut why = Vec::new();
            if waits != 0 {
                why.push(format!("Comes after mission {waits}"));
            }
            if ends_zone(e.mission) {
                why.push("Ends a danger zone".into());
            } else if hot > 0 {
                let which = if hot < all.len() { hot.to_string() } else { if hot > 1 { "All" } else { "It is" }.into() };
                why.push(format!("{which} in a danger zone"));
            }
            if !all.is_empty() && all.iter().all(|(i, _)| i.hidden) {
                why.push("Still in a building or yet to come".into());
            }
            let when_open = |words: Vec<String>| if finished { String::new() } else { words.join(". ") };
            out.goals.push(Goal {
                mission: e.mission,
                name: e.name.clone(),
                done: finished,
                waits,
                first: false,
                needs: when_open(needs),
                why: when_open(why),
                at: if finished { Vec::new() } else { all.iter().map(|(i, _)| i.at()).collect() },
            });
        }
        let open = |g: &Goal| !g.done && g.waits == 0;
        let zone_first = out.goals.iter().position(|g| facts.zones_first && open(g) && ends_zone(g.mission));
        let first = zone_first.or_else(|| out.goals.iter().position(open)).or_else(|| out.goals.iter().position(|g| !g.done));
        if let Some(first) = first {
            out.goals[first].first = true;
        }

        let book = rom.address(facts.losses + campaign * 4);
        let mut not_to_shoot = Vec::new();
        if campaign < strike.level.campaigns && in_rom(rom, book, 4) {
            for e in (0..=rom.u16(book).min(23)).map(|i| rom.address(book + 2 + i * 4)) {
                if !in_rom(rom, e, 0x1a) || rom.u32(e + 0x12) != 0 || rom.u32(e + 0x16) == 0 {
                    continue;
                }
                let (class, allowed, how) = (rom.u16(e), ram.u8(facts.losses_left + rom.u8(e + 3)), rom.u8(e + 4));
                if !(1..10).contains(&allowed) {
                    continue;
                }
                if how == 1 {
                    not_to_shoot.push(class);
                }
                let name = names.class(class);
                let line = match how {
                    3 if name.ends_with('s') => format!("{name} lost x{allowed}"),
                    3 => format!("{name} gets away"),
                    _ if allowed > 1 => format!("{name} x{allowed}"),
                    _ => name,
                };
                let line = capital(&line);
                if !out.losses.contains(&line) {
                    out.losses.push(line);
                }
            }
        }
        out.keep = items.iter().filter(|i| not_to_shoot.contains(&i.class)).map(|i| i.at()).collect();

        out.load = status.load;
        out.seats = self.crafts.iter().find(|v| v.code == code).map_or(0, |v| v.seats);
        out.mend = ram.u16(facts.mend);
        let letters = text(ram, facts.code_at, facts.code_length + 1);
        let campaign_of = (facts.code_of)(rom, &letters);
        out.code = (campaign_of > 0 && (1..=2).contains(&(campaign_of - campaign))).then_some(Code { campaign: campaign_of, letters });
        out
    }
}
