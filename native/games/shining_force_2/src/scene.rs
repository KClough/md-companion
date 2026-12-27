// SPDX-License-Identifier: GPL-3.0-only
//! Which screen the game is on, from two things that must agree: where the processor is waiting (the return addresses on
//! its stack) and a few bytes of work RAM.
//!
//! The game is a set of loops that call one another. The outermost return address says which of the big loops runs
//! (opening, title, file select, exploring, battle), addresses further in which menu or scene. Memory then has to agree, or
//! the answer is "unknown", which only makes the pages wait a frame; a wrong name would make them show or keep the wrong
//! thing.
//!
//! The addresses are those of the US version, seen on the stack of the running game. `rules_fit` checks that the cartridge
//! has calls where the rules expect them.

use crate::ram;
use shared::Bytes;


/// The outermost return address.
pub const MAIN_EXPLORING: i32 = 0x0075ea;
pub const MAIN_BATTLE: i32 = 0x0075e0;
pub static RESET: &[i32] = &[0x000200, 0x000500];
pub static START_UP: &[i32] = &[0x007000, 0x00724e];
/// The vertical interrupt's handler. A frame can end while it is still running; what it calls
/// says nothing about the screen, so the stack is read only up to it.
pub static INTERRUPT: &[i32] = &[0x000594, 0x0007ce];
pub const EXPLORE_ENTRY: i32 = 0x0257d6;
pub static FILE_SELECT: &[i32] = &[0x00724e, 0x0075c4];
pub static TITLE: &[i32] = &[0x100008, 0x1002be];
/// Inside the exploring loop.
pub const EXPLORE_WAIT: i32 = 0x025874;
pub static EXPLORE_LOOP: &[i32] = &[0x025790, 0x025c40];
pub const MAP_LOAD: i32 = 0x025802;
pub static FIELD_MENU: &[i32] = &[0x02127e, 0x021a3a];
pub static SHOP: &[i32] = &[0x020064, 0x020878];
/// The shop's stock on screen: the shop routine's call that runs the buy list returns to $0200DE.
/// The list memory is filled on the first frame of that call and holds other lists at other moments
/// (the member list when choosing who gets an item or whose item to sell, the last list shown while
/// the keeper's menu is up), so it is read only then.
pub const SHOP_BUY_LIST: i32 = 0x0200de;
/// The rest of buying: who is to have it, and whether to equip it.
pub static SHOP_BUYING: &[i32] = &[0x0200e0, 0x0202d0];
/// The same two for the rare things sold back ("Deals"): from code, the list's memory filled the same way.
pub const SHOP_DEALS_LIST: i32 = 0x0205d2;
pub static SHOP_DEALS_BUYING: &[i32] = &[0x0205d4, 0x0207cc];
pub static CHURCH: &[i32] = &[0x020a02, 0x021046];
/// The church's branches for raising and curing, and for promotions.
pub static CHURCH_CARE: &[i32] = &[0x020a4c, 0x020d38];
pub static CHURCH_PROMOTION: &[i32] = &[0x020d42, 0x020fcc];
/// The list of members on screen, for the shop, the priest and the blacksmith: said behind the detail.
pub static MEMBER_LIST: &[i32] = &[0x012fe6, 0x013394];
pub static SMITH: &[i32] = &[0x021a3a, 0x021fd2];
pub static STORAGE: &[i32] = &[0x021fd2, 0x0228a2];
pub static YES_NO: &[i32] = &[0x015300, 0x015500];
/// Inside the battle loop.
pub static BATTLE_LOOP: &[i32] = &[0x023a84, 0x023bb4];
pub static BATTLE_ENDING: &[i32] = &[0x023bb4, 0x023e00];
pub static BATTLE_SCENE: &[i32] = &[0x018000, 0x020000];
pub const ALLY_TURN: i32 = 0x023fea;
pub const UNIT_CONTROL: i32 = 0x022e70;
pub const CURSOR_CONTROL: i32 = 0x02318a;
/// What the target is picked for, by the turn routine's calls that bring the cursor out; any other is a plain attack.
pub static AIMING: &[(&str, [i32; 2])] = &[
    ("target spell", [0x024920, 0x02494c]),
    ("target item", [0x024a92, 0x024abe]),
    ("target give", [0x024e32, 0x024e46]),
];
pub static DIAMOND_MENU: &[i32] = &[0x0101f6, 0x010586];
pub static ENEMY_THINKS: &[i32] = &[0x023f00, 0x023fa0];
pub const ENEMY_ACTS: i32 = 0x02403a;
/// What each address inside the field menu's code means when it is the menu's return address.
pub static FIELD_MENU_SCREENS: &[(i32, &str)] = &[
    (0x021296, "field menu"),
    (0x0212c4, "member list"),
    (0x0212d2, "member status"),
    (0x021494, "item action"),
    (0x0214ba, "item list"),
];

