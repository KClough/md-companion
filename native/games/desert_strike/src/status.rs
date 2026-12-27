// SPDX-License-Identifier: GPL-3.0-only
//! The status figures, and what the player flies: where it is and which way it faces.

use crate::facts::*;
use crate::level::in_ram;
use crate::pause::{armour, campaign_name, rounds, score, vehicle};
use crate::words::plain_name;
use shared::Bytes;

#[derive(Clone, Default, PartialEq)]
pub struct StatusView {
    /// A game is on.
    pub on: bool,
    pub fuel: i32,
    pub armour: i32,
    pub lives: i32,
    pub load: i32,
    /// From 1.
    pub campaign: i32,
    pub campaign_name: Option<String>,
    /// Rounds left, and the score the pause screen would show.
    pub guns: Option<i32>,
    pub hydras: Option<i32>,
    pub hellfires: Option<i32>,
    pub score: Option<i32>,
    pub low: Option<Low>,
}
say::fields!(StatusView { on, fuel, armour, lives, load, campaign, campaign_name, guns, hydras, hellfires, score, low });

/// The figures the pause screen would draw in its caution (1) or its warning colour (2).
#[derive(Clone, Default, PartialEq)]
pub struct Low {
    pub guns: Option<i32>,
    pub hydras: Option<i32>,
    pub hellfires: Option<i32>,
    pub fuel: Option<i32>,
    pub armour: Option<i32>,
}
say::fields!(Low { guns, hydras, hellfires, fuel, armour });

impl StatusView {
    pub fn read(rom: &[u8], ram: &[u8], strike: &Strike) -> StatusView {
        let facts = &strike.status;
        let campaign = ram.u16(strike.level.campaign) + 1;
        let mut view = StatusView {
            on: ram.u16(facts.fuel) != 0 || ram.u16(facts.lives) != 0,
            fuel: ram.u16(facts.fuel),
            armour: facts.armour.map_or(0, |at| ram.u16(at)),
            lives: ram.u16(facts.lives),
            load: ram.u16(facts.load),
            campaign,
            ..StatusView::default()
        };
        if !view.on {
            return view;
        }
        view.campaign_name = facts.names.and_then(|list| campaign_name(rom, list, campaign)).map(|name| plain_name(&name));
        view.armour = armour(ram, strike).unwrap_or(view.armour);
        if let Some(left) = rounds(ram, strike) {
            [view.guns, view.hydras, view.hellfires] = left.map(Some);
            view.score = score(ram, rom, strike).filter(|&s| s >= 0);
            view.low = Some(low(rom, &strike.pause, &view)).filter(|low| *low != Low::default());
        }
        view
    }

    /// How low a figure is: 0, 1 or 2.
    pub fn level(&self, figure: Figure) -> i32 {
        let low = self.low.as_ref();
        let of = |low: &Low| match figure {
            Figure::Guns => low.guns,
            Figure::Hydras => low.hydras,
            Figure::Hellfires => low.hellfires,
            Figure::Fuel => low.fuel,
            Figure::Armour => low.armour,
        };
        low.and_then(of).unwrap_or(0)
    }
}

fn low(rom: &[u8], facts: &PauseFacts, view: &StatusView) -> Low {
    let mut out = Low::default();
    for (i, figure) in (0..).zip(facts.low_order) {
        let (amount, to) = match figure {
            Figure::Guns => (view.guns.unwrap_or(0), &mut out.guns),
            Figure::Hydras => (view.hydras.unwrap_or(0), &mut out.hydras),
            Figure::Hellfires => (view.hellfires.unwrap_or(0), &mut out.hellfires),
            Figure::Fuel => (view.fuel, &mut out.fuel),
            Figure::Armour => (view.armour, &mut out.armour),
        };
        let [caution, warning] = [0, 2].map(|n| rom.u16(facts.low + i * 4 + n));
        *to = if amount <= warning { Some(2) } else { (amount <= caution).then_some(1) };
    }
    out
}

/// What the player flies: the ground point under it, in world pixels, and its facing as a part of a full turn, 0 east and
/// 0.25 south.
pub struct Craft {
    pub x: f64,
    pub y: f64,
    pub facing: f64,
}

impl Craft {
    /// `wrapped`: since take-off the game has moved the record back to the world's place.
    pub fn read(ram: &[u8], strike: &Strike, wrapped: bool) -> Option<Craft> {
        let facts = &strike.helicopter;
        let record = in_ram(ram.u32(vehicle(ram, strike)? + facts.record)).filter(|r| r + 16 <= 0x10000)?;
        let fixed = |at: i32| ram.u32(record + at) as i32 as f64 / 65536.0;
        let turns = fixed(12) / facts.turn;
        let (mut x, mut y) = (fixed(0), fixed(4));
        if let Some(p) = &facts.parked {
            let (state, left) = (ram.u16(p.state_at), ram.u16(p.timer));
            if (state == p.state || state == p.sailing && !wrapped) && (1..=p.period).contains(&left) {
                let steps = f64::from(p.period - left);
                x += steps * p.dx;
                y += steps * p.dy;
            }
        }
        Some(Craft { x, y, facing: turns - turns.floor() })
    }

    /// The facing on the map, in whole degrees, 0 east and 90 south. The level is drawn slanted, the ground half as high as
    /// it is wide.
    pub fn angle(&self) -> i32 {
        let (sin, cos) = (self.facing * std::f64::consts::TAU).sin_cos();
        (((sin / 2.0).atan2(cos).to_degrees() + 0.5).floor() as i32 + 360) % 360
    }
}
