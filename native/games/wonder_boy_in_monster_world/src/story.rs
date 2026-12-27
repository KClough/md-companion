// SPDX-License-Identifier: GPL-3.0-only
//! The next step of the story, read from the game's own marks and Shion's place, so that a loaded state shows its own.
//! Holds spoilers. All addresses are of the US/Europe build's work RAM.

use crate::builds::Build;
use crate::layer::{self, Which};
use shared::Bytes;

pub const HEALTH: usize = 0xda00;
pub const LARGEST: usize = 0x9f00;
/// Four bytes, one per kind (sword, armour, shield, boots): bit n owns the kind's thing n.
pub const OWNED: usize = 0x95ca;
/// Four bytes: the thing worn of each kind, 0 to 7; bit 7 none.
pub const WORN: usize = 0x95ce;
pub const USES_FULL: usize = 0x95be;
/// Two bytes: the A+left and A+right slots: 0 to 5 a magic, 8 to 11 a potion, 12 the Ocarina, $FF none.
pub const SLOTS: usize = 0x9f10;
/// A count each of things $30 to $3B.
pub const ITEMS: usize = 0x958c;
pub const OCARINA: usize = 0x9598;
/// Alsedo's talks, Myconid, Purapril's events and the return to the queen.
const ALSEDO: usize = 0x9997;
pub const MYCONID: usize = 0x99c4;
pub const PURAPRIL: usize = 0x99c5;
const QUEEN_RETURN: usize = 0x99c9;
pub const HOTTA: usize = 0x99c6;
const SMITH: usize = 0x99c7;
/// Bit 4: the small form.
pub const FORM: usize = 0x9ef1;
const DOORS: usize = 0x99c8;
const TORCHES: usize = 0x9992;
const RUINS: usize = 0x9993;
pub const CHESTS: usize = 0x99ba;
/// Bridge switches in the pyramid, and the chest above the lower conveyor.
const PYRAMID: usize = 0x9995;
pub const PYRAMID_CHESTS: usize = 0x99c9;
/// The two heads' health words, four bytes apart.
pub const TWINS: i32 = 0xda40;
/// Bit 4 inside a house or shop, bit 3 while someone talks.
pub const PLACE: usize = 0x9659;
pub const AREA: usize = 0x9668;
pub const ROOM: usize = 0x9669;

fn word(ram: &[u8], at: impl TryInto<i32>) -> i32 {
    ram.u16(at.try_into().unwrap_or(0))
}

/// Shion's place in the room, in pixels: his entity's x and y less the pixel space's origin ($9EEE).
pub fn shion_at(ram: &[u8]) -> [i32; 2] {
    let entity = ram.u16(0x9eee);
    [ram.u16((entity - 0x3800) & 0xffff) - 0x1000, ram.u16((entity - 0x3700) & 0xffff) - 0x1000]
}

fn block(build: &Build, rom: &[u8], ram: &[u8], x: i32, y: i32) -> i32 {
    layer::block(build, rom, ram, Which::Room, x, y)
}

/// The next locked music door in Alsedo Cave; 0 when all three are open. Its top left block becomes $10 when the tune
/// succeeds.
pub fn music_door(build: &Build, rom: &[u8], ram: &[u8]) -> Option<usize> {
    if ram[AREA] != 3 || ram[ROOM] != 0 {
        return None;
    }
    for (n, [x, y], shut) in [(1, [28, 4], 0x300), (2, [60, 9], 0x302), (3, [18, 18], 0x304)] {
        match block(build, rom, ram, x, y) {
            found if found == shut => return Some(n),
            0x10 => {}
            _ => return None,
        }
    }
    Some(0)
}

