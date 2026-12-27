// SPDX-License-Identifier: GPL-3.0-only
//! What the cartridge works out for a weapon, an armour, a shop and a spell caster, read from its own tables. Nothing of
//! the game is stored here.
//!
//! An item is a 16-byte entry at $3E58C, numbered from 1 in a bag: its kind, its name's number, and from byte 9 a short
//! script: $1E n is the to-hit roll with n added, $02 dice bonus the damage (the dice byte holds the count and the
//! sides), $20 n an armour class, $21 n a shield's worth. A thing that works by being carried (rings, a cloak, gauntlets,
//! a girdle) has its script run for the bag's owner ($136CA): $08 n is added to the armour class, $0A n to the to-hit
//! roll, $1D n to the damage. Byte 5 is how far a thing reaches, $FF for a weapon of the hand. The routines that run them:
//! armour class $13810, to hit $1427E, damage $13CEC, who may use $C850, a shop's stock $CDD2 and $D106, spell slots
//! $1DFA2.

use shared::Bytes;

const ITEMS: i32 = 0x3e58c;
const NAMES: i32 = 0x4fad2;
const LAST_ITEM: i32 = 0xe7;

/// Item kinds, as byte 0 of an entry.
pub mod kind {
    pub const SPELL: i32 = 0;
    pub const ARMOUR: i32 = 4;
    pub const SHIELD: i32 = 5;
    /// Works by being carried.
    pub const WORN: i32 = 6;
}

/// Classes as the party record numbers them.
pub mod class {
    pub const CLERIC: i32 = 1;
    pub const MAGIC_USER: i32 = 3;
    pub const THIEF: i32 = 4;
    pub const ELF: i32 = 6;
}

/// The one worn thing the game counts once however many are carried ($1372C).
pub const RING_OF_PROTECTION: i32 = 0x79;
/// The last suit a thief gets anything from: leather.
const LEATHER: i32 = 0x6b;

/// What a worn thing adds while it is carried: to the armour class, the to-hit roll and the damage.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Worn {
    pub ac: i32,
    pub hit: i32,
    pub damage: i32,
}

#[derive(Clone, Debug)]
pub struct Item {
    pub kind: i32,
    pub name: String,
    /// Added to the to-hit roll.
    hit: i32,
    /// Count and sides; no count for a thing that is no weapon.
    dice: [i32; 2],
    bonus: i32,
    /// The armour class a suit gives (-1 for none) and what a shield takes off.
    ac: i32,
    shield: i32,
    /// A weapon that reaches a foe who does not stand beside the party.
    pub ranged: bool,
    worn: Worn,
}

impl Item {
    pub fn is_weapon(&self) -> bool {
        self.dice[0] > 0
    }

