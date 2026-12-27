// SPDX-License-Identifier: GPL-3.0-only
//! The 51 skills by the game's own numbers from 1: the name on the bar, and in our own words what one does.

pub static LIST: [(&str, &str); 51] = [
    ("Jumper", "Jumps ahead once, over a small gap"),
    ("Runner", "Runs from now on, and jumps further"),
    ("Filler", "Pours a liquid that fills a hollow"),
    ("Ballooner", "Floats up. Steer it with the fan"),
    ("Archer", "Shoots an arrow. You choose where to"),
    ("Attractor", "Plays music that holds others near it"),
    ("Bomber", "Blows a hole in the ground, and lives"),
    ("Scooper", "Digs down ahead in a slope"),
    ("Hopper", "Goes on in hops until something stops it"),
    ("Skater", "Crosses ice without slipping, from now on"),
    ("Kayaker", "Boats over water. Give it in the water"),
    ("Swimmer", "Swims from now on"),
    ("Roller", "Rolls along, best down a slope"),
    ("Magic Carpet", "Flies ahead. The fan lifts it"),
    ("Club Basher", "Clubs a way through, straight ahead"),
    ("Thrower", "Throws a stone ahead"),
    ("Digger", "Digs straight down"),
    ("Climber", "Climbs straight walls from now on"),
    ("Builder", "Builds a stair up, ahead"),
    ("Basher", "Digs a way through, straight ahead"),
    ("Miner", "Digs down ahead in a slope"),
    ("Floater", "Falls safely from now on"),
    ("Laser Blaster", "Burns a way straight up"),
    ("Exploder", "Counts down and blows up, ground and all"),
    ("Magno Boots", "Walks up walls and along ceilings"),
    ("Bazooker", "Shoots ahead and blows a hole"),
    ("Spearer", "Throws a spear that stays as a step"),
    ("Fencer", "Cuts a way ahead, a little upward"),
    ("Stomper", "Stamps straight down"),
    ("Skier", "Does nothing in this version of the game"),
    ("Stacker", "Stacks bricks into a wall"),
    ("Pole Vaulter", "Vaults over what is ahead"),
    ("Mortar", "Shoots high ahead and blows a hole"),
    ("Platformer", "Builds a level bridge ahead"),
    ("Diver", "Dives ahead, off an edge too"),
    ("Flame Thrower", "Burns the ground away ahead"),
    ("Super Lem", "Flies to where the hand is"),
    ("Surfer", "Sails with the fan. Give it in the water"),
    ("Planter", "Plants bushes the others can walk on"),
    ("Parachute", "Falls safely. The fan pushes it"),
    ("Slider", "Slides down walls from now on"),
    ("Rock Climber", "Climbs walls and overhangs from now on"),
    ("Jet Pack", "Flies for a while, led by the fan"),
    ("Shimmier", "Jumps up and goes along the ceiling"),
    ("Roper", "Shoots a rope to walk on, where you say"),
    ("Twister", "Drills through ground, led by the fan"),
    ("Sand Pourer", "Pours a heap of sand ahead"),
    ("Glue Pourer", "Pours glue that fills a gap ahead"),
    ("Icarus Wings", "Flies on wings. The fan lifts it"),
    ("Hang Glider", "Glides down ahead. The fan lifts it"),
    ("Blocker", "Stands and turns the others back"),
];

/// The name and what it does, for the game's number; None for an empty place.
pub fn skill(kind: i32) -> Option<(&'static str, &'static str)> {
    usize::try_from(kind).ok()?.checked_sub(1).and_then(|n| LIST.get(n)).copied()
}

/// Skills that wait for a place to shoot at after they are given.
pub fn aimed(kind: i32) -> bool {
    kind == 5 || kind == 45
}
