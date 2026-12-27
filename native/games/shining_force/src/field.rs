// SPDX-License-Identifier: GPL-3.0-only
//! A battle: who acts, what a blow or a spell would do, and where each side can go and strike. Each sum follows the game's
//! own routine, named as in the disassembly.

use crate::facts::ways_out;
use crate::ground::{is_field, CHAPTER, EXPANDED, FIELD_HEIGHT, FIELD_WIDTH, NOBODY, UNIT, UNITS};
use crate::story::{leaders_of, objective};
use crate::tables::{self, class_byte, class_resists, effect, ground_kind, item_byte, item_kind, land_effect, move_cost, reach, Reach, Tables, NONE, WEAPON};
use crate::units::{self, Combatant, FOE, FOES, FORCE, RECORD};
use shared::Bytes;

/// The battle's cursor: at the start of a turn the unit whose turn it is.
pub const CURSOR: i32 = 0x9c4a;
/// The slot that acts, and the one whose way or aim is on screen.
const ACTING: i32 = 0xb53b;
const PROMPT: i32 = 0xb4c5;
/// $8EBC rolls the round's order into 32 pairs (slot, agility) and sorts them; $81D4 acts the pair at `TURN`. Before the first
/// full round the list holds no $FF.
const ORDER: i32 = 0x9c08;
const TURN: i32 = 0x9c07;
/// A byte a square at the field's width: the terrain number, and for the move prompt bit 0 may pass and bit 1 may stop.
const TERRAIN: i32 = 0xacc0;
const MAY: i32 = 0xa4c0;
/// The most squares those hold.
const SQUARES: i32 = 1024;
/// The breath and laser a foe may use in place of its blow: range, effect.
const FOE_ACTIONS: i32 = 0x24006;
/// The game never lets these classes dodge ($21262).
const NEVER_DODGE: [i32; 3] = [83, 91, 104];
const ELEMENTS: [&str; 3] = ["fire", "ice", "lightning"];

const ASLEEP: i32 = 2;
const SHIELDED: i32 = 0xc000;

/// Damage or healing, from the lowest to the highest roll.
pub type Span = [i32; 2];

/// Squares of a way: bit 0 may pass, bit 1 may stop.
#[derive(Clone, Debug, PartialEq)]
pub struct Way {
    pub slot: i32,
    pub squares: Vec<i32>,
}
say::fields!(Way { slot, squares });

/// The acting unit's blow on the unit under the cursor, and that unit's own on its turn: nobody strikes back in this game.
#[derive(Clone, Debug, PartialEq)]
pub struct Forecast {
    pub attacker: i32,
    pub target: i32,
    pub hit: Span,
    pub answer: Span,
}
say::fields!(Forecast { attacker, target, hit, answer });

#[derive(Clone, Debug, PartialEq)]
pub struct UnitFacts {
    pub slot: i32,
    pub reach: Reach,
    pub weak: Vec<&'static str>,
    pub resists: Vec<&'static str>,
    /// Chance in a hundred that it dodges a blow.
    pub dodges: i32,
    pub shielded: bool,
}
say::fields!(UnitFacts { slot, reach, weak, resists, dodges, shielded });

#[derive(Clone, Debug, PartialEq)]
pub struct Cast {
    pub name: String,
    pub level: i32,
    pub cost: i32,
    /// There are enough magic points.
    pub can: bool,
    pub near: i32,
    pub far: i32,
    pub area: i32,
    pub does: Span,
    pub heals: bool,
    /// "weak", "resists" or nothing.
    pub note: &'static str,
}
say::fields!(Cast { name, level, cost, can, near, far, area, does, heals, note });

/// A foe that could strike the square under the cursor; `far` when only its magic or breath reaches so far.
#[derive(Clone, Debug, PartialEq)]
pub struct Threat {
    pub slot: i32,
    pub hit: Span,
    pub far: bool,
}
say::fields!(Threat { slot, hit, far });