/// The outermost return address of the stack is stored just below this offset.
const STACK_BOTTOM: i32 = 0x10000;
/// How far up from the bottom the stack is read; the game never gets near this deep.
const STACK_DEPTH: i32 = 0x300;
const TRAP_5: i32 = 0x4e45;

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Scene {
    /// "opening", "title", "file-select", "exploring" (walking about), "conversation" (a text window outside a battle),
    /// "scripted", "menu", "shop", "church", "battle-map", "battle-scene" (the side view of an attack), "transition" (a map is
    /// being loaded) or "unknown".
    pub kind: &'static str,
    /// Which menu, what a turn of a battle waits for, or why it is unknown.
    pub detail: &'static str,
    /// Whose turn it is in a battle: "ally" or "enemy".
    pub turn: Option<&'static str>,
}

impl Scene {
    fn new(kind: &'static str, detail: &'static str) -> Scene {
        Scene { kind, detail, turn: None }
    }

    /// No game is in progress. The first frames after power-on have nothing on the stack yet.
    pub fn is_title(&self) -> bool {
        matches!(self.kind, "opening" | "title" | "file-select") || self.kind == "unknown" && self.detail == "empty stack"
    }
}

/// "battle-map (moving)".
impl std::fmt::Display for Scene {
    fn fmt(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result {
        if self.detail.is_empty() { f.write_str(self.kind) } else { write!(f, "{} ({})", self.kind, self.detail) }
    }
}

/// Whether `at` is the address just after a call instruction of the cartridge.
pub fn follows_call(rom: &[u8], at: i32) -> bool {
    if at & 1 != 0 || at < 0x206 || at > rom.len() as i32 {
        return false;
    }
    let (two, four) = (rom.u16(at - 2), rom.u16(at - 4));
    let short_branch = two & 0xff00 == 0x6100 && !matches!(two & 0xff, 0 | 0xff);
    // jsr (An); bsr.w, jsr abs.w, jsr d16(pc), jsr d16(An); jsr abs.l. The game's scripts ask for text with "trap #5" and a
    // word, and the trap's handler moves the return address past that word.
    short_branch
        || (0x4e90..=0x4e97).contains(&two)
        || matches!(four, 0x6100 | 0x4eb8 | 0x4eba | 0x4ea8..=0x4eaf | TRAP_5)
        || rom.u16(at - 6) == 0x4eb9
}

/// The return addresses on the stack, the outermost first. Saved registers and data are told from them because they do not
/// follow a call.
pub fn stack_chain(ram: &[u8], rom: &[u8], sp: u32) -> Vec<i32> {
    let top = (sp & 0xffff) as i32;
    let mut chain = Vec::new();
    if top < STACK_BOTTOM - STACK_DEPTH || top & 1 != 0 {
        return chain;
    }
    let mut at = STACK_BOTTOM - 4;
    while at >= top && chain.len() < 24 {
        let value = ram.address(at);
        if follows_call(rom, value) {
            chain.push(value);
            at -= 2; // four bytes: the next one cannot overlap it
        }
        at -= 2;
    }
    chain
}

/// Whether this cartridge has calls where the rules expect the main loops' calls.
pub fn rules_fit(rom: &[u8]) -> bool {
    rom.len() >= 0x100000 && [MAIN_EXPLORING, MAIN_BATTLE, EXPLORE_WAIT, ALLY_TURN].iter().all(|&at| follows_call(rom, at))
}

fn within(at: i32, range: &[i32]) -> bool {
    (range[0]..range[1]).contains(&at)
}

/// Whose turn the turn order says it is, or None when it names nobody.
fn turn_side(ram: &[u8]) -> Option<&'static str> {
    match ram.u8((ram::TURN_ORDER + ram.u8(ram::TURN_POSITION)) & 0xffff) {
        0xff => None,
        who if who & ram::ENEMY_BIT != 0 => Some("enemy"),
        _ => Some("ally"),
    }
}

