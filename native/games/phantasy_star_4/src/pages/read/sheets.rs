// SPDX-License-Identifier: GPL-3.0-only
//! The party's sheets, the bag, and the combinations.

use super::gear::figures;
use super::ram::{self, record};
use super::rom::{self, item_at, item_name, skill_at, skill_name, small, tech_at, tech_name, titled, Item, Lesson, IS_SKILL};
use crate::pages::tables::{find, COMBO_NAMES, KEY_WORDS, PROFESSIONS};
use mdpages::{say, Bytes};

/// A technique or a skill.
#[derive(Clone, Debug, PartialEq)]
pub struct Line {
    pub name: String,
    pub text: String,
    /// Technique points; none for a skill.
    pub cost: Option<i32>,
    /// Uses left and in all; none for a technique.
    pub uses: Option<[i32; 2]>,
    pub enough: bool,
    /// As `Ability::place`.
    pub r#where: i32,
}
say::fields!(Line { name, text, cost, uses, enough, r#where });

#[derive(Clone, Debug, PartialEq)]
pub struct Worn {
    pub slot: &'static str,
    pub name: String,
    pub text: String,
}
say::fields!(Worn { slot, name, text });

#[derive(Clone, Debug, PartialEq)]
pub struct Learns {
    pub level: i32,
    pub name: String,
    pub skill: bool,
}
say::fields!(Learns { level, name, skill });

#[derive(Clone, Debug, PartialEq)]
pub struct Sheet {
    pub id: i32,
    /// As the game writes it.
    pub name: String,
    pub level: i32,
    pub hp: i32,
    pub hp_max: i32,
    pub tp: i32,
    pub tp_max: i32,
    /// Experience to the next level.
    pub next: Option<i64>,
    pub poisoned: bool,
    pub down: bool,
    pub conditions: Option<Vec<&'static str>>,
    pub job: &'static str,
    pub strength: i32,
    pub mental: i32,
    pub agility: i32,
    pub dexterity: i32,
    pub attack: i32,
    pub defence: i32,
    pub magic: i32,
    pub worn: Vec<Worn>,
    pub techs: Vec<Line>,
    pub skills: Vec<Line>,
    pub learns: Vec<Learns>,
}
say::fields!(Sheet {
    id, name, level, hp, hp_max, tp, tp_max, next, poisoned, down, conditions, job, strength, mental, agility, dexterity, attack,
    defence, magic, worn, techs, skills, learns
});

/// A member's name as the game writes it.
pub fn member_name(ram: &[u8], id: i32) -> String {
    let name = rom::name(&ram[record(id)..], &[0xfe], 7);
    if name.is_empty() { id.to_string() } else { name }
}

/// None for an empty list, so that the field is left out.
pub fn some<T>(list: Vec<T>) -> Option<Vec<T>> {
    (!list.is_empty()).then_some(list)
}

/// What a thing does or gives, in our own words. Things of the story say how they are used only with `guide`.
pub fn item_words(item: &Item, id: i32, androids: bool, guide: bool) -> String {
    if item.is_gear() {
        let names = ["Strength", "Mental", "Agility", "Dexterity", "Attack", "Defence", "Magic defence"];
        let bonuses = names.iter().zip(item.bonuses).filter(|(_, n)| *n != 0);
        let mut parts: Vec<String> = bonuses.map(|(name, n)| format!("{name} {n:+}")).collect();
        if item.kind <= 4 && item.element > 1 && !rom::element(item.element).is_empty() {
            parts.push(rom::element(item.element).into());
        }
        parts.extend(item.hits_all().then(|| "hits all".into()));
        parts.extend(item.two_hands().then(|| "two hands".into()));
        let works = if item.works.effect != 0 { item.works.words(false) } else { String::new() };
        let works = if works.is_empty() { works } else { format!("Used in battle: {}", small(&works)) };
        return [parts.join(", "), works].into_iter().filter(|s| !s.is_empty()).collect::<Vec<_>>().join(". ");
    }
    match find(KEY_WORDS, id).filter(|words| !words.is_empty()) {
        Some(words) if guide || id == 144 || id >= 150 => words.into(),
        Some(_) => String::new(),
        None => item.works.words_for(item.works.cost, androids),
    }
}

fn worn(rom: &[u8], ids: &[u8]) -> Vec<Worn> {
    let both = ids[0] > 0 && item_at(rom, ids[0].into()).two_hands();
    let mut out = Vec::new();
    for (i, slot) in ["Right hand", "Left hand", "Head", "Body"].into_iter().enumerate() {
        let id = i32::from(ids[i]);
        if i == 1 && both && id == 0 {
            continue;
        }
        let slot = if i == 0 && both { "Both hands" } else { slot };
        let (name, text) = if id > 0 { (item_name(rom, id), item_words(&item_at(rom, id), id, false, true)) } else { Default::default() };
        out.push(Worn { slot, name, text });
    }
    out
}

fn techs(rom: &[u8], ram: &[u8], base: usize, androids: bool) -> Vec<Line> {
    let known = (0..16).map(|i| ram.u8(base + ram::TECHS + i)).filter(|id| (1..=rom::TECH_COUNT).contains(id));
    let line = |id| {
        let a = tech_at(rom, id);
        let text = a.words_for(ram.u8(base + ram::MENTAL), androids);
        Line { name: tech_name(rom, id), text, cost: Some(a.cost), uses: None, enough: ram.u16(base + ram::TP) >= a.cost, r#where: a.place }
    };
    known.map(line).collect()
}

fn skills(rom: &[u8], ram: &[u8], base: usize, androids: bool) -> Vec<Line> {
    let line = |i: usize| {
        let id = ram.u8(base + ram::SKILLS + i);
        if !(1..=rom::SKILL_COUNT).contains(&id) {
            return None;
        }
        let a = skill_at(rom, id);
        let uses = [0, 1].map(|n| ram.u8(base + ram::USES + i * 2 + n));
        let own = if a.cost == 1 { ram::STRENGTH } else { ram::MENTAL };
        let text = a.words_for(ram.u8(base + own), androids);
        Some(Line { name: skill_name(rom, id), text, cost: None, uses: Some(uses), enough: uses[0] > 0, r#where: a.place })
    };
    (0..8).filter_map(line).collect()
}

pub fn sheets(rom: &[u8], ram: &[u8]) -> Vec<Sheet> {
    let party = ram::party(ram);
    let androids = party.iter().any(|&id| ram::is_android(ram, id));
    let sheet = |&id: &i32| {
        let base = record(id);
        let word = |at: usize| ram.u16(base + at);
        let (level, hp, status) = (word(ram::LEVEL), word(ram::HP), ram.u8(base + ram::STATUS));
        let has = |bits: i32, name| (status & bits != 0).then_some(name);
        let conditions = [has(ram::HELD, "paralysed"), has(ram::ASLEEP, "asleep"), has(ram::SEALED, "sealed")];
        let [strength, mental, agility, dexterity, attack, defence, magic] = figures(rom, ram, id, &ram[base + ram::WORN..][..4]);
        let learns = rom::lessons(rom, id).into_iter().filter(|l| l.level > level).take(2);
        Sheet {
            id,
            name: member_name(ram, id),
            level,
            hp,
            hp_max: word(ram::HP_MAX),
            tp: word(ram::TP),
            tp_max: word(ram::TP_MAX),
            next: rom::next_level(rom, id, level, ram.u32(base + ram::EXPERIENCE)),
            poisoned: status & ram::POISONED != 0,
            down: hp == 0 || status & ram::DOWN != 0,
            conditions: some(conditions.into_iter().flatten().collect()),
            job: PROFESSIONS.get(word(ram::PROFESSION) as usize).copied().unwrap_or(""),
            strength,
            mental,
            agility,
            dexterity,
            attack,
            defence,
            magic,
            worn: worn(rom, &ram[base + ram::WORN..][..4]),
            techs: techs(rom, ram, base, androids),
            skills: skills(rom, ram, base, androids),
            learns: learns.map(|Lesson { level, learns: n }| Learns { level, name: art_name(rom, n), skill: n & IS_SKILL != 0 }).collect(),
        }
    };
    party.iter().map(sheet).collect()
}

/// The name of a technique, or of a skill marked as one.
fn art_name(rom: &[u8], n: i32) -> String {
    if n & IS_SKILL != 0 { skill_name(rom, n & 127) } else { tech_name(rom, n) }
}

/// Parts of the bag.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Group {
    Use,
    Gear,
    Key,
}

impl say::Say for Group {
    fn say(&self, at: &str, out: &mut String) {
        ["use", "gear", "key"][*self as usize].say(at, out);
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct BagLine {
    pub id: i32,
    pub name: String,
    pub count: usize,
    pub text: String,
    pub group: Group,
    /// Who of the party can wear it; none for what is not worn.
    pub wearers: Option<Vec<i32>>,
    /// What a shop gives for it.
    pub sells: i32,
}
say::fields!(BagLine { id, name, count, text, group, wearers, sells });

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Bag {
    pub meseta: u32,
    pub used: usize,
    /// 0 when no game is loaded.
    pub size: usize,
    pub lines: Vec<BagLine>,
}
say::fields!(Bag { meseta, used, size, lines });

pub fn bag(rom: &[u8], ram: &[u8], guide: bool) -> Bag {
    let party = ram::party(ram);
    let androids = party.iter().any(|&id| ram::is_android(ram, id));
    let mut lines: Vec<BagLine> = Vec::new();
    let mut used = 0;
    for id in ram::bag(ram).iter().map(|&id| i32::from(id)).filter(|id| (1..=rom::ITEM_COUNT).contains(id)) {
        used += 1;
        if let Some(line) = lines.iter_mut().find(|l| l.id == id) {
            line.count += 1;
            continue;
        }
        let item = item_at(rom, id);
        lines.push(BagLine {
            id,
            name: item_name(rom, id),
            count: 1,
            text: item_words(&item, id, androids, guide),
            group: if item.is_gear() { Group::Gear } else if item.kind >= 9 { Group::Key } else { Group::Use },
            wearers: item.is_gear().then(|| party.iter().copied().filter(|m| item.wearers >> m & 1 != 0).collect()),
            sells: if item.kind == 9 { 0 } else { item.price / 2 },
        });
    }
    Bag { meseta: ram.u32(ram::MESETA), used, size: ram::BAG_SIZE, lines }
}

/// One command of a combination, and who gives it.
#[derive(Clone, Debug, PartialEq)]
pub struct Part {
    /// Empty and -1 where nobody can.
    pub who: String,
    pub id: i32,
    pub with: String,
    /// Who will learn it, and at which level.
    pub later: Option<(String, i32)>,
}

impl say::Say for Part {
    fn say(&self, at: &str, out: &mut String) {
        let later = self.later.as_ref().map(|(who, level)| format!("{who} at level {level}"));
        say::named(vec![("who".into(), &self.who), ("id".into(), &self.id), ("with".into(), &self.with), ("later".into(), &later)], at, out);
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Combo {
    pub name: &'static str,
    pub text: String,
    /// All of it can be done now.
    pub ready: bool,
    pub parts: Vec<Part>,
    pub ordered: bool,
}
say::fields!(Combo { name, text, ready, parts, ordered });

struct Knows {
    id: i32,
    name: String,
    known: Vec<i32>,
    /// Of these, what can be done now.
    now: Vec<i32>,
}

impl Knows {
    fn of(rom: &[u8], ram: &[u8], id: i32) -> Knows {
        let base = record(id);
        let status = ram.u8(base + ram::STATUS);
        let able = ram.u16(base + ram::HP) > 0 && status & 0x6e == 0;
        let (mut known, mut now) = (Vec::new(), Vec::new());
        for tech in (0..16).map(|i| ram.u8(base + ram::TECHS + i)).filter(|&t| t > 0) {
            known.push(tech);
            if able && status & ram::SEALED == 0 && ram.u16(base + ram::TP) >= tech_at(rom, tech).cost {
                now.push(tech);
            }
        }
        for i in 0..8 {
            let skill = ram.u8(base + ram::SKILLS + i);
            if skill > 0 {
                known.push(skill | IS_SKILL);
                if able && ram.u8(base + ram::USES + i * 2) > 0 {
                    now.push(skill | IS_SKILL);
                }
            }
        }
        Knows { id, name: titled(&member_name(ram, id)), known, now }
    }
}

/// Who gives each command of a way, each member one: by their places among the members.
fn cast(way: &[i32], members: &[Knows], can: impl Fn(&Knows) -> &Vec<i32> + Copy, taken: &mut Vec<usize>) -> bool {
    let Some(want) = way.get(taken.len()) else { return true };
    for m in 0..members.len() {
        if !taken.contains(&m) && can(&members[m]).contains(want) {
            taken.push(m);
            if cast(way, members, can, taken) {
                return true;
            }
            taken.pop();
        }
    }
    false
}

/// The way of which most commands are known, and who gives them.
fn nearest<'w>(ways: &'w [Vec<i32>], members: &[Knows]) -> (&'w [i32], Vec<Option<usize>>) {
    let mut best: (&[i32], Vec<Option<usize>>) = (&[], Vec::new());
    let mut most = -1;
    for way in ways {
        let mut taken: Vec<Option<usize>> = Vec::new();
        for n in way {
            taken.push((0..members.len()).find(|&m| !taken.contains(&Some(m)) && members[m].known.contains(n)));
        }
        let count = taken.iter().flatten().count() as i32;
        if count > most {
            (most, best) = (count, (&way[..], taken));
        }
    }
    best
}

/// All combinations, those that can be done now first, then those whose parts are known, then the nearest.
pub fn combos(rom: &[u8], ram: &[u8]) -> Vec<Combo> {
    let members: Vec<Knows> = ram::party(ram).into_iter().map(|id| Knows::of(rom, ram, id)).collect();
    let later = |n: i32| {
        members.iter().find_map(|m| {
            let lesson = rom::lessons(rom, m.id).into_iter().find(|l| l.learns == n)?;
            (lesson.level > ram.u16(record(m.id) + ram::LEVEL)).then(|| (m.name.clone(), lesson.level))
        })
    };
    let mut out: Vec<Combo> = Vec::new();
    for (i, need) in rom::combo_needs(rom).iter().enumerate() {
        let whole = |can: fn(&Knows) -> &Vec<i32>| {
            need.ways.iter().rev().find_map(|way| {
                let mut taken = Vec::new();
                cast(way, &members, can, &mut taken).then(|| (&way[..], taken.into_iter().map(Some).collect::<Vec<_>>()))
            })
        };
        let ready = whole(|m| &m.now);
        let is_ready = ready.is_some();
        let (way, who) = ready.or_else(|| whole(|m| &m.known)).unwrap_or_else(|| nearest(&need.ways, &members));
        let part = |(&n, who): (&i32, &Option<usize>)| {
            let m = who.map(|m| &members[m]);
            Part {
                who: m.map_or(String::new(), |m| m.name.clone()),
                id: m.map_or(-1, |m| m.id),
                with: art_name(rom, n),
                later: if m.is_none() { later(n) } else { None },
            }
        };
        out.push(Combo {
            name: COMBO_NAMES.get(i).copied().unwrap_or(""),
            text: rom::combo_at(rom, i + 1).words(false),
            ready: is_ready,
            parts: way.iter().zip(&who).map(part).collect(),
            ordered: need.ordered,
        });
    }
    out.sort_by_key(|c| {
        let missing = c.parts.iter().filter(|p| p.who.is_empty()).count();
        if c.ready { 0 } else if missing == 0 { 1 } else { 2 + missing }
    });
    out
}