fn end_goal(ram: &[u8], area: i32, room: i32) -> Option<&'static str> {
    let sword = ram[OWNED];
    let boots = ram[OWNED + 3];
    if sword & 1 != 0 {
        if ram[OWNED + 2] & 1 != 0 {
            return Some("Beat the Demon King. Go west from the star building, win four rematches and climb to hit BioMeka's open eye");
        }
        if ram[OWNED + 1] & 1 != 0 {
            return Some("Climb east and ride the first rope up for the Legend Shield");
        }
        if boots & 1 != 0 {
            return Some("Ride the cart again, jump to the west chain and cross the spikes for Legend Armor");
        }
        return Some("Enter the star building atop Purapril Tower. Go east to Nightmare Castle and ride the carts for Legend Boots");
    }
    if ram[SMITH] & 0x40 != 0 {
        return Some("Return to Begonia's smith for the Legend Sword");
    }
    if ram[SMITH] & 0x20 != 0 {
        return Some("Speak to the Elder Dragon in Begonia, then return to the smith");
    }
    if ram[ITEMS + 9] != 0 {
        return Some("With the Fire Urn, visit Begonia's smith, the elder, then the smith for the Legend Sword");
    }
    if ram[ITEMS + 8] != 0 {
        if sword & ram[OWNED + 1] & ram[OWNED + 2] & boots & 0x80 == 0 {
            return Some("Complete the Pygmy set. Armor near Alsedo, Sword at sea, Shield in the pyramid, Boots in the Ice Palace");
        }
        if ram[FORM] & 0x10 != 0 {
            return Some("Take the tiny east door. Work the volcano switches and beat Tyrant Dragon for the Fire Urn");
        }
        return Some("Visit Begonia's elder, then the birdman. Shrink on the rainbow floor and cross the volcano for the Fire Urn");
    }
    // Each socket keeps its own bit after taking the gem, in either order.
    let sockets = ram[DOORS] & 0x0c;
    if sockets == 0x0c {
        return Some("Enter the central door and ride the lift to Ice Bomber for the Old Axe");
    }
    let gold = ram[ITEMS + 6] != 0;
    let blue = ram[ITEMS + 7] != 0;
    if sockets & 4 != 0 && blue {
        return Some("Place the Blue Gem in the other dragon socket");
    }
    if sockets & 8 != 0 && gold {
        return Some("Place the Gold Gem in the other dragon socket");
    }
    if gold && blue {
        return Some("Use both gems at the dragon sockets. Take the lift and beat Ice Bomber for the Old Axe");
    }
    if blue || sockets & 8 != 0 {
        return Some("Jump to the ladder, slide down and beat the gorilla for the Gold Gem");
    }
    if boots & 0x80 != 0 {
        return Some("West of the east tower, beat the bear and climb for the Blue Gem");
    }
    if ram[HOTTA] & 8 != 0 {
        return Some("Recruit Shabo in Childam and beat the east tower gorilla in the Ice Palace for Pygmy Boots");
    }
    if area == 12 && room == 4 {
        return Some("Jump up to the left door for Purapril");
    }
    if area == 12 {
        return Some("Take the high west door in Begonia back to Purapril");
    }
    if area == 5 && room == 0 {
        return Some("Return to the tower and enter the sewers for Childam");
    }
    if area == 4 {
        return Some("Head east in the sewer. Cross the shallows and turn west to Childam");
    }
    Some("Pass the ice seal, recruit Shabo in Childam and beat the east tower gorilla in the Ice Palace for Pygmy Boots")
}

