// SPDX-License-Identifier: GPL-3.0-only
//! What Ali carries, and what each thing would do now.
//!
//! The kinds of weapons and items are those of Sega's manual; the rest is from the game's own routines for the menu and for
//! recovery (US: $53A2 to $546E).

use crate::builds::{Build, Confirm};
use crate::status::*;
use mdpages::say::{self, Say};
use shared::Bytes;

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Menu {
    Weapons,
    Items,
}

impl Say for Menu {
    fn say(&self, at: &str, out: &mut String) {
        if *self == Menu::Weapons { "weapons" } else { "items" }.say(at, out);
    }
}

impl Say for Confirm {
    fn say(&self, at: &str, out: &mut String) {
        self.letter().say(at, out);
    }
}

impl Confirm {
    pub fn letter(self) -> &'static str {
        if self == Confirm::A { "A" } else { "B" }
    }
}

const MENU_SHORTCUT: i32 = 0x185e;

impl Menu {
    /// The row the game's cursor is on.
    fn cursor(self) -> i32 {
        if self == Menu::Weapons { 0x0e50 } else { 0x0e51 }
    }

    /// The part of the pause menu that is open. Work RAM tells it only when it was opened by its own button. Otherwise it is
    /// told by the loop in which the game waits.
    pub fn open(ram: &[u8], pc: i32, build: &Build) -> Option<Menu> {
        if ![8, 12].contains(&(ram.u16(MODE) & 0x7c)) || ram.u8(MENU_HOLD) == 0 || ram.u16(OBJECTS) != 0 {
            return None;
        }
        match ram.u8(MENU_SHORTCUT) {
            _ if (build.weapon_menu..build.item_menu).contains(&pc) => Some(Menu::Weapons),
            _ if (build.item_menu..build.item_menu_end).contains(&pc) => Some(Menu::Items),
            1 => Some(Menu::Weapons),
            2 => Some(Menu::Items),
            _ => None,
        }
    }
}

/// What an item gives back of health or spirit points.
#[derive(Clone)]
pub struct Recovery {
    pub resource: &'static str,
    pub before: i32,
    pub after: i32,
    pub max: i32,
    pub gain: i32,
    /// What it would give beyond the most there can be.
    pub excess: i32,
}
say::fields!(Recovery { resource, before, after, max, gain, excess });

#[derive(Clone)]
pub struct WeaponSlot {
    pub slot: i32,
    pub id: i32,
    pub name: String,
    /// Slots with the same.
    pub copies: usize,
    /// None without end.
    pub uses: Option<i32>,
    pub equipped: bool,
    pub category: &'static str,
}
say::fields!(WeaponSlot { slot, id, name, copies, uses, equipped, category });

#[derive(Clone)]
pub struct ItemSlot {
    pub slot: i32,
    pub id: i32,
    pub name: String,
    pub copies: usize,
    pub recovery: Vec<Recovery>,
    /// The spirit it summons.
    pub call: Option<&'static str>,
    /// Why it cannot be used now.
    pub unavailable: Option<&'static str>,
}
say::fields!(ItemSlot { slot, id, name, copies, recovery, call, unavailable });

#[derive(Clone)]
pub struct InventoryView {
    /// The button that uses or equips in the game's menus.
    pub confirm: Confirm,
    pub menu: Option<Menu>,
    pub selected: Option<i32>,
    pub weapons: Vec<WeaponSlot>,
    pub items: Vec<ItemSlot>,
    pub hp: i32,
    pub hp_max: i32,
    pub sp: i32,
    pub sp_max: i32,
    pub dytto_heal_available: bool,
}
say::fields!(InventoryView { confirm, menu, selected, weapons, items, hp, hp_max, sp, sp_max, dytto_heal_available });

/// Spirit points Dytto's healing takes. The game wants more than that.
const HEALING: i32 = 20;
/// The items that summon a spirit, in the spirits' order.
const CALLS: std::ops::RangeInclusive<i32> = 0x1a..=0x1d;

