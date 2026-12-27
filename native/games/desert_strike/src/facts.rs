// SPDX-License-Identifier: GPL-3.0-only
//! Where the Strike games keep what their widescreen and pages read. The two games share their code, at other places and
//! with records of other sizes. RAM places are offsets into work RAM.

pub struct Strike {
    pub level: LevelFacts,
    pub objects: ObjectFacts,
    pub helicopter: HelicopterFacts,
    pub sprites: SpriteFacts,
    pub pause: PauseFacts,
    pub status: StatusFacts,
    /// The game's own look, on its pause screen.
    pub style: mdpages::gamestyle::StyleFacts,
    /// In flight, as far as work RAM tells.
    pub flying: fn(ram: &[u8]) -> bool,
}

pub struct LevelFacts {
    /// ROM: a long for each campaign, the level header.
    pub list: i32,
    pub layout: Layout,
    /// The name-table entry for byte 0 of a piece made of bytes: a plain cell.
    pub byte_zero: i32,
    /// Where the terrain's tiles lie at a campaign's start, for a level read without work RAM: what is added to a word
    /// cell and to a byte cell. None: they can lie anywhere.
    pub start: Option<(i32, i32)>,
    pub campaigns: i32,
    /// RAM: the campaign, a word.
    pub campaign: i32,
    /// RAM: words that follow the world position of the console's top-left corner, 64 pixels before it.
    pub camera_x: i32,
    pub camera_y: i32,
    pub colours: Colours,
}

/// How the level header places the level's pieces.
#[derive(Clone, Copy, PartialEq)]
pub enum Layout {
    /// +$62 a long to records of 16 bytes: the piece, then its rectangle in cells, y0, x0, y1, x1.
    Table,
    /// +$5C a long to a grid of longs, each a piece, row by row; +$C and +$E the level's height and width in cells.
    Grid,
}

/// The level's four palette lines.
pub enum Colours {
    /// At the long at this offset of the level header.
    Header(i32),
    /// ROM: two lists of longs, `full` to the four lines, `first` to a line that then replaces the first; RAM: the word
    /// that picks the entry.
    Lists { full: i32, first: i32, index: i32 },
}

pub const CAMERA_OFFSET: i32 = 64;
/// The plane that shows the terrain is B; the structures stand on A.
pub const TERRAIN: usize = 1;
/// The place in video memory of a tile set that is always loaded.
pub const FIXED_BASE: i32 = 0x34;

pub struct ObjectFacts {
    /// RAM: a long, the end of the structures; a long, the first of the things; the first structure.
    pub structures_end: i32,
    pub things_start: i32,
    pub structures: i32,
    /// RAM: a long to the list of tile sets.
    pub tile_sets: i32,
    /// ROM: a long for each campaign, the game's own map list.
    pub map_lists: i32,
    pub records: Records,
    pub kinds: Kinds,
    /// The pickup types of people to rescue, where the game marks them so and not by a kind number.
    pub people_types: &'static [i32],
    /// Missions whose targets are to be protected: campaign from 0, mission from 1.
    pub protect: &'static [(i32, i32)],
    /// RAM: eight signed words, one a mission: minus its count of targets as the flight begins, done at 0 or more.
    pub progress: i32,
    /// Campaigns, from 0, whose map screen names only the missions done and the first one not done.
    pub one_by_one: &'static [i32],
}

/// The kind numbers of the pickups, of people to rescue and of landing zones, the same in every campaign.
pub struct Kinds {
    pub ammo: &'static [i32],
    pub fuel: &'static [i32],
    pub armour: &'static [i32],
    pub people: &'static [i32],
    pub landing: &'static [i32],
}

/// Where a position is kept.
pub struct Position {
    /// In the record in RAM, else in the placement in the ROM.
    pub in_ram: bool,
    pub x: i32,
    pub y: i32,
}

/// The fields of a structure and of a thing: in their records in RAM, in the placement in the ROM those point at, and in
/// the type record the placement names.
pub struct Records {
    /// Bytes a structure.
    pub structure: i32,
    /// RAM: the placement in force, and the one the level started with.
    pub placement: i32,
    pub first: i32,
    /// Placement: the long that points back at the record.
    pub back: i32,
    /// RAM: armour left, a signed word.
    pub armour: i32,
    /// RAM: a byte whose bit 0 is clear for a structure taken off the map.
    pub present: Option<i32>,
    pub middle: Position,
    /// Placement: the long to the type record, whose word at +$A is the armour it starts with.
    pub type_at: i32,
    /// The kind number: a word of the type record, else of the placement.
    pub kind_in_type: bool,
    pub kind: i32,
    /// RAM: a long, not 0 for a structure with a type. None: one whose type starts with armour has one.
    pub typed: Option<i32>,
    /// Type record: a word added to every tile, the structure's palette line.
    pub attribute: Option<i32>,
    /// Bytes a thing.
    pub thing: i32,
    pub thing_flags: i32,
    pub thing_armour: i32,
    /// RAM: the long to the live object.
    pub thing_live: i32,
    pub thing_at: Position,
    /// A thing that is over leaves a record of zeros, and more things follow a record that does not point back.
    pub thing_gaps: bool,
    /// Kind record: a byte whose low four bits say what winching the thing up does.
    pub pickup: Option<i32>,
    /// RAM: a byte that is 2 once the winch has the thing.
    pub taken: Option<i32>,
    /// The game makes a live object of the thing as the camera nears when its flags under the first number equal the
    /// second. Otherwise it is kept inside a structure.
    pub wakes: (i32, i32),
    /// A thing with this flag moves: where it is now is in the words at these offsets, x and y.
    pub moved: Option<(i32, i32, i32)>,
}