#[derive(Clone, Debug, PartialEq)]
pub struct Battle {
    pub acting: Option<UnitFacts>,
    /// The unit under the cursor when it is another.
    pub aimed: Option<UnitFacts>,
    pub spells: Vec<Cast>,
    /// For each square: bit 0 the foe under the cursor, or the one that acts, could go there; bit 1 it could strike there.
    pub foe: Option<Vec<i32>>,
    /// For each square, while one of the Force acts: 1 where some foe could strike on its next turn.
    pub risk: Option<Vec<i32>>,
    pub threats: Vec<Threat>,
    /// The foes whose fall ends the battle; empty when all must fall.
    pub leaders: Vec<i32>,
    pub ways_out: Vec<(i32, i32)>,
}
say::fields!(Battle { acting, aimed, spells, foe, risk, threats, leaders, ways_out });

#[derive(Clone, Debug, PartialEq)]
pub struct Field {
    pub width: i32,
    pub height: i32,
    pub objective: Option<&'static str>,
    pub x: i32,
    pub y: i32,
    pub units: Vec<Combatant>,
    /// The slots still to act this round, the one acting now first; empty until the round is known.
    pub turns: Vec<i32>,
    /// While the game shows where one of the Force can go.
    pub reach: Option<Way>,
    /// For each square and the unit acting: the land effect in percent, or -1 where it cannot go.
    pub land: Vec<i32>,
    pub forecast: Option<Forecast>,
    pub battle: Option<Battle>,
}
say::fields!(Field { width, height, objective, x, y, units, turns, reach, land, forecast, battle });

impl Field {
    pub fn unit(&self, slot: i32) -> Option<&Combatant> {
        self.units.iter().find(|u| u.slot == slot)
    }
}

/// The battle as the game's rules see it.
struct Rules<'a> {
    rom: &'a [u8],
    ram: &'a [u8],
    tables: &'a Tables,
    width: i32,
    height: i32,
    /// The Land effect Tweak is on: the target's own square counts.
    fixed: bool,
}

/// ApplyResistance: percent of the damage a class takes from an element.
fn taken(rom: &[u8], class: i32, element: i32) -> i32 {
    match element & 7 {
        NONE => 100,
        n => [100, 75, 50, 125][(class_resists(rom, class) >> (2 * n) & 3) as usize],
    }
}

/// DetermineEvade for a clear head.
fn dodges(rom: &[u8], u: &Combatant) -> i32 {
    if u.status & ASLEEP != 0 || NEVER_DODGE.contains(&u.class_id) {
        return 0;
    }
    [3, 25, 50, 3][(class_resists(rom, u.class_id) >> 14 & 3) as usize]
}