/// The game's own sum, by shifts: three quarters are a half and a quarter.
fn recover(resource: &'static str, before: i32, max: i32, quarters: i32) -> Recovery {
    let offered = match quarters {
        1 => max >> 2,
        2 => max >> 1,
        3 => (max >> 1) + (max >> 2),
        _ => max,
    };
    let gain = offered.min((max - before).max(0));
    Recovery { resource, before, max, after: before + gain, gain, excess: offered - gain }
}

fn recovery(ram: &[u8], id: i32) -> Vec<Recovery> {
    let hp = |quarters| recover("HP", ram.u16(HP), ram.u16(HP_MAX), quarters);
    let sp = |quarters| recover("SP", ram.u16(SP), ram.u16(SP_MAX), quarters);
    match id {
        0x1e..=0x21 => vec![hp(id - 0x1d)],
        0x22..=0x25 => vec![sp(id - 0x21)],
        0x26..=0x2a => vec![hp((id - 0x25).min(4)), sp((id - 0x25).min(4))],
        _ if CALLS.contains(&id) => vec![sp(4)],
        _ => Vec::new(),
    }
}

fn unavailable(ram: &[u8], id: i32, recovery: &[Recovery]) -> Option<&'static str> {
    if ram.u8(ROOM) == 0x10 {
        return Some("Cannot use items here");
    }
    if !CALLS.contains(&id) {
        return (!recovery.is_empty() && recovery.iter().all(|r| r.before == r.max)).then_some("Already full");
    }
    let reasons = [
        (ram.u8(SPIRITS_MET) & 1 << (id - CALLS.start()) == 0, "Spirit not earned"),
        (ram.u8(MAP_FLAGS + 1) & 1 != 0, "Cannot summon here"),
        (ram.u16(COMPANION) == 0x16, "Wait for the armlet shot to return"),
        (ram.u16(COMPANION) != 0, "Dismiss the current spirit first"),
        (ram.u16(SP) == 0, "Need at least 1 SP to summon"),
    ];
    reasons.into_iter().find(|reason| reason.0).map(|reason| reason.1)
}

fn category(id: i32) -> &'static str {
    match id {
        1 => "Knife",
        2..=5 => "Sword",
        6..=8 | 12 => "Bow",
        9..=11 => "Bomb",
        _ => "",
    }
}

impl InventoryView {
    pub fn read(ram: &[u8], names: &Names, menu: Option<Menu>, confirm: Confirm) -> InventoryView {
        let filled = |start: i32, count: i32| -> Vec<(i32, i32)> {
            (0..count).map(|slot| (slot, ram.u8(start + slot * 2))).filter(|slot| slot.1 != 0).collect()
        };
        let copies = |all: &[(i32, i32)], id: i32| all.iter().filter(|slot| slot.1 == id).count();
        let weapons = filled(WEAPONS, WEAPON_SLOTS);
        let weapon = |&(slot, id): &(i32, i32)| WeaponSlot {
            slot,
            id,
            name: names.of(id),
            copies: copies(&weapons, id),
            uses: Some(ram.u8(WEAPONS + slot * 2 + 1)).filter(|&uses| uses != 0xff),
            equipped: slot == ram.u8(WEAPON_CHOSEN),
            category: category(id),
        };
        let items = filled(ITEMS, ITEM_SLOTS);
        let item = |&(slot, id): &(i32, i32)| {
            let recovery = recovery(ram, id);
            ItemSlot {
                slot,
                id,
                name: names.of(id),
                copies: copies(&items, id),
                call: CALLS.contains(&id).then(|| SPIRITS[(id - CALLS.start()) as usize]),
                unavailable: unavailable(ram, id, &recovery),
                recovery,
            }
        };
        let [hp, hp_max, sp, sp_max] = [HP, HP_MAX, SP, SP_MAX].map(|at| ram.u16(at));
        InventoryView {
            confirm,
            menu,
            selected: menu.map(|menu| ram.u8(menu.cursor())),
            weapons: weapons.iter().map(weapon).collect(),
            items: items.iter().map(item).collect(),
            hp,
            hp_max,
            sp,
            sp_max,
            dytto_heal_available: spirit_out(ram) == Some(0) && sp > HEALING && hp < hp_max,
        }
    }
}
