// SPDX-License-Identifier: GPL-3.0-only
//! What the hold is worth at the Trade Depot. It buys and sells every element at one price for a cubic metre. The prices of
//! elements 0 to 20 are words in the cartridge; that of the fuel follows the game's date.

use crate::addresses::{header_revision, Addresses};
use crate::cartridge::Cartridge;
use crate::state::{ELEMENTS, FUEL};
use shared::Bytes;

/// In the order of the hold and of the depot's list. The last is the ship's fuel.
pub const NAMES: [&str; ELEMENTS] = [
    "Lead", "Iron", "Cobalt", "Nickel", "Copper", "Zinc", "Molybdenum", "Tin", "Magnesium", "Aluminum", "Titanium", "Chromium",
    "Antimony", "Promethium", "Mercury", "Tungsten", "Silver", "Gold", "Platinum", "Plutonium", "Rodnium", "Endurium",
];

/// Sets the prices; `lea table,a0` is its first instruction.
const ROUTINE: i32 = 0x038a2a;
const LEA_A0: i32 = 0x41f9;

#[derive(Clone, Debug, PartialEq)]
pub struct Trade {
    /// Tenths of a cubic metre of each element.
    pub hold: [i32; ELEMENTS],
    /// None where it cannot be known: the fuel's, without a date.
    pub prices: Vec<Option<i32>>,
    /// Of all elements whose price is known.
    pub value: i32,
    /// Every element in the hold has a known price.
    pub complete: bool,
}
say::fields!(Trade { hold, prices, value, complete });

/// The table of prices, when it is where it should be and looks like it: they rise.
pub fn prices(rom: &[u8], a: &Addresses) -> Option<Vec<i32>> {
    header_revision(rom)?;
    let routine = a.code(ROUTINE);
    if rom.u16(routine) != LEA_A0 {
        return None;
    }
    let table = rom.address(routine + 2);
    let prices: Vec<i32> = (0..FUEL as i32).map(|i| rom.u16(table + 2 * i)).collect();
    prices.is_sorted_by(|a, b| a < b).then_some(prices)
}

/// The fuel's price at a month and day, as the game's routine picks it.
pub fn fuel_price(month: i32, day: i32) -> i32 {
    match (month, day) {
        (6.., _) | (5, 15..) => 2000,
        (3..=5, _) | (2, 20..) => 1500,
        _ => 1000,
    }
}

pub fn hold_value(c: &Cartridge, hold: [i32; ELEMENTS], date: Option<(i32, i32)>) -> Option<Trade> {
    let known = c.prices.as_ref()?.iter().map(|&p| Some(p));
    let prices: Vec<Option<i32>> = known.chain([date.map(|(month, day)| fuel_price(month, day))]).collect();
    // To the nearest unit, a half upwards.
    let worth = |held: i32, price: i32| (held * price + 5).div_euclid(10);
    let value = hold.iter().zip(&prices).filter_map(|(&held, price)| price.map(|p| worth(held, p))).sum();
    let complete = hold.iter().zip(&prices).all(|(&held, price)| price.is_some() || held == 0);
    Some(Trade { hold, prices, value, complete })
}
