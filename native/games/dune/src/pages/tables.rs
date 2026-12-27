// SPDX-License-Identifier: GPL-3.0-only
//! The rules the game does not tell, for the Rules page, with the figures of the player's own cartridge in them.

use crate::figures::{BuildingFigures, Figures};

struct Repair {
    cost: i32,
    seconds: i32,
}

/// Half of a building's strength given back: 14 strength for a share of the price, twice a second.
fn half_repaired(b: &BuildingFigures) -> Repair {
    let each = (b.price * (2048 / b.armour.max(1)) + 0x50) >> 8;
    let steps = (b.armour as u32).div_ceil(28) as i32;
    Repair { cost: each * steps, seconds: (steps + 1) / 2 }
}

pub struct Rule {
    pub id: &'static str,
    pub name: &'static str,
    pub lines: fn(&Figures) -> Vec<String>,
}

pub static RULES: &[Rule] = &[
    Rule {
        id: "slabs",
        name: "Slabs",
        lines: |f| {
            let b = &f.buildings;
            let trap = &b[9];
            let mend = half_repaired(trap);
            vec![
                "A building on bare rock starts at half strength. Each slab under it gives back its share.".into(),
                format!("A Windtrap without slabs makes {} power, not {}. Its four slabs cost {}. Repairing it costs {}.", -trap.power / 2, -trap.power, b[1].price, mend.cost),
                "A damaged factory builds slowly: at half strength it takes twice as long.".into(),
                "From mission 3 on, a building without all its slabs wears down to half strength again.".into(),
                "Everything on the ground drives fastest over slabs.".into(),
            ]
        },
    },
    Rule {
        id: "repair",
        name: "Repair",
        lines: |f| {
            let b = &f.buildings;
            let mend = half_repaired(&b[12]);
            vec![
                "Repair gives a building 28 strength a second.".into(),
                format!("A Refinery at half strength: {} credits and {} seconds. A new one costs {}.", mend.cost, mend.seconds, b[12].price),
                "It stops when your credits run out.".into(),
                "Too little power wears every building down, to half strength at worst, and the map goes dark.".into(),
                "A damaged Windtrap makes less power, so repair it first.".into(),
            ]
        },
    },
    Rule {
        id: "spice",
        name: "Spice",
        lines: |f| {
            let b = &f.buildings;
            vec![
                "A full harvester brings 700 credits.".into(),
                "Spice does not grow back. Thick spice can be harvested twice.".into(),
                "A round swelling in the sand is a bloom: driven over or shot, it spills new spice up to five squares around. The unit that drives onto it is lost, so shoot it.".into(),
                format!("A Refinery holds {} credits, a Spice Silo {}. What comes in above that is lost.", b[12].store, b[17].store),
                "A destroyed harvester spills its load: send another there.".into(),
                "Sandworms stay in the sand. Rock and slabs are safe.".into(),
            ]
        },
    },
    Rule {
        id: "capture",
        name: "Capture",
        lines: |f| {
            let u = &f.units;
            vec![
                "Anyone on foot can take a building under a quarter of its strength: Soldiers, Infantry, Trooper and Troopers.".into(),
                "It is yours at once, with the strength it has left. Repair it. The men are used up.".into(),
                format!("In a stronger building they do damage instead: twice their own life. Infantry takes {} off.", u[2].fighter.armour * 2),
                "The enemy can take yours the same way.".into(),
                "A captured building counts as a fallen one for the mission.".into(),
            ]
        },
    },
    Rule {
        id: "fight",
        name: "Fight",
        lines: |_| {
            vec![
                "Guns that fire twice fire once when half their life is gone. Pull them back in time.".into(),
                "Below half its life a unit drives a quarter slower.".into(),
                "A gun turret reaches 4 squares: a Siege Tank stands off at 5. A rocket turret reaches 7: a Sonic Tank stands off at 8, a Launcher at 9.".into(),
                "Trike and Quad are equally fast.".into(),
                "On the Build page: green shots, it wins one against one; red, it loses; white, too close to say.".into(),
            ]
        },
    },
];
