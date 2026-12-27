// SPDX-License-Identifier: GPL-3.0-only
//! Where the hero is: the area or room, the ways out and where they lead, and what lies hidden there. The layout, the ways
//! and the flags come from the running game and the cartridge's own tables; only the names are ours.

use shared::Bytes;

/// The story's flags, a bit each.
pub fn flag(ram: &[u8], n: i32) -> bool {
    ram.u8(0xc500 + (n >> 3)) >> (n & 7) & 1 == 1
}

/// The animals that ever joined, by the game's own numbers.
pub fn joined(ram: &[u8], animal: i32) -> bool {
    ram.u32(0xfe6a) >> animal & 1 == 1
}

/// The same place under another number, once the story has moved on (the cartridge's own list of replacements).
const SAME: [(i32, i32); 20] = [
    (49, 50), (82, 24), (83, 25), (84, 29), (85, 30), (86, 31), (87, 32), (89, 62), (90, 63), (91, 76),
    (92, 72), (93, 73), (94, 74), (95, 75), (96, 77), (97, 79), (102, 27), (138, 18), (139, 1), (140, 88),
];
/// The same place long ago.
const LONG_AGO: [(i32, i32); 22] = [
    (98, 25), (99, 31), (103, 35), (104, 40), (105, 41), (106, 42), (109, 26), (110, 48), (111, 53), (112, 54), (113, 55),
    (114, 56), (115, 20), (116, 65), (117, 66), (118, 108), (119, 1), (131, 30), (133, 7), (134, 38), (135, 43), (136, 44),
];

fn other<const N: usize>(table: &[(i32, i32); N], area: i32) -> Option<i32> {
    table.iter().find(|(from, _)| *from == area).map(|(_, to)| *to)
}

/// One number for a place that has several: what is seen of it is kept under this.
pub fn canon(area: i32) -> i32 {
    if area == 0xffff { 0 } else { other(&SAME, area).unwrap_or(area) }
}

/// One number for a place now and long ago: the ways out are listed by it.
pub fn place_of(area: i32) -> i32 {
    let area = canon(area);
    other(&LONG_AGO, area).unwrap_or(area)
}

const NAMES: &[(i32, &str)] = &[
    (0, "World map"),
    (1, "Soleil Town"),
    (4, "Rafflesia School"),
    (6, "Home"),
    (7, "Church"),
    (8, "Neighbours"),
    (9, "Old man"),
    (10, "House"),
    (13, "House"),
    (16, "Sealed room"),
    (17, "The Shuffler"),
    (18, "Root Temple"),
    (19, "Side course"),
    (20, "Dahlia Valley"),
    (21, "Middle course"),
    (22, "Middle course, end"),
    (23, "Expert course, end"),
    (24, "Iris, north road"),
    (25, "Iris village"),
    (26, "Anemone Beach"),
    (27, "Race track"),
    (28, "Cape Anemone"),
    (29, "Slimes' wood"),
    (30, "Iris, middle road"),
    (31, "Medium Lily"),
    (32, "Great hole"),
    (33, "Expert course"),
    (34, "Hot Daisy"),
    (35, "Desert town"),
    (36, "Babel, the top"),
    (38, "Soleil Castle"),
    (39, "Place of Peace, end"),
    (40, "Camellia, north"),
    (41, "Camellia, south"),
    (42, "Camellia, middle"),
    (43, "Castle, upstairs"),
    (44, "Castle, cells"),
    (45, "Flower garden"),
    (46, "Old lady's house"),
    (47, "Camellia Palace"),
    (48, "Water Lily"),
    (50, "Plaza"),
    (51, "Sword thrower"),
    (52, "Palace, upstairs"),
    (53, "Animals for hire"),
    (54, "Shady's hut"),
    (55, "Elephant's hut"),
    (56, "Monkey's hut"),
    (57, "Octopus pool"),
    (58, "Fortune teller"),
    (59, "Mermaid"),
    (60, "Giant vine"),
    (61, "Peace, halls"),
    (62, "Witch"),
    (63, "Klin"),
    (64, "Peace, sky paths"),
    (65, "Burn Daisy, caves"),
    (66, "Burn Daisy, hall"),
    (67, "Castle Freesia"),
    (68, "Penguins' hall"),
    (69, "Freesia"),
    (70, "Tower of Babel"),
    (71, "Babel, outside"),
    (72, "Boy's house"),
    (73, "Grandma's house"),
    (74, "Animals for hire"),
    (75, "Brownie's hut"),
    (76, "Squirrels' hut"),
    (77, "Slimes' hut"),
    (78, "Slimes' wood"),
    (79, "Slimes' hut"),
    (80, "Prison"),
    (81, "Aroma's hut"),
    (88, "Leviathan"),
    (100, "House"),
    (101, "House"),
    (107, "Treasure room"),
    (108, "Burn Daisy"),
    (120, "Baron"),
    (121, "Black Night"),
    (122, "Sight"),
    (123, "Touch"),
    (124, "Hearing"),
    (125, "Taste"),
    (126, "Smell"),
    (127, "Middle door"),
    (128, "Inside the valley"),
    (129, "The valley's heart"),
    (130, "Animals for hire"),
    (132, "Old home"),
    (137, "House for sale"),
];