impl Rules<'_> {
    fn grid(&self, at: i32) -> impl Iterator<Item = i32> + '_ {
        let length = self.width * self.height;
        (0..if length <= SQUARES { length } else { 0 }).map(move |i| self.ram.u8(at + i))
    }

    fn ground(&self, x: i32, y: i32) -> i32 {
        ground_kind(self.rom, self.ram.u8(TERRAIN + y * self.width + x))
    }

    fn way(&self, u: &Combatant) -> i32 {
        self.tables.way(self.rom, u.class_id)
    }

    /// LoadRegularAttackData: the range and element of a blow, from the weapon or else the class.
    fn blow(&self, u: &Combatant) -> (Reach, i32) {
        let held = (0..4).rev().map(|i| self.ram.u8(u.record() + 26 + i)).filter(|&b| b != NOBODY && b & 0x80 != 0).map(|b| b & 0x3f);
        let weapon = held.into_iter().find(|&item| item_kind(self.rom, item) & WEAPON != 0);
        let [range, struck] = match weapon {
            Some(item) => [12, 13].map(|at| item_byte(self.rom, item, at)),
            None => [5, 6].map(|at| class_byte(self.rom, u.class_id, at)),
        };
        if range == NOBODY {
            return (Reach { near: 1, far: 1, area: 0 }, NONE);
        }
        (reach(self.rom, range), if struck == NOBODY { NONE } else { effect(self.rom, struck).0 & 7 })
    }

    /// The land effect a blow on `to` is reckoned with, from the most to the least that it can be.
    ///
    /// ApplyLandEffect means to take the target's, but reads it for the slot numbered as the target's defence, there or not
    /// ($24608). From 48 on that lies in the grid of ways, which changes from turn to turn.
    fn land(&self, units: &[Combatant], to: &Combatant) -> Span {
        let stand = if self.fixed { Some(to) } else { units.iter().find(|u| u.slot == to.defence) };
        if let Some(u) = stand {
            return [land_effect(self.rom, self.way(u), self.ground(u.x, u.y)); 2];
        }
        if to.defence >= 48 {
            return [30, 0];
        }
        let (rom, ram) = (self.rom, self.ram);
        let at = UNITS + to.defence * UNIT;
        let there = ram.u8(at) != NOBODY;
        let [x, y] = if there { [1, 2].map(|i| ram.u8(at + i) as i8 as i32) } else { [-1; 2] };
        let ground = ram.u8((TERRAIN + y * self.width + x) & 0xffff);
        let record = (if ram.u8(at) & FOE != 0 { FOES } else { FORCE }) + (ram.u8(at) & 0x7f) * RECORD;
        let way = class_byte(rom, ram.u8((record + 10) & 0xffff), 0);
        [tables::land_effect(rom, way, tables::ground_byte(rom, ground)); 2]
    }

    /// CalculateDamage: a plain blow with the weapon's element. Two rolls of 0 to 20 averaged and 80 more: 80% to 100%, and 1
    /// at the least.
    fn hit(&self, units: &[Combatant], from: &Combatant, to: &Combatant) -> Span {
        let share = taken(self.rom, to.class_id, self.blow(from).1);
        let [most, least] = self.land(units, to).map(|land| (from.attack - to.defence) * (100 - land) / 100 * share / 100);
        [(most * 80 / 100).max(1), least.max(1)]
    }

    fn facts(&self, u: &Combatant) -> UnitFacts {
        let of = |want: fn(i32) -> bool| (0..).zip(ELEMENTS).filter(|&(n, _)| want(taken(self.rom, u.class_id, n))).map(|e| e.1).collect();
        UnitFacts {
            slot: u.slot,
            reach: self.blow(u).0,
            weak: of(|n| n > 100),
            resists: of(|n| n < 100),
            dodges: dodges(self.rom, u),
            shielded: u.status & SHIELDED != 0,
        }
    }

    /// effect_MagicAttack and EffectRoutine_Heal: each spell of the caster that would change the target's hit points.
    fn casts(&self, from: &Combatant, to: &Combatant) -> Vec<Cast> {
        let mut out = Vec::new();
        for known in units::spells(self.ram, from.record()) {
            let (heals, harms) = (known.spell <= 1, (9..=11).contains(&known.spell));
            if if from.enemy == to.enemy { !heals } else { !harms } {
                continue;
            }
            // The strongest level there are points for; the lowest when there are for none.
            let row = |level: i32| tables::spell(self.rom, known.spell, level);
            let level = (2..=known.level).rev().find(|&level| row(level)[2] <= from.mp).unwrap_or(1);
            let [range, does, cost] = row(level);
            let (element, power) = effect(self.rom, does);
            let low = power * 80 / 100;
            let missing = to.max_hp - to.hp;
            let share = if heals { 100 } else { taken(self.rom, to.class_id, element) };
            let Reach { near, far, area } = reach(self.rom, range);
            out.push(Cast {
                name: self.tables.spell(known.spell),
                level,
                cost,
                can: cost <= from.mp,
                near,
                far,
                area,
                does: match heals {
                    true if power == 0xff => [missing; 2],
                    true => [low, power].map(|n| n.min(missing)),
                    false => [low, power].map(|n| n * share / 100),
                },
                heals,
                note: if share > 100 { "weak" } else if share < 100 { "resists" } else { "" },
            });
        }
        out
    }

    /// The squares a unit can stop on, as the game's movement grid ($202C0): each at the cost of its ground, no way through the
    /// other side, no stopping on anybody.
    fn walk(&self, units: &[Combatant], u: &Combatant) -> Vec<bool> {
        let (w, h) = (self.width, self.height);
        let way = self.way(u);
        let cost = |at: i32| {
            let terrain = self.ram.u8(TERRAIN + at);
            if terrain == 0 { None } else { move_cost(self.rom, way, ground_kind(self.rom, terrain)) }
        };
        let mut others: Vec<Option<bool>> = vec![None; (w * h) as usize];
        units.iter().filter(|o| o.slot != u.slot).for_each(|o| others[(o.y * w + o.x) as usize] = Some(o.enemy != u.enemy));
        // Above a move of 9 the game counts no steps ($23772): any free square it can stand on.
        if u.r#move > 9 {
            return (0..w * h).map(|at| cost(at).is_some() && others[at as usize].is_none()).collect();
        }
        let mut spent: Vec<Option<i32>> = vec![None; (w * h) as usize];
        let start = u.y * w + u.x;
        spent[start as usize] = Some(0);
        let mut stops = vec![false; (w * h) as usize];
        // The squares reached at each cost: the cheapest way to a square is found first.
        let mut reached: Vec<Vec<i32>> = vec![Vec::new(); u.r#move as usize + 1];
        reached[0].push(start);
        for so_far in 0..reached.len() {
            let mut n = 0;
            while let Some(&at) = reached[so_far].get(n) {
                n += 1;
                if spent[at as usize] != Some(so_far as i32) {
                    continue;
                }
                stops[at as usize] = others[at as usize].is_none();
                let x = at % w;
                let beside = [(x > 0).then_some(at - 1), (x < w - 1).then_some(at + 1), Some(at - w), Some(at + w)];
                for next in beside.into_iter().flatten().filter(|next| (0..w * h).contains(next)) {
                    let i = next as usize;
                    let Some(total) = cost(next).map(|c| so_far as i32 + c) else { continue };
                    if others[i] != Some(true) && total <= u.r#move && spent[i].is_none_or(|s| s > total) {
                        spent[i] = Some(total);
                        reached[total as usize].push(next);
                    }
                }
            }
        }
        stops
    }

    /// Every reach a unit could strike with: its blow, and for a foe also its breath and its spells that harm.
    fn strikes(&self, u: &Combatant) -> Vec<Reach> {
        let mut out = vec![self.blow(u).0];
        if !u.enemy {
            return out;
        }
        let rom = self.rom;
        match class_byte(rom, u.class_id, 1) {
            action @ 0..=10 => out.push(reach(rom, rom.u8(FOE_ACTIONS + action * 2))),
            0x80 => {
                let harm = units::spells(self.ram, u.record()).into_iter().filter(|s| (9..=12).contains(&s.spell));
                out.extend(harm.map(|s| reach(rom, tables::spell(rom, s.spell, s.level)[0])));
            }
            action @ (0x81 | 0x82) => {
                let held = self.ram.u8(u.record() + 26 + action - 0x81);
                let range = if held == NOBODY { NOBODY } else { item_byte(rom, held & 0x3f, 8) };
                out.extend((range != NOBODY).then(|| reach(rom, range)));
            }
            // The last boss picks from a list of its own: the widest reach of any spell.
            0x83 => out.push(Reach { near: 0, far: 3, area: 2 }),
            _ => {}
        }
        out
    }

    /// The squares a unit could strike after a walk.
    fn struck(&self, stops: &[bool], reaches: &[Reach]) -> Vec<bool> {
        let (w, h) = (self.width, self.height);
        let mut hit = vec![false; stops.len()];
        let far = reaches.iter().map(|r| r.far + r.area).max().unwrap_or(0);
        let within = |d: i32| reaches.iter().any(|r| d <= r.far + r.area && d >= (r.near - r.area).max(0));
        let steps: Vec<(i32, i32)> =
            (-far..=far).flat_map(|dy| (-far..=far).map(move |dx| (dx, dy))).filter(|(dx, dy)| within(dx.abs() + dy.abs())).collect();
        for at in (0..w * h).filter(|&at| stops[at as usize]) {
            for (x, y) in steps.iter().map(|(dx, dy)| (at % w + dx, at / w + dy)) {
                if (0..w).contains(&x) && (0..h).contains(&y) {
                    hit[(y * w + x) as usize] = true;
                }
            }
        }
        hit
    }

    fn battle(&self, units: &[Combatant], turns: &[i32], (x, y): (i32, i32), battle: i32) -> Battle {
        let acting = turns.first().and_then(|slot| units.iter().find(|u| u.slot == *slot));
        let under = units.iter().find(|u| (u.x, u.y) == (x, y));
        let aimed = under.filter(|u| acting.is_none_or(|a| a.slot != u.slot));
        let ours = acting.filter(|a| !a.enemy);
        // While one of the Force walks, it stands where the cursor is, and leaves the way free where it stood.
        let walking = ours.filter(|_| aimed.is_none());
        let mut there = units.to_vec();
        if let Some(me) = walking {
            there.iter_mut().filter(|u| u.slot == me.slot).for_each(|u| (u.x, u.y) = (x, y));
        }
        let mut others = units.to_vec();
        others.retain(|u| walking.is_none_or(|me| me.slot != u.slot));
        // The foe whose way is shown: the one under the cursor, or the one whose turn it is.
        let shown = aimed.filter(|u| u.enemy).or(acting.filter(|u| u.enemy));
        let foe = shown.map(|f| {
            let stops = self.walk(units, f);
            let hits = self.struck(&stops, &self.strikes(f));
            stops.iter().zip(hits).map(|(&stop, hit)| stop as i32 | (hit as i32) << 1).collect()
        });
        let foes = || units.iter().filter(|u| u.enemy);
        let mut risk = None;
        let mut threats = Vec::new();
        for f in foes().filter(|_| ours.is_some()) {
            let way = self.walk(&others, f);
            let hits = self.struck(&way, &self.strikes(f));
            let risk = risk.get_or_insert_with(|| vec![0; hits.len()]);
            risk.iter_mut().zip(&hits).for_each(|(risk, &hit)| *risk |= hit as i32);
            let at = (y * self.width + x) as usize;
            let me = walking.and_then(|me| there.iter().find(|u| u.slot == me.slot));
            if let Some(me) = me.filter(|_| hits.get(at) == Some(&true)) {
                let far = !self.struck(&way, &[self.blow(f).0])[at];
                threats.push(Threat { slot: f.slot, hit: self.hit(&there, f, me), far });
            }
        }
        let leader = units.iter().find(|u| !u.enemy && u.entity == 0);
        // Only those the leader can stand on.
        let open = |&(x, y): &(i32, i32)| leader.is_some_and(|l| move_cost(self.rom, self.way(l), self.ground(x, y)).is_some());
        Battle {
            acting: acting.map(|u| self.facts(u)),
            aimed: aimed.map(|u| self.facts(u)),
            spells: acting.zip(under).map_or(Vec::new(), |(from, to)| self.casts(from, to)),
            foe,
            risk,
            threats,
            leaders: foes().filter(|u| leaders_of(battle).contains(&u.entity)).map(|u| u.slot).collect(),
            ways_out: ways_out(self.rom, self.ram).into_iter().filter(open).collect(),
        }
    }

    /// The way the game shows: it paints every square of it in palette line 1, so with the mover's own square painted and
    /// marked as a stop, the way is on screen.
    fn shown_way(&self) -> Option<Way> {
        let (ram, w) = (self.ram, self.width);
        let slot = ram.u8(PROMPT);
        let [x, y] = [1, 2].map(|i| ram.u8(UNITS + slot * UNIT + i));
        let on = slot < 32 && x < w && y < self.height && ram.u8(MAY + y * w + x) & 2 != 0;
        let painted = ram.u16(EXPANDED + y * 3 * w * 6 + x * 6) & 0x6000 == 0x2000;
        (on && painted).then(|| Way { slot, squares: self.grid(MAY).map(|b| b & 3).collect() })
    }
}