/// The same beaches and sewer rooms are crossed both ways, so what is owned decides.
fn sea_goal(build: &Build, rom: &[u8], ram: &[u8], area: i32, room: i32) -> Option<&'static str> {
    let [x, y] = shion_at(ram);
    let armor = ram[OWNED + 1] & 0x80 != 0;
    let sword = ram[OWNED] & 0x80 != 0;
    let amulet = ram[ITEMS + 2] != 0;
    let oasis = ram[OWNED + 3] & 4 != 0;
    if oasis && ram[PURAPRIL] & 0x20 != 0 {
        if area == 6 && room == 1 {
            return Some("Take the stump shortcut back to Purapril for the desert");
        }
        if area == 5 && room == 0 && y > 160 {
            return Some("Climb the right ladder, then the left ladder to the shop");
        }
        let sun = ram[ITEMS + 3] != 0;
        if ram[ITEMS + 5] != 0 {
            let shield = ram[OWNED + 2] & 0x80 != 0;
            if area == 12 {
                if room == 6 || room <= 1 {
                    return Some("Go right uphill past the rolling rocks to Begonia");
                }
                if room == 4 {
                    return Some("Jump up to the left door for Purapril");
                }
                if room == 2 || room == 3 {
                    if room == 3 {
                        return Some("Talk to the Elder Dragon on the right for the Bracelet");
                    }
                    return if word(ram, HEALTH) < word(ram, LARGEST) { Some("Rest at the inn left of the middle ladder, then take the southeast door") } else { Some("Use the southeast door to visit the Elder Dragon") };
                }
            }
            if area == 10 && room == 3 {
                return if shield { Some("Use the western door for the ropes up to the bird") } else { Some("Enter the eastern door for the Pygmy Shield") };
            }
            if area == 11 {
                if room == 8 && x > 336 {
                    return Some("Go back through the door on the right");
                }
                if room == 8 {
                    return Some("Jump up the middle platforms and press Up on the bird");
                }
                if room == 3 {
                    if y < 96 && x < 560 { return if ram[USES_FULL + 3] != 0 { Some("Exit on the right and ride the lift") } else { Some("Open the magic chest on the left") }; }
                    return if ram[USES_FULL + 3] != 0 { Some("Ride the lift and jump right at the top") } else { Some("Press Up at the right wall beside the lift for a hidden chest") };
                }
                if room == 0 && x > 1248 { return if shield { Some("Go back outside and head west") } else { Some("Open the chest on the left for the Pygmy Shield") }; }
                if (room == 0 && x < 272) || room == 1 || room == 2 {
                    return Some("Climb the ropes, jumping right to the next rope");
                }
                if room == 0 {
                    return Some("Go east to the exit and wear Oasis Boots outside");
                }
            }
        }
        if area == 10 && (room == 2 || room == 7) {
            if room == 7 {
                return if sun { Some("Swim back under the wall and up the left shaft to the ladder") } else { Some("Swim down the right shaft, left above the spikes and up for the Sun Key") };
            }
            if sun {
                return Some("Climb both ladders and put the Oasis Boots back on for the desert");
            }
            if ram[USES_FULL + 4] == 0 && y < 160 {
                return Some("Jump left from high on the ladder for the Shield chest");
            }
            if ram[WORN] != 5 || ram[WORN + 3] != 3 {
                return Some("Equip the Trident and Marine Boots for the water below");
            }
            return Some("Go down the well and dive into the opening on the left");
        }
        if area == 10 && room == 3 && !sun {
            return Some("Climb down the ladder in the well for Shield magic and the Sun Key");
        }
        if area == 10 && room == 3 && sun {
            return Some("Head east to the pyramid and use the middle door on this screen");
        }
        if area == 11 && sun {
            if ram[ITEMS + 4] == 0 {
                if room == 0 || room == 1 {
                    return Some("Climb the rope above the door past the arrows");
                }
                if room == 2 {
                    return Some("Go left at the top of the rope for the Moon Key");
                }
            } else if room == 2 {
                if ram[PYRAMID] & 1 != 0 {
                    return Some("Cross the bridge to the left and drop down");
                }
                if y > 210 {
                    return Some("Go left and jump onto the switch to make a bridge");
                }
                return Some("Jump right over the rope, cross the conveyor and drop down");
            } else if room == 1 {
                if y < 190 && ram[PYRAMID] & 2 == 0 {
                    return if ram[PYRAMID_CHESTS] & 1 != 0 { Some("Head right against the conveyor to the next switch") } else { Some("Ride the conveyor to the chest on the left") };
                }
                if y < 190 {
                    return Some("Cross the bridge east and drop at the far end");
                }
                if ram[PYRAMID] & 1 == 0 {
                    return Some("Go west past the mummies and jump on the third switch");
                }
                return Some("Cross left over the spikes and drop down");
            }
            // Room 11/0 also contains the other pyramid entrances. Plane A walls flank the shaft at columns 16 and 26.
            if room == 0 && x >= 17 * 16 && x < 26 * 16 {
                return if block(build, rom, ram, 20, 8) == 0 { Some("Drop down the open shaft") } else { Some("Jump on the switch and drop down the shaft") };
            }
            if room == 3 {
                return Some("Jump up the step and go right to the falling ceiling");
            }
            if room == 4 {
                return Some("Duck under the ceiling and jump right as it rises");
            }
            if room == 5 {
                return Some("Crouch and strike the guards' feet, then use the right door");
            }
            if room == 6 {
                return Some("Read the choices each time. Get four of five right to pass");
            }
            if room == 8 {
                return Some("Open the chest to the left for the Star Key");
            }
        }
        if (area == 5 && matches!(room, 0 | 1 | 3)) || (area == 10 && matches!(room, 0 | 1 | 5)) {
            if ram[WORN + 3] != 2 {
                return Some("Put on the Oasis Boots before crossing the desert");
            }
            if area == 5 {
                return Some("Go right past the inn and out to Maugham Desert");
            }
            if room == 5 {
                return Some("Head east past the scorpions to the moving sand");
            }
            if room == 0 {
                return if x < 660 && ram[USES_FULL + 1] == 0 { Some("Follow the slope down into the sand pit") } else { Some("Go east to the well and climb down the ladder") };
            }
            if room == 1 {
                if x < 384 {
                    return Some("Strike the bats in the shaft and climb the moving platforms");
                }
                if ram[USES_FULL + 1] != 0 {
                    return Some("Go back left across the belts to the bat shaft");
                }
                return Some("Ride the lift and jump right across two short conveyors for Quake");
            }
        }
    }
    if area == 1 && armor && matches!(room, 3 | 4 | 6 | 7) {
        return Some("Dive right of the chest and retrace the tunnel east to Alsedo");
    }
    if area == 1 && room == 3 && x >= 1072 && x < 1232 && y >= 96 {
        return Some("Clear the monkey and open the Pygmy Armor chest under the roof");
    }
    if area == 1 && room == 7 {
        return Some("Swim up over the barrier, then take the low tunnel one shelf above the seabed");
    }
    if area == 1 && room == 6 {
        if x >= 1488 && y >= 320 {
            return Some("Backtrack east, then cross one shelf higher for the guarded chest");
        }
        if x >= 1280 {
            return Some("Follow the sloping wood down and swim west along the seabed");
        }
        if x >= 1040 {
            return Some("Rise one shelf, turn right and swim up to the Pygmy Armor");
        }
    }
    if area == 2 && armor {
        if room == 0 {
            return Some("Press Up between the statues in Alsedo");
        }
        if room == 1 {
            return Some("Jump left to the tree ladder");
        }
        if room == 3 {
            return Some("Take the door at the foot of the ladder");
        }
        if room == 4 {
            return Some("Go west into the sewers");
        }
    }
    if area == 4 && matches!(room, 0 | 8 | 6 | 7) {
        if room == 6 {
            return Some("Climb the staggered platforms on the left");
        }
        if room == 7 {
            return Some("Dive under the little platform in the western pool with the Trident");
        }
        return Some("Go west through the sewers to the pool near the knight");
    }
    if area == 8 {
        if room == 0 {
            return Some("Swim east past the spiked balls to the open sea");
        }
        if !sword && (room == 3 || room == 1) {
            return Some("Surface near the west wall and jump left across the platforms");
        }
        if !sword && room == 7 {
            return Some("Defeat the crabs and open the Pygmy Sword chest on the left");
        }
        if amulet {
            if room == 8 { return if x >= 384 { Some("Press Up left of the chest to return to the palms") } else { Some("Go left to the sea with the Amulet") }; }
            return Some("Dive at the east end of the sea and go right along the bottom into the shrine");
        }
        if room == 8 { return if x >= 384 { Some("Open the Amulet chest on the right") } else { Some("Press Up between the two pairs of palms") }; }
        return Some("Head east past the hut to the four palms for the Amulet");
    }
    if area == 9 {
        if room == 1 {
            return Some("Swim right into the shrine and stay in the top passage");
        }
        let globes = ram[RUINS];
        if room == 2 {
            if globes & 1 == 0 {
                return Some("Pass the first shaft and strike the red globe in the upper passage");
            }
            if globes & 2 == 0 {
                return Some("Sink to the lowest passage and strike the globe near the ceiling");
            }
            if ram[CHESTS] & 0x20 == 0 {
                return Some("Take the middle passage east for a heart");
            }
            return Some("Swim over the wall to the first shaft, sink past the fans and go left");
        }
        if room == 3 {
            if globes & 4 == 0 {
                return Some("Break the red globe above the junction");
            }
            if globes & 8 == 0 {
                return Some("Go down at the junction and right for the lower globe");
            }
            if ram[USES_FULL + 5] == 0 {
                return Some("Swim west and take the upper passage to the Return chest");
            }
            return Some("Backtrack to the junction and descend past the stopped fans");
        }
        if room == 4 {
            return Some("Follow the long passage right past the fans");
        }
        if room == 7 {
            return Some("Follow the winding passage and swim up the left shaft");
        }
        if room == 6 {
            return Some("Go right and dive at the end of the dry passage");
        }
        if room == 5 || room == 8 {
            if oasis {
                return Some("Cast Return to go back to the last inn");
            }
            if ram[PURAPRIL] & 0x20 != 0 {
                return if room == 8 { Some("Go left and swim back up for the Oasis Boots") } else { Some("Climb back to the high shaft and take the next passage down for the Oasis Boots chest") };
            }
            if room == 8 {
                return Some("Go right to Poseidon");
            }
            if globes & 0x10 != 0 {
                return Some("Drop through the opening on the left for Poseidon");
            }
            if x < 320 && y >= 336 {
                return Some("Defeat the giant fish to open the floor");
            }
            return Some("Take the bottom passage left and follow the bends past the squids");
        }
    }
    None
}