pub fn name_of(area: i32) -> &'static str {
    let area = place_of(area);
    NAMES.iter().find(|(n, _)| *n == area).map_or("", |(_, name)| name)
}

pub fn long_ago(area: i32) -> bool {
    other(&LONG_AGO, canon(area)).is_some()
}

/// The name for the head of a page: the past says so.
pub fn title_of(area: i32) -> String {
    format!("{}{}", name_of(area), if long_ago(area) { ", long ago" } else { "" })
}

/// The places on the world map, by the area one enters first: name and pixel, from the cartridge's list of entrances.
const ON_WORLD: [(i32, &str, i32, i32); 12] = [
    (1, "Soleil Town", 292, 412),
    (4, "Rafflesia School", 276, 236),
    (20, "Dahlia Valley", 132, 360),
    (26, "Anemone Beach", 84, 184),
    (34, "Hot Daisy", 236, 84),
    (108, "Burn Daisy", 324, 104),
    (24, "Iris", 388, 140),
    (40, "Camellia Desert", 388, 260),
    (69, "Castle Freesia", 404, 444),
    (18, "Root Temple", 180, 484),
    (71, "Tower of Babel", 468, 316),
    (121, "Black Night", 292, 300),
];
/// Which of the places on the world map an area belongs to.
const REGIONS: &[(i32, &[i32])] = &[
    (1, &[1, 6, 7, 8, 9, 10, 13, 38, 43, 44, 50, 58, 59, 132, 137]),
    (4, &[4, 19, 21, 22, 23, 33, 51]),
    (20, &[20, 46, 128, 129]),
    (26, &[26, 28, 48, 53, 54, 55, 56, 57, 120]),
    (34, &[34]),
    (108, &[108, 65, 66, 17]),
    (24, &[24, 25, 27, 29, 30, 31, 32, 62, 63, 72, 73, 74, 75, 76, 77, 78, 79, 100, 101]),
    (40, &[40, 41, 42, 35, 47, 52, 16, 80, 81, 130]),
    (69, &[69, 67, 68, 107, 18, 88]),
    (71, &[71, 70, 36, 60, 45, 64, 61, 39]),
    (121, &[121, 122, 123, 124, 125, 126, 127]),
];

pub fn region_of(area: i32) -> i32 {
    let area = place_of(area);
    REGIONS.iter().find(|(_, all)| all.contains(&area)).map_or(0, |(first, _)| *first)
}

/// Where on the world map the place of an area lies, and its name.
pub fn on_world(area: i32) -> Option<(&'static str, i32, i32)> {
    let region = region_of(area);
    ON_WORLD.iter().find(|p| p.0 == region).map(|&(_, name, x, y)| (name, x, y))
}

const AREAS: i32 = 141;

pub struct Tables {
    /// Every area's ways in and out: 32 bytes each.
    ways: i32,
    /// Every area's people and things with a script: 8 bytes each.
    people: i32,
    /// Where each area's ways end, for the areas in order: the cartridge keeps no count.
    ends: Vec<i32>,
}