    /// A suit, a shield or a worn thing.
    pub fn is_put_on(&self) -> bool {
        [kind::ARMOUR, kind::SHIELD, kind::WORN].contains(&self.kind)
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Attack {
    /// Added to the roll of twenty.
    pub add: i32,
    pub least: i32,
    pub most: i32,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Stocked {
    pub id: i32,
    pub price: i32,
    pub sell: i32,
    /// The level and the step of the story from which the shop shows it.
    pub level: i32,
    pub story: i32,
}

fn s8(v: i32) -> i32 {
    v as i8 as i32
}

/// The rules of one cartridge.
#[derive(Clone, Copy)]
pub struct Rules<'a>(pub &'a [u8]);

impl Rules<'_> {
    fn text(&self, at: i32) -> String {
        let letters = (at..at + 48).map(|at| self.0.u8(at) as u8).take_while(|b| (32..127).contains(b));
        letters.map(char::from).collect::<String>().trim().into()
    }

    pub fn knows(&self, id: i32) -> bool {
        (1..=LAST_ITEM).contains(&id)
    }

    fn kind(&self, id: i32) -> i32 {
        self.0.u8(ITEMS + (id - 1) * 16)
    }

    pub fn item(&self, id: i32) -> Item {
        let rom = self.0;
        let e = ITEMS + (id - 1) * 16;
        let byte = |i: i32| rom.u8(e + i);
        let dice = |i: i32| [byte(i) >> 4, byte(i) & 15];
        let mut out = Item {
            kind: byte(0),
            name: self.text(NAMES + rom.u16(NAMES + byte(1) * 2)),
            hit: 0,
            dice: [0, 0],
            bonus: 0,
            ac: -1,
            shield: 0,
            ranged: false,
            worn: Worn::default(),
        };
        match byte(9) {
            0x1e if byte(11) == 0x10 && byte(12) == 2 => (out.hit, out.dice, out.bonus) = (s8(byte(10)), dice(13), s8(byte(14))),
            // A sword that tests the foe: a number below zero names the test, and the sword then adds 1 at least ($144AC
            // on); any other number is what it adds (the sword of flames: nothing).
            0x26 if byte(11) == 2 => {
                let add = s8(byte(10));
                (out.hit, out.dice, out.bonus) = (if add < 0 { 1 } else { add }, dice(12), s8(byte(13)));
            }
            0x20 => out.ac = byte(10),
            0x21 => out.shield = byte(10),
            _ => {}
        }
        out.ranged = out.is_weapon() && byte(5) != 0xff;
        if out.kind == kind::WORN {
            // Each of these steps has one number after it; any other step ends the reading.
            for i in (9..15).step_by(2) {
                let n = s8(byte(i + 1));
                match byte(i) {
                    0x08 => out.worn.ac += n,
                    0x0a => out.worn.hit += n,
                    0x1d => out.worn.damage += n,
                    0x07 | 0x04 => {}
                    _ => break,
                }
            }
        }
        out
    }

    /// One byte an item, one bit a class; armour to worn things have a list of their own.
    pub fn may_use(&self, id: i32, class: i32) -> bool {
        let at = if (0x68..=0x81).contains(&id) { 0x3f620 + id - 0x68 } else { 0x3f537 + id - 1 };
        self.knows(id) && self.0.u8(at) & 1 << class != 0
    }

    fn strength_step(&self, strength: i32) -> i32 {
        s8(self.0.u8(0x13cd2 + strength.min(25)))
    }

    fn dexterity_step(&self, dexterity: i32) -> i32 {
        s8(self.0.u8(0x2052 + dexterity.min(18)))
    }

    /// What the worn things of a bag add together; a second ring of protection adds nothing.
    fn worn(&self, bag: &[i32]) -> Worn {
        let mut out = Worn::default();
        for (i, &id) in bag.iter().enumerate() {
            let again = id == RING_OF_PROTECTION && bag[..i].contains(&id);
            if self.knows(id) && self.kind(id) == kind::WORN && !again {
                let w = self.item(id).worn;
                out = Worn { ac: out.ac + w.ac, hit: out.hit + w.hit, damage: out.damage + w.damage };
            }
        }
        out
    }

    /// Armour class from the bag: the best suit carried (9 with none) less the best shield less the dexterity step, 9 at
    /// most, and then what worn things take off. Nothing is put on. A magic-user gets nothing from either, a thief nothing
    /// from a shield or from more than leather.
    pub fn armour_class(&self, class: i32, dexterity: i32, bag: &[i32]) -> i32 {
        let (mut suit, mut shield) = (9, 0);
        if class != class::MAGIC_USER && class != 0 {
            let mut best = None;
            for &id in bag.iter().filter(|&&id| self.knows(id)) {
                let item = self.item(id);
                let thief = class == class::THIEF;
                if item.kind == kind::ARMOUR && !(thief && id > LEATHER) && best.is_none_or(|b| item.ac < b) {
                    best = Some(item.ac);
                }
                if item.kind == kind::SHIELD && !thief {
                    shield = shield.max(item.shield);
                }
            }
            suit = best.unwrap_or(9);
        }
        (suit - shield - self.dexterity_step(dexterity)).min(9) + self.worn(bag).ac
    }

    /// Something that rolls to hit and does damage.
    pub fn is_weapon(&self, id: i32) -> bool {
        self.knows(id) && self.item(id).is_weapon()
    }

    /// With a weapon in hand: what is added to the roll of twenty and the damage from least to most. Strength counts for
    /// the items the routine tests by number, which leaves out the plain bow alone. The worn things of `bag` count for
    /// both.
    pub fn attack(&self, strength: i32, id: i32, bag: &[i32]) -> Attack {
        let item = self.item(id);
        let step = if (0x47..=0x68).contains(&id) { Some(self.strength_step(strength)) } else { None };
        let worn = self.worn(bag);
        let bonus = step.map_or(item.bonus, |step| (item.bonus + step).max(0)) + worn.damage;
        let [count, sides] = item.dice;
        Attack { add: item.hit + step.unwrap_or(0) + worn.hit, least: count + bonus, most: count * sides + bonus }
    }

    /// A shop's whole list (0 armour, 1 weapons, 2 magic) at a step of the story: prices rise by a quarter a step.
    pub fn shop_list(&self, shop: i32, story: i32) -> Vec<Stocked> {
        let rom = self.0;
        let mut out = Vec::new();
        let mut at = rom.address(0xcede + shop * 4);
        while at > 0 && at < rom.len() as i32 - 8 && rom.u32(at) != 0 && out.len() < 64 {
            if s8(rom.u8(at + 1)) >= 0 {
                let (buy, sell) = (rom.u16(at + 4), rom.u16(at + 6));
                let (price, sell) = (buy + (buy >> 2) * story, sell - (sell >> 2) * story);
                out.push(Stocked { id: rom.u8(at), price, sell, level: rom.u8(at + 3), story: rom.u8(at + 2) });
            }
            at += 8;
        }
        out
    }

    /// The level a shop counts with: the party's (for magic, its magic-users' and elves') or the story's own, whichever is
    /// more.
    pub fn shop_level(&self, story: i32, level: i32) -> i32 {
        level.max(self.0.u8(0xd192 + story.min(4)))
    }

    pub fn shop_title(&self, shop: i32) -> String {
        self.text(self.0.address(0xc55e + shop * 4))
    }

    /// How many spells a caster may hold at a level, of all six circles; none for the other classes.
    pub fn slots(&self, class: i32, level: i32) -> i32 {
        let (table, most) = match class {
            class::CLERIC => (0x14e7c, 14),
            class::MAGIC_USER => (0x15054, 14),
            class::ELF => (0x15306, 10),
            _ => return 0,
        };
        if !(1..=most).contains(&level) {
            return 0;
        }
        let row = self.0.address(table + (level - 1) * 4);
        (row..row + 6).map(|at| self.0.u8(at)).sum()
    }
}
