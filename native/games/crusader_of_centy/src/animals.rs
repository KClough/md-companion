// SPDX-License-Identifier: GPL-3.0-only
//! The animals that travel with the hero, and what two of them do together.

use shared::Bytes;

const NAMES: [&str; 15] = [
    "Mac", "Moa", "Inferno", "Chilly", "Flash", "Dippy", "Dodo", "Leviathan", "Wong", "Cecil", "Pieces", "Rio", "Batty",
    "Edgar", "Monarchy",
];
// Abilities in our own words, from RPGClassics' animal page (shrines.rpgclassics.com/genesis/centy/animals.shtml) and the
// game's manual.
const ACTIONS: [&str; 15] = [
    "Hold a foe", "Boost a partner", "Throw fire", "Throw ice", "Run twice as fast", "Ride over hazards", "Hook a foe",
    "Faster sword", "Draw foes away", "Sword bounces off walls", "", "Make a platform", "Brief protection", "Hit all foes",
    "Steer a throw",
];
const EFFECTS: [&str; 14] = [
    "", "Hold a foe", "Stronger fire throw", "Stronger ice throw", "Run at triple speed", "Hook a foe", "Triple sword speed",
    "Keep bouncing", "Keep steering", "Powerful ice throw", "Burns the foe over time", "Ice saps the foe over time",
    "Faster ride", "Steer in circles",
];

/// Animals are numbered 6 to 20.
fn name(id: i32) -> &'static str {
    NAMES.get((id - 6) as usize).copied().unwrap_or("")
}

fn alone(id: i32) -> &'static str {
    ACTIONS.get((id - 6) as usize).copied().filter(|words| !words.is_empty()).unwrap_or("Nothing yet")
}