/// The two tables, wherever this version of the cartridge keeps them: the code that reads them names them.
pub fn tables(rom: &[u8]) -> Option<Tables> {
    let length = rom.len() as i32;
    let find = |before: i32, after: &[i32]| {
        let fits = |&at: &i32| rom.u16(at) == before && after.iter().zip(0..).all(|(&word, i)| rom.u16(at + 6 + i * 2) == word);
        (0x200..0x40000).step_by(2).find(fits).map(|at| rom.address(at + 2)).filter(|&at| at > 0 && at < length)
    };
    let ways = find(0x47f9, &[0x3038, 0xfe76, 0xd040, 0xd040, 0x2673, 0, 0xd6c4])?;
    let people = find(0x4df9, &[0x3638, 0xfe76, 0xd643, 0xd643])?;
    let starts: Vec<i32> = (0..AREAS).map(|area| rom.address(ways + area * 4)).collect();
    let end = |&start: &i32| {
        let after = starts.iter().chain([&people]).copied().filter(|&other| other > start).min();
        after.map_or(length - 32, |next| next.min(start + 32 * 32).min(length - 32))
    };
    let ends = starts.iter().map(end).collect();
    Some(Tables { ways, people, ends })
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Room {
    pub area: i32,
    /// The whole area in blocks of 16 pixels.
    pub columns: i32,
    pub rows: i32,
    /// The part of it the camera keeps to, in pixels.
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub height: i32,
}

/// The area under the hero and the room of it the camera keeps to, or none while none is up.
pub fn room_now(ram: &[u8]) -> Option<Room> {
    let area = ram.u16(0xfe76);
    let columns = ram.u16(0xa518) >> 1;
    let rows = ram.u16(0xa51c) + 1;
    if ram.u16(0xac00) == 0 || ram.u16(0xa4d6) != 0 || area >= AREAS || columns < 20 || rows < 14 || columns * rows > 0x2000 {
        return None;
    }
    // The world map keeps no room of its own: all of it is one.
    if area == 0 {
        return Some(Room { area, columns, rows, x: 0, y: 0, width: columns * 16, height: rows * 16 });
    }
    let held = ram.u16(0xa4de) != 0;
    let x = ram.s16(if held { 0xa4f2 } else { 0xa4fa });
    let y = ram.s16(if held { 0xa4f6 } else { 0xa4fe });
    let width = if held { 320 } else { ram.s16(0xa4fc) - x + 320 };
    let height = if held { 224 } else { ram.s16(0xa500) - y + 224 };
    let fits = x >= 0 && y >= 0 && width >= 320 && height >= 224 && x + width <= columns * 16 && y + height <= rows * 16;
    fits.then_some(Room { area, columns, rows, x, y, width, height })
}

impl Room {
    fn holds(&self, x: i32, y: i32) -> bool {
        x >= self.x && y >= self.y && x < self.x + self.width && y < self.y + self.height
    }
}

/// The things of one type the game has placed: their pixel and their number.
fn placed(ram: &[u8], kind: i32) -> impl Iterator<Item = (i32, i32, i32)> + '_ {
    let all = (0..=ram.u16(0xb558).min(127)).map(|i| 0x2800 + i * 8);
    all.filter(move |&at| ram.u16(at) == kind).map(|at| (ram.u16(at + 2), ram.u16(at + 4), ram.u16(at + 6)))
}

#[derive(Clone, Debug, PartialEq)]
pub struct Way {
    pub x: i32,
    pub y: i32,
    /// Where it leads (`place_of`), 0 for the world map.
    pub to: i32,
    pub name: &'static str,
    /// The one the story takes.
    pub go: bool,
}
say::fields!(Way { x, y, to, name, go });

/// The ways out of the room, from the pixel of the room's own corner.
pub fn ways(rom: &[u8], ram: &[u8], t: &Tables, r: &Room) -> Vec<Way> {
    if r.area == 0 {
        return Vec::new();
    }
    let list = rom.address(t.ways + r.area * 4);
    let way = |(x, y, index): (i32, i32, i32)| {
        let at = list + index * 32;
        let [width, height, to] = [6, 8, 12].map(|n| rom.u16(at + n));
        if width == 0 || height == 0 || !r.holds(x, y) {
            return None;
        }
        let place = place_of(to);
        // A stair or a cave mouth to another part of the same area has no name of its own.
        let name = if place == place_of(r.area) { "" } else { name_of(to) };
        let (x, y) = ((x + width / 2).min(r.x + r.width) - r.x, (y + height / 2).min(r.y + r.height) - r.y);
        Some(Way { x, y, to: place, name, go: false })
    };
    placed(ram, 1).filter_map(way).collect()
}