pub struct HelicopterFacts {
    /// RAM: a long to the object of what the player flies, 0 before the first flight.
    pub pointer: i32,
    /// Object: the long to the position record: x, y, height and facing, each 16.16 fixed point.
    pub record: i32,
    /// The facing's units in a full turn; 0 is east, and it grows clockwise.
    pub turn: f64,
    pub parked: Option<Parked>,
}

/// While the ship that carries the helicopter sails, the game scrolls the sea under both by shifting the position by
/// `-dx`, `-dy` a tick as `timer` counts down from `period`, then wraps it back.
pub struct Parked {
    /// RAM: the game's state word, its value before take-off, and the one after it, while the ship sails away: until the
    /// next wrap the helicopter is still counted from the ship.
    pub state_at: i32,
    pub state: i32,
    pub sailing: i32,
    pub timer: i32,
    pub period: i32,
    pub dx: f64,
    pub dy: f64,
}

pub struct SpriteFacts {
    /// RAM: the long that names the first live object.
    pub list: i32,
    /// The draw loop's first instruction.
    pub draw_start: u32,
    /// RAM: the camera words taken from an object's place.
    pub camera_x: i32,
    pub camera_y: i32,
    /// RAM: a long to the ground's height map, a word a cell, 64 by 64 cells: the world modulo 512 pixels.
    pub heights: i32,
    /// RAM: four words, the part of the world the planes hold: top, left, bottom, right.
    pub window: i32,
    /// RAM: three words added to a test point's x and y and to its ground y.
    pub nudge: Option<i32>,
    /// ROM: the test points, for each sprite size four pairs of words, x and y from the piece's corner.
    pub points: i32,
    /// Live object: the flags byte (bit 2: drawn this frame), the long to the position record, the word with the number of
    /// its sprite objects less one, and the first of the longs to them.
    pub flags: i32,
    pub position: i32,
    pub subs: i32,
    pub subs_from: i32,
    /// Bit 7 of the flags places the object on the picture, not in the world.
    pub on_picture: bool,
    /// Live object: a byte whose bit 0 says that only its first sprite object is drawn.
    pub first_only: Option<i32>,
    /// The lift of the ground line in the test of a whole object: the frame record's word at +$A, else the first size's
    /// third point in `points`.
    pub lift_in_frame: bool,
    /// A rule that puts a test point behind: while the long at the first place is at least the second number, every point
    /// this many pixels or more down the picture.
    pub low_behind: Option<(i32, i32, i32)>,
    /// A sprite object the game has not yet written to the chip (its long at +$14 is 0) has a default frame and no tiles.
    pub unseen: bool,
    /// ROM: words at some of the places above. Another revision is left alone.
    pub expect: &'static [(i32, i32)],
}

/// The figures the pause screen colours by how much is left.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Figure {
    Guns,
    Hydras,
    Hellfires,
    Fuel,
    Armour,
}

pub struct PauseFacts {
    /// Helicopter object: the longs to the records of guns, hydras and hellfires.
    pub weapons: [i32; 3],
    /// Frames until the pause screen has faded in after Start.
    pub opens: u32,
    /// Helicopter object: the armour left.
    pub armour: i32,
    /// ROM: for each figure in this order two words, the amounts at or under which it is drawn in the caution and in the
    /// warning colour.
    pub low: i32,
    pub low_order: [Figure; 5],
    /// ROM: a long for each campaign to the Status page's lines; RAM: the word that picks one; ROM: the lines above.
    pub status_list: i32,
    pub status_index: i32,
    pub status_header: i32,
    /// RAM: eight words, each mission's total.
    pub totals: i32,
    pub tags: Tags,
    pub score: ScoreFacts,
}

/// The bytes of a placement that tie it to an entry of the map list.
pub struct Tags {
    pub structure: i32,
    pub thing: i32,
    /// How much the tag grows from one entry to the next.
    pub per: i32,
    /// A byte that must be above 0.
    pub shown: Option<i32>,
    /// The tag decides before the kind number does. Else it names the mission only of what no other line claims.
    pub first: bool,
}

pub struct ScoreFacts {
    /// RAM: the long carried from earlier campaigns, the word that is 2 once the campaign is won, and the long to the level
    /// header.
    pub base: i32,
    pub won: i32,
    pub header: i32,
    /// The bonus for a campaign and for a mission: a word of the header; or a fixed number, and the header's long at this
    /// offset to a long for each mission.
    pub bonus: Bonus,
    /// Each mission's threshold, a word: in the header at this offset, or where the header's long at this offset says.
    pub thresholds: i32,
    pub thresholds_far: bool,
    /// ROM: a table of signed bytes, and the bytes of a row.
    pub table: i32,
    pub row: i32,
    /// RAM: the count of structures; in a structure, the byte that says what ended it.
    pub structures: i32,
    pub structure_code: i32,
    /// RAM: the count of things, and the place of the first, from which they go down; in a thing, that byte.
    pub things: i32,
    pub things_top: i32,
    pub thing_code: i32,
    pub mask: i32,
    /// Bytes a thing.
    pub thing: i32,
    /// A byte whose bit 7 says that the thing has this many bytes instead.
    pub other_thing: Option<(i32, i32)>,
}

pub enum Bonus {
    Word(i32),
    Longs { campaign: i32, missions: i32 },
}

/// RAM words of the status figures.
pub struct StatusFacts {
    pub fuel: i32,
    /// The armour a helicopter starts with, shown before the first flight.
    pub armour: Option<i32>,
    pub lives: i32,
    pub load: i32,
    /// ROM: the list of the campaigns' names.
    pub names: Option<i32>,
}