/// The Ruins' switches reset on leaving: later journeys are told by what is owned.
fn ruins_goal(build: &Build, rom: &[u8], ram: &[u8], area: i32, room: i32) -> Option<&'static str> {
    if ram[OWNED] & 0x20 != 0 {
        if let Some(next) = sea_goal(build, rom, ram, area, room) {
            return Some(next);
        }
        if area == 7 && room == 10 {
            return Some("With the Trident, take the middle door");
        }
        if area == 7 && room == 11 {
            return Some("Take the right door out of the Ruins");
        }
        if area == 6 && room == 4 {
            return Some("Jump up to the right door to Purapril");
        }
        if area == 5 && room == 0 {
            return Some("Climb to the inn level and leave town on the left");
        }
        if area == 5 && room == 2 {
            return Some("Go west across the bridge to the castle gate");
        }
        if area == 1 && room == 1 {
            return Some("Go right to the beach");
        }
        if area == 1 && room == 2 {
            if ram[WORN] != 5 {
                return Some("Equip the Trident to swim");
            }
            if ram[WORN + 3] != 3 {
                return Some("Put on Marine Boots for the sea");
            }
            return Some("Enter the water to the right");
        }
        if area == 1 && room == 5 {
            return Some("Swim east under the wooden platforms towards Alsedo");
        }
        if area == 1 && room == 6 {
            return Some("Swim east and surface through the gap between the islands");
        }
        if area == 1 && room == 3 {
            return Some("Jump east over the wooden roof towards Alsedo");
        }
        if area == 1 && room == 4 {
            return Some("Dive on the Alsedo side for the Pygmy Armor");
        }
        if area == 6 && room == 2 {
            return Some("Go west to Lilypad for the beach trip");
        }
        if area == 6 && room == 1 {
            if ram[OWNED + 3] & 8 == 0 {
                return Some("Buy Marine Boots for 300 gold at the east shop");
            }
            if ram[PLACE] & 0x10 == 0 {
                return Some("Take the stump shortcut to Purapril for the beach");
            }
        }
        return None;
    }
    if area == 6 {
        if matches!(room, 5 | 6 | 8) {
            return Some("Return east to Lilypad and rest at the inn");
        }
        if room != 1 && room != 2 {
            return None;
        }
        if ram[HOTTA] & 0x20 == 0 {
            return Some("Rest in Lilypad and speak to Hotta's sister by the east exit");
        }
        if room == 1 {
            return Some("Leave Lilypad to the right with Hotta");
        }
        return if ram[PURAPRIL] & 0x10 != 0 { Some("Press Up at the Ruins door") } else { Some("Wait for Hotta to break the wall east of Lilypad") };
    }
    if area != 7 {
        return None;
    }
    let switches = ram[RUINS];
    let heart = ram[CHESTS] & 8 != 0;
    let shield = ram[OWNED + 2] & 0x10 != 0;
    match room {
        0 => {
            if switches & 1 == 0 {
                return Some("Jump onto the raised switch to the left in the dark");
            }
            if ram[ITEMS + 1] == 0 {
                return Some("Go left through the opening to the giant bat");
            }
            if heart || switches & 8 != 0 {
                return Some("Go right to the silver blocks");
            }
            if shion_at(ram)[0] > 640 { Some("Jump on the upper switch on the right") } else { Some("Go right and descend the ladder beside the switch") }
        }
        2 => {
            if ram[ITEMS + 1] != 0 { Some("Take the Lamp back to the right and descend the ladder") } else { Some("Fight the giant bat for the Lamp. Use Fire Storm if available") }
        }
        1 => {
            if heart { Some("Head left and jump onto the ladder over the pit") } else { Some("Follow the boulder slope down and take the low path right") }
        }
        4 => {
            if heart {
                return Some("Head left on the lower floor to the boulder slope");
            }
            if switches & 8 == 0 {
                return Some("Climb the right ladder, then go left to the upper switch");
            }
            if ram[DOORS] & 0x10 != 0 { Some("Enter Hotta's door before the weak floor") } else { Some("Cut the silver blocks and wait for Hotta to open the wall") }
        }
        13 => {
            if heart { Some("Go back and drop through the floor right of the door") } else { Some("Open the chest on the left for another heart") }
        }
        7 => {
            Some("Climb between arrow volleys and enter the top left door")
        }
        8 => {
            if shield {
                return Some("Go right past the spears towards the torches");
            }
            if ram[DOORS] & 2 != 0 {
                return Some("Press Up at the hidden door for the Hard Shield");
            }
            if ram[MYCONID] & 0x10 == 0 {
                return Some("Climb the steps on the right to the chest above the skulls");
            }
            if switches & 4 == 0 {
                return Some("Ride the left platforms to the right half of the crumbling pillar");
            }
            if shion_at(ram)[1] >= 288 { Some("Jump on the last blocks and go left with Hotta") } else { Some("Climb again, cut the silver blocks and go right") }
        }
        9 => {
            Some("Drop below the high exit door to the spears")
        }
        5 => {
            if shield { Some("Jump onto the narrow switch beyond the ceiling spears") } else { Some("Go left past the spears for the Hard Shield") }
        }
        12 => {
            if !shield {
                return Some("Open the Hard Shield chest to the left");
            }
            if ram[WORN + 2] == 4 { Some("Return east past the traps with the shield") } else { Some("Equip the Hard Shield before going back") }
        }
        6 => {
            if ram[TORCHES] & 0x80 != 0 { Some("Drop into the pit right of the fourth torch") } else { Some("From the left, press the torch switches in order 2, 3, 1, 4") }
        }
        10 => {
            if word(ram, TWINS) == 0 && word(ram, TWINS + 4) == 0 {
                return Some("Open the Trident chest on the left");
            }
            Some("Block small stones, jump the boulders and strike both heads")
        }
        _ => None,
    }
}