/// The first place to go for `goal`, from the cartridge's own ways between areas; 0 out to the world map, none when not
/// known.
pub fn first_step(rom: &[u8], t: &Tables, from: i32, goal: i32) -> Option<i32> {
    if region_of(from) != region_of(goal) {
        return Some(0);
    }
    let (start, end) = (place_of(from), place_of(goal));
    if start == end {
        return None;
    }
    let mut before = std::collections::HashMap::from([(start, -1)]);
    let mut line = std::collections::VecDeque::from([start]);
    while let Some(area) = line.pop_front() {
        let mut at = rom.address(t.ways + area * 4);
        let past = t.ends.get(area as usize).copied().unwrap_or(0);
        while at < past {
            let to = place_of(rom.u16(at + 12));
            let open = rom.u16(at + 6) != 0 && to != 0 && to < AREAS && !before.contains_key(&to);
            at += 32;
            if !open {
                continue;
            }
            before.insert(to, area);
            if to != end {
                line.push_back(to);
                continue;
            }
            let mut step = to;
            while before[&step] != start {
                step = before[&step];
            }
            return Some(step);
        }
    }
    None
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Kind {
    Apple,
    Bag,
    Chest,
    Animal,
}

impl say::Say for Kind {
    fn say(&self, at: &str, out: &mut String) {
        ["apple", "bag", "chest", "animal"][*self as usize].say(at, out);
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Thing {
    pub kind: Kind,
    pub x: i32,
    pub y: i32,
    pub name: &'static str,
}
say::fields!(Thing { kind, x, y, name });

/// Area, pixel, the flag that says it is taken, name.
const CHESTS: [(i32, i32, i32, i32, &str); 6] = [
    (4, 584, 168, 22, "Bronze medal"),
    (22, 440, 368, 139, "Silver medal"),
    (23, 1832, 200, 140, "Gold medal"),
    (107, 248, 72, 104, "Giant seed"),
    (98, 384, 168, 174, "Magic Shoes"),
    (47, 552, 704, 185, "Awakening powder"),
];
/// Where each animal joins: area, pixel, the animal's number. The ones for hire come back each time.
const ANIMALS: [(i32, i32, i32, i32, &str); 12] = [
    (1, 1864, 416, 6, "Mac"),
    (57, 160, 144, 9, "Chilly"),
    (65, 1872, 800, 15, "Cecil"),
    (27, 480, 112, 10, "Flash"),
    (62, 216, 320, 16, "Pieces"),
    (41, 1008, 528, 11, "Dippy"),
    (69, 464, 352, 8, "Inferno"),
    (88, 168, 40, 13, "Leviathan"),
    (99, 472, 360, 17, "Rio"),
    (16, 160, 40, 7, "Moa"),
    (116, 1792, 320, 12, "Dodo"),
    (137, 160, 104, 14, "Wong"),
];

/// The script's cases in order, each with the one flag it waits for: the last one before the end is the apple, not taken yet.
fn apple_there(rom: &[u8], ram: &[u8], script: i32) -> bool {
    let cases = (0..).map(|n| script + n * 10).take_while(|&at| rom.u16(at) == 1);
    let mut due = cases.filter(|&at| i32::from(flag(ram, rom.u16(at + 2))) == rom.u16(at + 4));
    due.next().is_some_and(|at| rom.u16(at + 10) == 0xffff)
}

/// What the room still hides, from the room's own corner.
pub fn things(rom: &[u8], ram: &[u8], t: &Tables, r: &Room) -> Vec<Thing> {
    let mut out = Vec::new();
    if r.area == 0 {
        return out;
    }
    let mut add = |kind, x, y, name| {
        if r.holds(x, y) {
            out.push(Thing { kind, x: x - r.x, y: y - r.y, name });
        }
    };
    let people = rom.address(t.people + r.area * 4);
    for (x, y, index) in placed(ram, 0x16) {
        let entry = people + index * 8;
        // Picture $70 is the Apple of Life. Until its trick is done, the cartridge parks one in the area's corner.
        if rom.u8(entry + 7) != 0x70 || (x <= 16 && y <= 16) {
            continue;
        }
        if apple_there(rom, ram, rom.address(entry)) {
            add(Kind::Apple, x, y, "Apple of Life");
        }
    }
    for (x, y, index) in placed(ram, 0x75) {
        if ram.u8(0xfe8a + (index >> 3)) >> (index & 7) & 1 == 0 {
            add(Kind::Bag, x, y, "30 malins");
        }
    }
    let area = canon(r.area);
    for &(_, x, y, _, name) in CHESTS.iter().filter(|c| c.0 == area && !flag(ram, c.3)) {
        add(Kind::Chest, x, y, name);
    }
    for &(_, x, y, _, name) in ANIMALS.iter().filter(|a| a.0 == area && !joined(ram, a.3)) {
        add(Kind::Animal, x, y, name);
    }
    if area == 71 && flag(ram, 113) && !flag(ram, 115) {
        add(Kind::Animal, 256, 704, "Pieces");
    }
    out
}

/// The names on the world map, where the hero has seen the land.
pub fn world_names(ram: &[u8], seen: impl Fn(i32, i32) -> bool) -> Vec<Way> {
    let known = ON_WORLD.iter().filter(|&&(to, _, x, y)| seen(x >> 4, y >> 4) && (to != 121 || flag(ram, 293)));
    known.map(|&(to, name, x, y)| Way { x, y, to, name, go: false }).collect()
}

/// The golden apples and the money bags: found and all of them.
pub fn found(ram: &[u8]) -> [(usize, usize); 2] {
    const APPLES: [i32; 15] = [60, 119, 357, 365, 366, 367, 369, 370, 371, 372, 373, 374, 375, 376, 377];
    const BAGS: i32 = 28;
    let apples = APPLES.iter().filter(|&&f| flag(ram, f)).count();
    let bags = (0..BAGS).filter(|&i| ram.u8(0xfe8a + (i >> 3)) >> (i & 7) & 1 == 1).count();
    [(apples, APPLES.len()), (bags, BAGS as usize)]
}
