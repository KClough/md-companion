// SPDX-License-Identifier: GPL-3.0-only
//! The next step of the story. The game sets a flag as it tells each part, so the flags say how far it is.

use crate::status::{ROOM, SPIRITS_MET};
use shared::Bytes;

const THRONE_ROOM: i32 = 0x0e01;

/// The next step in words, and the room it is done in; none where the story goes on by itself.
#[derive(Clone, Copy)]
pub struct Step {
    pub goal: &'static str,
    pub room: Option<i32>,
}

pub fn next_step(ram: &[u8]) -> Step {
    let to = |goal, room| Step { goal, room: Some(room) };
    let alone = |goal| Step { goal, room: None };
    let room = ram.u16(ROOM);
    let page = room >> 8;
    let flag = |at: i32, bit: i32| ram.u8(at) & bit != 0;
    // The code at the title gives all four powers without the meetings.
    let met = |bit: i32| ram.u8(SPIRITS_MET) & 0x80 == 0 && flag(SPIRITS_MET, bit);
    let has_cube = flag(0x0dc6, 1);
    if page == 18 {
        alone("Watch the ending")
    } else if room == 0x0c15 {
        alone("Defeat Agito")
    } else if room == 0x0c14 {
        to("Defeat Silver Armlet and follow him through the door", 0x0c15)
    } else if page == 12 {
        to("Cross the lost world with Shade and reach Silver Armlet", 0x0c14)
    } else if page == 11 {
        to("Open the central eye with the armlet on a side eye, then strike it", 0x0b0f)
    } else if flag(0x0dc7, 2) {
        to("Gwyn is free. Go into the cave in the east", 0x0b00)
    } else if has_cube && flag(0x0dbf, 0x10) {
        to("Climb east to exchange the Cube for Gwyn and enter the cave", 0x0b00)
    } else if has_cube {
        to("Return to the king, then climb east to exchange the Cube for Gwyn and enter the cave", THRONE_ROOM)
    } else if page == 9 {
        to("Use Bow on the bars and Dytto on the waterfall to reach the Large Cube", 0x090b)
    } else if met(8) || flag(0x0dbe, 0x10) {
        to("Visit the throne room, then enter the castle sewers for the Large Cube", 0x090b)
    } else if page == 10 {
        to("Defeat the stone titan again, then the mage to free Bow", 0x0a10)
    } else if met(4) || flag(0x0dc3, 0x80) {
        to("Go west of the castle. Use Shade to cross into the Forest Shrine", 0x0a10)
    } else if flag(0x0dc4, 1) {
        to("Open portals in cracks with the armlet and defeat the dragon for Shade", 0x0805)
    } else if flag(0x0dbd, 8) {
        to("Climb to the fortress and beat the stone caterpillar for the warp device", 0x0704)
    } else if flag(0x0dc7, 0x80) {
        to("Leave the cave and climb the mountain to follow Silver Armlet", 0x0610)
    } else if flag(0x0dc6, 0x80) {
        to("Enter the cliff cave. Set the levers left, right, right and beat the stone titan", 0x050a)
    } else if flag(0x0dbc, 0x40) {
        to("Cross the ship and defeat both gargoyles", 0x0401)
    } else if page == 3 {
        to("Clear the enemy base and board the ship", 0x0306)
    } else if met(2) || flag(0x0dbf, 8) {
        to("Melt the ice near the Water Shrine with Efreet. Cross the swamp to the enemy base", 0x0306)
    } else if room == 0x0204 {
        to("Go through the door and beat the swamp monster for Efreet", 0x0206)
    } else if page == 2 {
        to("Clear the Fire Shrine for Efreet", 0x0206)
    } else if met(1) || flag(0x0dbc, 8) {
        if flag(0x0dc4, 0x10) {
            to("Use Dytto's bubble on the northeast waterfall and enter the Fire Shrine", 0x0206)
        } else {
            to("Return to the king. Use Dytto's bubble on the northeast waterfall", THRONE_ROOM)
        }
    } else if page == 1 {
        to("Defeat the crab and meet Dytto", 0x0106)
    } else if page == 0 && !flag(0x0dbc, 1) {
        if room == 0x1b {
            to("Head north to the village and defeat the ogre", 0x0001)
        } else {
            to("Defeat the village ogre, then visit the king to the west for the red key", 0x0001)
        }
    } else if flag(0x0dbf, 1) {
        to("Use the king's red key at the Water Shrine", 0x0106)
    } else {
        to("Visit the king west of the village. Use his red key at the Water Shrine", THRONE_ROOM)
    }
}