/// The next step. Read anew from memory each time, so a loaded state shows its own.
pub fn route_goal(build: &Build, rom: &[u8], ram: &[u8]) -> Option<&'static str> {
    let [area, room] = [i32::from(ram[AREA]), i32::from(ram[ROOM])];
    // Anything only the last part of the story gives.
    let late = [ram[ITEMS + 8], ram[ITEMS + 9], ram[ITEMS + 10], ram[HOTTA] & 8, ram[OWNED + 3] & 0x80, ram[DOORS] & 0x0c,
        ram[SMITH] & 0x60, ram[OWNED] & 1];
    if late.iter().any(|&mark| mark != 0) {
        return end_goal(ram, area, room);
    }
    if ram[PURAPRIL] & 8 != 0 {
        if ram[PURAPRIL] & 1 != 0 {
            return ruins_goal(build, rom, ram, area, room);
        }
        if area == 4 && room == 2 {
            return Some("Visit the princess on the right, then return to the tower");
        }
        if area == 4 && room == 5 {
            return Some("Descend to the left door above the sewer entrance");
        }
        if area == 5 && room == 1 {
            return Some("Walk left into Purapril");
        }
        if area == 5 && room == 0 {
            return Some("East inn for rest. Take the ladder to the southwest exit");
        }
        if area == 6 {
            if room == 1 {
                return Some("Leave Lilypad to the left to find Hotta");
            }
            if room == 8 || room == 6 {
                return Some("Go west past the axe throwers to Hotta");
            }
            if room == 5 {
                return Some("Drop down and fight the captors around the fire");
            }
            if matches!(room, 0 | 3 | 7 | 2) {
                return Some("Cross the jungle to the left for Lilypad");
            }
        }
        return None;
    }
    if ram[PURAPRIL] & 2 != 0 {
        if area != 4 {
            return None;
        }
        if room == 1 {
            return Some("Jump up the step and take the left door");
        }
        if room == 5 {
            return Some("Climb the tower. Jump and hold Up at the last ladder");
        }
        if room == 2 {
            return Some("Speak to the first woman on the right to open the town door");
        }
        return None;
    }
    if ram[QUEEN_RETURN] & 0x40 != 0 {
        if area == 2 {
            return Some("Descend the tree ladder and enter the door below");
        }
        if area == 4 { return if room == 1 { Some("Crouch and strike the knight's feet") } else { Some("Head west through the sewers to the knight") }; }
        return None;
    }
    if ram[MYCONID] & 0x80 != 0 {
        if area == 3 && room == 1 {
            return Some("Leave by the entrance");
        }
        if area == 3 && room == 2 {
            return Some("Take the right door back to the forest");
        }
        if area == 2 {
            return Some("Return to the queen in Alsedo");
        }
        return None;
    }
    if area == 2 {
        if ram[ALSEDO] & 0x40 == 0 {
            return Some("Go through the statues and speak to the queen");
        }
        if ram[ALSEDO] & 0x20 == 0 {
            return Some("Visit Sonia in the house east of the statues");
        }
        return Some("Head east through the forest to Alsedo Cave");
    }
    if area == 3 && room == 1 {
        return Some("Strike the Myconid as it lands, then open the chest");
    }
    if area == 0 || (area == 1 && room == 0 && ram[USES_FULL] == 0) {
        return Some("Visit the old woman in the first stump to the right for Fire Storm");
    }
    if area == 1 {
        return Some("Head right past the castle gate and cross the beach to Alsedo");
    }
    let door = music_door(build, rom, ram)?;
    if door == 0 {
        return Some("Boss door at the lower left");
    }
    if ram[OCARINA] == 0 {
        return Some("Find the Ocarina below the first door");
    }
    if ram[SLOTS] != 12 && ram[SLOTS + 1] != 12 {
        return Some("Equip the Ocarina under Item");
    }
    // The notes each door asks for.
    Some(["Door 1   B A B A B C B", "Door 2   A B C B C A B", "Door 3   A C C A B A B"][door - 1])
}