fn turns(ram: &[u8], units: &[Combatant]) -> Vec<i32> {
    let at = ram.u8(TURN);
    let order = |i: i32| ram.u8(ORDER + 2 * i);
    if at >= 32 || order(at) != ram.u8(ACTING) || (0..32).all(|i| order(i) != NOBODY) {
        return Vec::new();
    }
    (at..32).map(order).filter(|slot| units.iter().any(|u| u.slot == *slot)).collect()
}

/// The units on the field, when there are two sides on it.
pub fn fighters(ram: &[u8]) -> Option<Vec<Combatant>> {
    let (width, height) = (ram.u16(FIELD_WIDTH), ram.u16(FIELD_HEIGHT));
    let mut units = units::combatants(ram);
    // Some battles keep a foe beyond the field until it enters. The march keeps all of them there.
    if ram.u8(CHAPTER + 3) < 0x80 {
        units.retain(|u| u.y != NOBODY && (width == 0 || u.x < width && u.y < height));
    }
    let known = |u: &Combatant| u.y != NOBODY && (u.enemy || units::joined(ram) >> (u.entity & 31) & 1 != 0);
    (units.iter().any(|u| u.enemy) && units.iter().any(|u| !u.enemy) && units.iter().all(known)).then_some(units)
}

/// `battle` is its number in the story, 1 to 30.
pub fn field(rom: &[u8], ram: &[u8], tables: &Tables, units: Vec<Combatant>, fixed: bool, battle: i32) -> Field {
    let (width, height) = (ram.u16(FIELD_WIDTH), ram.u16(FIELD_HEIGHT));
    let (x, y) = (ram.u8(CURSOR), ram.u8(CURSOR + 1));
    let rules = Rules { rom, ram, tables, width, height, fixed };
    let turns = turns(ram, &units);
    let acting = units.iter().find(|u| u.slot == ram.u8(ACTING));
    let way = acting.map_or(1, |u| rules.way(u));
    let land = |terrain: i32| {
        let kind = ground_kind(rom, terrain);
        move_cost(rom, way, kind).map_or(-1, |_| land_effect(rom, way, kind))
    };
    let target = units.iter().find(|u| (u.x, u.y) == (x, y));
    let forecast = acting.zip(target).filter(|(from, to)| from.enemy != to.enemy).map(|(from, to)| Forecast {
        attacker: from.slot,
        target: to.slot,
        hit: rules.hit(&units, from, to),
        answer: rules.hit(&units, to, from),
    });
    let whole = width * height <= SQUARES && units.iter().all(|u| u.x < width && u.y < height);
    Field {
        width,
        height,
        objective: objective(ram),
        x,
        y,
        // On a foe's turn the game keeps other marks in the same grid.
        reach: acting.filter(|u| !u.enemy).and_then(|_| rules.shown_way()),
        land: rules.grid(TERRAIN).map(land).collect(),
        forecast,
        battle: whole.then(|| rules.battle(&units, &turns, (x, y), battle)),
        turns,
        units,
    }
}

/// The leader's square on the ground that is shown.
pub fn leader(ram: &[u8]) -> (i32, i32) {
    let at = if is_field(ram) { CURSOR } else { EXPANDED };
    (ram.u8(at), ram.u8(at + 1))
}