/// Names the scene from a stack chain and work RAM.
pub fn scene_from(mut chain: Vec<i32>, ram: &[u8]) -> Scene {
    // A frame can end inside the vertical interrupt, whose calls say nothing of the screen.
    if let Some(cut) = chain.iter().position(|&at| within(at, INTERRUPT)) {
        chain.truncate(cut);
    }
    let (Some(&bottom), second) = (chain.first(), chain.get(1).copied()) else { return Scene::new("unknown", "empty stack") };
    let has = |range: &[i32]| chain.iter().any(|&at| within(at, range));
    let text = ram.u16(ram::TEXT_WINDOW) != 0;
    if within(bottom, RESET) {
        return Scene::new("opening", "start-up");
    }
    if within(bottom, START_UP) {
        return Scene::new(if has(TITLE) { "title" } else { "opening" }, "");
    }
    if within(bottom, FILE_SELECT) {
        return Scene::new("file-select", if text { "text" } else { "" });
    }
    match bottom {
        MAIN_EXPLORING => exploring(&chain, second, ram, text),
        MAIN_BATTLE => battle(&chain, second, ram, text),
        _ => Scene::new("unknown", "unfamiliar outermost return address"),
    }
}

fn exploring(chain: &[i32], second: Option<i32>, ram: &[u8], text: bool) -> Scene {
    let has = |range: &[i32]| chain.iter().any(|&at| within(at, range));
    // The loop sets itself up before the battle's number is cleared (a new game, the end of a battle).
    if ram.u8(ram::BATTLE) != ram::NO_BATTLE {
        return if second == Some(EXPLORE_ENTRY) {
            Scene::new("transition", "entering")
        } else {
            Scene::new("unknown", "exploring loop with a battle index")
        };
    }
    if chain.contains(&MAP_LOAD) {
        return Scene::new("transition", "map load");
    }
    let member = has(MEMBER_LIST);
    let or = |member: bool, with: &'static str, without: &'static str| if member { with } else { without };
    let plain = |without: &'static str| if text { "text" } else { without };
    if has(SHOP) {
        return Scene::new(
            "shop",
            if chain.contains(&SHOP_BUY_LIST) {
                "buy list"
            } else if chain.contains(&SHOP_DEALS_LIST) {
                "deals list"
            } else if has(SHOP_BUYING) || has(SHOP_DEALS_BUYING) {
                or(member, "buying, member", "buying")
            } else {
                plain("")
            },
        );
    }
    if has(CHURCH) {
        return Scene::new(
            "church",
            if has(CHURCH_PROMOTION) {
                or(member, "promotion, member", "promotion")
            } else if has(CHURCH_CARE) {
                "care"
            } else {
                plain("menu")
            },
        );
    }
    if has(SMITH) {
        return Scene::new("shop", or(member, "blacksmith, member", "blacksmith"));
    }
    if has(STORAGE) {
        return Scene::new("menu", "storage");
    }
    if let Some(menu) = chain.iter().find(|&&at| within(at, FIELD_MENU)) {
        let screen = FIELD_MENU_SCREENS.iter().find(|(at, _)| at == menu);
        return Scene::new("menu", plain(screen.map_or("other", |s| s.1)));
    }
    if text {
        return Scene::new("conversation", if has(YES_NO) { "yes or no" } else { "" });
    }
    match second {
        Some(EXPLORE_WAIT) if chain.len() == 2 => Scene::new("exploring", ""),
        Some(at) if within(at, EXPLORE_LOOP) => Scene::new("scripted", ""),
        _ => Scene::new("unknown", "exploring loop, unfamiliar stack"),
    }
}

fn battle(chain: &[i32], second: Option<i32>, ram: &[u8], text: bool) -> Scene {
    let has = |range: &[i32]| chain.iter().any(|&at| within(at, range));
    if second.is_some_and(|at| within(at, BATTLE_ENDING)) {
        return Scene::new("battle-map", if text { "message" } else { "ending" });
    }
    if !second.is_some_and(|at| within(at, BATTLE_LOOP)) {
        return Scene::new("unknown", "battle call without the battle loop");
    }
    if ram.u8(ram::BATTLE) == ram::NO_BATTLE {
        return Scene::new("transition", "battle ending");
    }
    let turn = turn_side(ram);
    if has(BATTLE_SCENE) {
        return Scene { kind: "battle-scene", detail: "", turn };
    }
    let detail = if chain.contains(&ALLY_TURN) {
        if turn != Some("ally") {
            return Scene::new("unknown", "player's turn routine but the turn order names an enemy");
        }
        match chain.last() {
            _ if text => "message",
            Some(&UNIT_CONTROL) => "moving",
            Some(&CURSOR_CONTROL) => AIMING.iter().find(|(_, at)| at.iter().any(|a| chain.contains(a))).map_or("target", |a| a.0),
            _ if has(DIAMOND_MENU) => "menu",
            _ => "choosing",
        }
    } else if text {
        "message"
    } else if has(ENEMY_THINKS) || chain.contains(&ENEMY_ACTS) {
        if turn == Some("enemy") { "enemy acting" } else { "turn starting" }
    } else {
        // The battle's opening scene, the start and end of rounds and turns.
        "between turns"
    };
    Scene { kind: "battle-map", detail, turn }
}