/// The cartridge's table of pairs: 16 by 16, the same both ways round.
pub fn combos(rom: &[u8]) -> Option<&[u8]> {
    [0x32538, 0x3255c, 0x325e4, 0x32704].into_iter().filter_map(|at| rom.get(at..at + 256)).find(|t| {
        let fixed = t[18] == 1 && t[37] == 4 && t[255] == 0 && t[175] == 13;
        fixed && (0..256).all(|i| t[i] <= 13 && t[(i % 16) * 16 + (i >> 4)] == t[i])
    })
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Pair {
    pub names: Vec<&'static str>,
    /// Empty while the player has neither tried the pair nor asked for the untried ones.
    pub action: String,
}
say::fields!(Pair { names, action });

/// Who leaves for the animal under the menu's cursor ("" for an empty place) and the pair it would make.
#[derive(Clone, Debug, PartialEq)]
pub struct Slot {
    pub out: &'static str,
    pub pair: Pair,
}
say::fields!(Slot { out, pair });

/// An animal under the menu's cursor, against the partners equipped now.
#[derive(Clone, Debug, PartialEq)]
pub struct Swap {
    pub name: &'static str,
    pub alone: &'static str,
    pub slots: Vec<Slot>,
}
say::fields!(Swap { name, alone, slots });

#[derive(Clone, Debug, PartialEq)]
pub struct Animal {
    pub name: &'static str,
    pub alone: &'static str,
}
say::fields!(Animal { name, alone });

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Partners {
    pub current: Option<Pair>,
    pub choices: Vec<Pair>,
    pub selected: &'static str,
    pub swap: Option<Swap>,
    /// Every animal that travels along, the equipped ones first.
    pub animals: Vec<Animal>,
    /// The game's own animal menu is open.
    pub menu: bool,
}

struct Party {
    a: i32,
    b: i32,
    ids: Vec<i32>,
    /// The cat cannot be equipped: she waits for the hero to fall.
    cat: bool,
    cursor: i32,
    /// The place the menu asks about, when it does.
    slot: Option<usize>,
}

/// The inventory only holds the animals on the bench: one moved to a partner's place has its bit cleared.
fn party(ram: &[u8]) -> Option<Party> {
    let bench = ram.u32(0xfe6e);
    // Number 16 changes form, with a row of its own at the end of the cartridge's table.
    let form = |id| if id == 16 && ram.u8(0xc50e) & 8 != 0 { 20 } else { id };
    let (a, b) = (ram.u16(0xfe72), ram.u16(0xfe74));
    let wrong = |id: i32| id != 0 && (!(6..=19).contains(&id) || bench & (1 << id) != 0);
    if bench & 31 != 7 || bench >= 1 << 20 || (a != 0 && a == b) || wrong(a) || wrong(b) || ram.u16(0xfe60) == 0 {
        return None;
    }
    let equipped = [a, b].into_iter().filter(|&id| id != 0);
    let ids = equipped.chain((6..=19).filter(|i| bench & (1 << i) != 0)).map(form).collect();
    let slot = (ram.u16(0xb646) == 1).then(|| ram.u16(0xb64e) as usize);
    Some(Party { a: form(a), b: form(b), ids, cat: bench & (1 << 5) != 0, cursor: form(ram.u16(0xb648)), slot })
}

/// What has been tried together, watched from look to look.
#[derive(Default)]
pub struct Tried {
    /// The pair of the last look, taken in the field.
    settled: Vec<i32>,
    /// Pairs carried in the field, the latest first.
    seen: Vec<Vec<i32>>,
}

impl Tried {
    pub fn forget(&mut self) {
        *self = Tried::default();
    }

    /// `all`: the player asked for the untried pairs too.
    pub fn look(&mut self, table: Option<&[u8]>, ram: &[u8], menu: bool, all: bool) -> Partners {
        let (Some(table), Some(p)) = (table, party(ram).filter(|p| !p.ids.is_empty() || p.cat)) else {
            self.forget();
            return Partners::default();
        };
        self.seen.retain(|ids| ids.iter().all(|id| p.ids.contains(id)));
        let active: Vec<i32> = [p.a, p.b].into_iter().filter(|&id| id != 0).collect();
        // Recorded only after two looks in the field: a swap in the menu may never be used.
        let field = !menu && ram.u16(0xac00) != 0 && ram.u16(0xfe76) != 0xffff && ram.u16(0xfe76) != 0;
        let previous = std::mem::replace(&mut self.settled, if field { active.clone() } else { Vec::new() });
        if !menu && !field {
            return Partners::default();
        }
        let holds = |ids: &[i32], these: &[i32]| these.iter().all(|id| ids.contains(id));
        let fresh = self.seen.first().is_none_or(|first| !holds(&active, first));
        if field && self.settled == previous && active.len() == 2 && fresh {
            self.seen.retain(|ids| !holds(&active, ids));
            self.seen.insert(0, active.clone());
        }
        let known = |ids: &[i32]| ids.len() < 2 || all || self.seen.iter().any(|seen| holds(ids, seen));
        let pair = |ids: &[i32], known: bool| {
            let code = match ids {
                &[a, b, ..] if known => table.get(((a - 5) * 16 + b - 5) as usize).map_or(0, |&c| c as usize),
                _ => 0,
            };
            let names = ids.iter().map(|&id| name(id)).collect();
            let alone = ids.iter().filter(|&&id| id != 7 || ids.len() == 1).map(|&id| ACTIONS.get((id - 6) as usize));
            let words = alone.filter_map(|words| words.copied()).filter(|words| !words.is_empty());
            let joined = words.enumerate().map(|(i, words)| match i {
                0 => words.to_string(),
                _ => words[..1].to_lowercase() + &words[1..],
            });
            let effect = EFFECTS.get(code).copied().unwrap_or("");
            let action = match () {
                () if !known => String::new(),
                () if !effect.is_empty() => effect.into(),
                () => joined.collect::<Vec<_>>().join(" and "),
            };
            Pair { names, action }
        };
        // Both possible replacements while the cursor hovers; at the game's own question only the place it asks about.
        let swapping = menu && p.ids.contains(&p.cursor) && !active.contains(&p.cursor);
        let stays = match p.slot {
            Some(0) => p.b,
            Some(1) => p.a,
            _ => 0,
        };
        let beside = |ids: &&Vec<i32>| {
            let other = |id: &i32| if stays != 0 { *id == stays } else { active.contains(id) };
            !holds(&active, ids) && (!swapping || ids.contains(&p.cursor) && ids.iter().any(other))
        };
        let choices = self.seen.iter().filter(beside).take(2).map(|ids| pair(ids, known(ids))).collect();
        let slot = |(i, [out, stays]): (usize, [i32; 2])| {
            let ids: Vec<i32> = [p.cursor, stays].into_iter().filter(|&id| id != 0).collect();
            let shown = p.slot.is_none_or(|slot| slot == i);
            shown.then(|| Slot { out: if out != 0 { name(out) } else { "" }, pair: pair(&ids, known(&ids)) })
        };
        let slots = [[p.a, p.b], [p.b, p.a]].into_iter().enumerate().filter_map(slot).collect();
        let cat = p.cat.then_some(Animal { name: "Kitty", alone: "Saves you once at no health" });
        let along = p.ids.iter().map(|&id| Animal { name: name(id), alone: alone(id) });
        Partners {
            current: (!active.is_empty()).then(|| pair(&active, active.len() == 1 || known(&active))),
            choices,
            selected: if swapping { name(p.cursor) } else { "" },
            swap: swapping.then(|| Swap { name: name(p.cursor), alone: alone(p.cursor), slots }),
            animals: along.chain(cat).collect(),
            menu,
        }
    }
}
