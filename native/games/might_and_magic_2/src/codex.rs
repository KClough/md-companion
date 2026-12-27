// SPDX-License-Identifier: GPL-3.0-only
//! Might and Magic II's codex: one place to browse and search the reference data that the other pages already read:
//! foes, items, spells, skills and towns. The foe, item and spell names are read from the player's own ROM at run
//! time (foes.rs, spells.rs), the figures come from the readers that the bestiary, the item compare and the spell
//! book use, and the skills and towns from places.rs.
//!
//! The codex never shows more than the setting that already governs each kind of entry:
//! - Foes: Foe details (Off hides the section, Seen the kinds met, Full every kind).
//! - Items: Item compare (Off hides the section; On shows what the compare can be asked about:
//!   what the party wears or carries, and the blacksmith's lists on the town board). Items have no
//!   record of "seen"; the setting is on or off.
//! - Spells: Spell book (Off hides the section, Known the spells a member knows, Where sold also the
//!   ones the spell book lists as not known yet, and where each is sold). Spells have no record of
//!   "seen" either.
//! - Skills: the skills check's own rule (a skill the world asks for, or one a member holds); where
//!   a skill is taught follows Place notes (Hints or Full), as it does there.
//! - Towns: Place notes (Off hides the section; Seen the towns the party has been in and the
//!   services it stood next to; Hints and Full every town, as the town board does).
//!
//! With the "Codex" setting off (the default, as in the original game) the codex has no view at all.

use crate::foes::{pick, BestiaryView, Tables};
use crate::panels::MemberView;
use crate::places::{place_name, WorldSkill, WORLD_SKILLS};
use crate::spells::{caster_of, number_in_level, sp_words, spell_at, spell_book_view, spell_name, Caster, SpellRule};
use crate::town::{town_view, TownView};
use std::collections::BTreeMap;

pub struct CodexSections {
    pub value: &'static str,
    pub label: &'static str,
}
pub static CODEX_SECTIONS: &[CodexSections] = &[
    CodexSections { value: "foes", label: "Foes" },
    CodexSections { value: "items", label: "Items" },
    CodexSections { value: "spells", label: "Spells" },
    CodexSections { value: "skills", label: "Skills" },
    CodexSections { value: "towns", label: "Towns" },
];
pub fn codex_section(text: Option<&str>) -> &'static str {
    CODEX_SECTIONS.iter().find(|s| Some(s.value) == text).map_or("foes", |s| s.value)
}

#[derive(Clone, Debug, PartialEq)]
pub struct CodexEntry {
    /// The entry's number in its section: a foe's or an item's number, a spell's place in the 96 (the sorcerer's 48 then the cleric's), a skill's number, a town's area.
    pub id: i32,
    pub name: String,
    /// A few words under the name.
    pub note: String,
}
say::fields!(CodexEntry { id, name, note });

#[derive(Clone, Debug, PartialEq)]
pub struct CodexDetail {
    pub id: i32,
    pub title: String,
    pub lines: Vec<String>,
}
say::fields!(CodexDetail { id, title, lines });

#[derive(Clone, Debug, PartialEq)]
pub struct CodexTab {
    pub value: &'static str,
    pub label: &'static str,
    /// Entries the setting lets the codex show (before a search); 0 when hidden.
    pub count: usize,
}
say::fields!(CodexTab { value, label, count });

#[derive(Clone, Debug, PartialEq)]
pub struct CodexView {
    /// False when the setting is off: the codex then has nothing to draw.
    pub on: bool,
    pub section: &'static str,
    pub query: String,
    pub tabs: Vec<CodexTab>,
    /// Why the section shows nothing (a setting that hides it), or "".
    pub hidden: String,
    /// Entries the setting lets the codex show in this section, before the search.
    pub total: usize,
    /// The entries whose name holds the words searched for, in any letter case.
    pub entries: Vec<CodexEntry>,
    pub detail: Option<CodexDetail>,
    /// A line for an empty list that is not hidden: nothing met, nothing found.
    pub empty: String,
}
say::fields!(CodexView { on, section, query, tabs, hidden, total, entries, detail, empty });

impl CodexView {
    pub fn off() -> Self {
        CodexView {
            on: false,
            section: "foes",
            query: String::new(),
            tabs: vec![],
            hidden: String::new(),
            total: 0,
            entries: vec![],
            detail: None,
            empty: String::new(),
        }
    }
}

pub struct CodexSources<'a> {
    pub tables: Option<&'a Tables>,
    pub spell_names: Option<&'a [String]>,
    pub spell_rules: &'a [SpellRule],
    pub party: &'a [MemberView],
    pub bestiary: &'a BestiaryView,
    pub spell_level: &'static str,
    pub compare: bool,
    pub town: &'a TownView,
    pub notes: &'static str,
    pub visited: &'a dyn Fn(i32) -> bool,
    pub near: &'a dyn Fn(i32, i32, i32) -> bool,
}

/// One section before it is drawn: why it is hidden or empty, its entries, and how to get the details of one.
struct Section<'a> {
    hidden: String,
    entries: Vec<CodexEntry>,
    empty: &'static str,
    detail: Box<dyn Fn(i32) -> Option<CodexDetail> + 'a>,
}

fn hidden<'a>(why: &str) -> Section<'a> {
    Section { hidden: why.into(), entries: vec![], empty: "", detail: Box::new(|_| None) }
}

/// Sorts by name, ignoring case: punctuation, then digits, then letters.
fn by_name(mut entries: Vec<CodexEntry>) -> Vec<CodexEntry> {
    const MARKS: &str = " _-,;:!?.'\"()[]{}@*/\\&#%`^+<=>|~$";
    let place = |c: char| MARKS.find(c).unwrap_or(MARKS.len() + c.to_ascii_lowercase() as usize);
    entries.sort_by_cached_key(|e| (e.name.chars().map(place).collect::<Vec<_>>(), e.id));
    entries
}

fn fights(n: i32) -> String {
    format!("{n} {}", if n == 1 { "fight" } else { "fights" })
}

fn foes<'a>(src: &CodexSources<'a>) -> Section<'a> {
    let b = src.bestiary;
    if !b.on {
        return hidden(&format!("{} (the Foe details setting).", b.why.trim_end_matches('.')));
    }
    let note = |n: i32| if n != 0 { format!("met in {}", fights(n)) } else { "not met".into() };
    let entry = |c: &crate::foes::MetCard| CodexEntry { id: c.kind, name: c.name.clone(), note: note(c.fights) };
    let detail = move |id| {
        let c = b.cards.iter().find(|c| c.kind == id)?;
        let mut lines = c.lines.clone();
        let areas: Vec<_> = c.areas.iter().map(|&a| place_name(a)).collect();
        let areas = if areas.is_empty() { String::new() } else { format!(", in {}", areas.join(", ")) };
        lines.push(match c.fights {
            0 => "Not met yet.".into(),
            n => format!("Met in {}, up to {} at once{areas}.", fights(n), c.most),
        });
        Some(CodexDetail { id, title: c.name.clone(), lines })
    };
    Section {
        hidden: String::new(),
        entries: by_name(b.cards.iter().map(entry).collect()),
        empty: "No foe met yet. The Foe details setting can show every kind.",
        detail: Box::new(detail),
    }
}

/// The items the compare can be asked about: worn or carried by a member, or on the town board's blacksmith lists.
fn items<'a>(src: &CodexSources<'a>) -> Section<'a> {
    if !src.compare {
        return hidden("Hidden by the Item compare setting (Off, as in the original game). Items have no record of what the party has seen: with it on the codex shows what the party wears or carries and the blacksmith's lists.");
    }
    let Some(tables) = src.tables else { return hidden("The item table could not be read from this ROM.") };
    let mut found: BTreeMap<i32, String> = BTreeMap::new();
    for m in src.party {
        for (list, how) in [(&m.worn, "worn"), (&m.pack, "carried")] {
            for &i in list {
                found.entry(i).or_insert_with(|| format!("{how} by {}", m.name));
            }
        }
    }
    for l in src.town.shop.iter().flat_map(|s| &s.lists) {
        for it in &l.items {
            found.entry(it.index).or_insert_with(|| format!("{}, {}", l.title, src.town.title));
        }
    }
    let entry = |(&id, note): (&i32, &String)| Some(CodexEntry { id, name: tables.item(id)?.name.clone(), note: note.clone() });
    let entries = by_name(found.iter().filter_map(entry).collect());
    let party = src.party;
    let detail = move |id| {
        let r#where = found.get(&id)?;
        let p = pick(tables, party, id)?;
        let mut lines = vec![p.summary, format!("Where: {where}.")];
        if p.lines.is_empty() {
            lines.push("No party to compare with.".into());
        }
        lines.extend(p.lines.iter().map(|l| format!("{}: {}", l.name, if l.text.is_empty() { "cannot use it" } else { &l.text })));
        Some(CodexDetail { id, title: p.name, lines })
    };
    let empty = "Nothing worn or carried yet, and no blacksmith's list on show.";
    Section { hidden: String::new(), entries, empty, detail: Box::new(detail) }
}

/// "1-3": a spell's level and its number within the level.
fn spell_number(code: i32) -> String {
    format!("{}-{}", spell_at(code).1, number_in_level(code))
}

/// Exactly the spells the spell book lists at this setting: those known, and with "Where sold" the ones it lists as not known yet.
fn spells<'a>(src: &CodexSources<'a>) -> Section<'a> {
    let book = spell_book_view(src.spell_rules, None, src.party, None, src.spell_level);
    if !book.on {
        return hidden(book.why);
    }
    // By the spell's index in the list of 96: who knows it, and where it is sold.
    let mut shown: BTreeMap<i32, (Vec<String>, String)> = BTreeMap::new();
    let code = |list: &str, level: i32, number: i32| {
        let first = if list == "sorcerer" { 0 } else { 48 };
        (first..first + 48).filter(|&code| spell_at(code).1 == level).nth(number as usize - 1)
    };
    for c in &book.casters {
        for code in c.known.iter().filter_map(|k| code(c.list, k.level, k.number)) {
            shown.entry(code).or_default().0.push(c.name.clone());
        }
        for (code, u) in c.unknown.iter().filter_map(|u| Some((code(c.list, u.level, u.number)?, u))) {
            let sold = &mut shown.entry(code).or_default().1;
            if sold.is_empty() {
                sold.clone_from(&u.sold);
            }
        }
    }
    let (names, rules) = (src.spell_names, src.spell_rules);
    let entry = |&code: &i32| {
        let list = if spell_at(code).0 == "sorcerer" { "Sorcerer" } else { "Cleric" };
        CodexEntry { id: code, name: spell_name(names, code), note: format!("{list} {}", spell_number(code)) }
    };
    let entries = shown.keys().map(entry).collect();
    let sold_too = src.spell_level == "where";
    let detail = move |id| {
        let (known_by, sold) = shown.get(&id)?;
        let rule = &rules[id as usize];
        let sorcerer = spell_at(id).0 == "sorcerer";
        let (whose, who, one, other) = if sorcerer {
            ("Sorcerer's", "sorcerers and archers", "a sorcerer", "an archer")
        } else {
            ("Cleric's", "clerics and paladins", "a cleric", "a paladin")
        };
        let needs = |job: i32| caster_of(job).and_then(|c: Caster| c.needs(rule.level));
        let (first, second) = if sorcerer { (needs(4), needs(2)) } else { (needs(3), needs(1)) };
        let points = if rule.sp == 1 && matches!(rule.per, None | Some("lv")) { "point" } else { "points" };
        let cost = match rule.per {
            Some("lv") => format!("{} spell {points} a level of the caster", rule.sp),
            _ => format!("{} spell {points}", sp_words(rule, 1)),
        };
        let gems = if rule.gems != 0 { format!(" and {} gems", rule.gems) } else { String::new() };
        let when = match rule.when {
            "fight" => "in a fight only",
            "peace" => "out of a fight only",
            _ => "in or out of a fight",
        };
        let r#where = match rule.r#where {
            "out" => ", outdoors only",
            "in" => ", indoors only",
            _ => "",
        };
        let late = second.map_or("; the other class never casts it".into(), |level| format!(", {level} for {other}"));
        let mut lines = vec![
            format!("{whose} spell {} ({who} cast it).", spell_number(id)),
            format!("Costs {cost}{gems}."),
            format!("Cast {when}{where}."),
            format!("Needs level {} for {one}{late}.", first.unwrap_or(0)),
        ];
        lines.extend(rule.ban.map(|ban| format!("Some places forbid it ({ban}).")));
        lines.push(if known_by.is_empty() { "Nobody in the party knows it.".into() } else { format!("Known by: {}.", known_by.join(", ")) });
        if sold_too && !sold.is_empty() {
            lines.push(format!("Where: {sold}."));
        }
        Some(CodexDetail { id, title: spell_name(names, id), lines })
    };
    let empty = if book.casters.is_empty() { "Nobody in the party casts spells yet." } else { "" };
    Section { hidden: String::new(), entries, empty, detail: Box::new(detail) }
}

/// As the skills check lists them: a skill the world asks for, or one a member holds.
fn skills<'a>(src: &CodexSources<'a>) -> Section<'a> {
    let party = src.party;
    let who = move |name: &str| -> Vec<&str> { party.iter().filter(|m| m.skills.contains(&name)).map(|m| &m.name[..]).collect() };
    let shown: Vec<_> = WORLD_SKILLS.iter().filter(|s| s.need > 0 || !who(s.name).is_empty()).collect();
    let entry = |s: &&WorldSkill| {
        let note = match s.need {
            0 => "helps its owner".into(),
            1 => "needs one in the party".into(),
            n => format!("needs {n} in the party"),
        };
        CodexEntry { id: s.number, name: s.name.into(), note }
    };
    let entries = by_name(shown.iter().map(entry).collect());
    let taught = matches!(src.notes, "hints" | "full");
    let detail = move |id| {
        let s = shown.iter().find(|s| s.number == id)?;
        let has = who(s.name);
        let lines = vec![
            s.matters.into(),
            match s.need {
                0 => "Helps only the member who has it.".into(),
                1 => "The party needs one member with it.".into(),
                n => format!("The party needs {n} members with it."),
            },
            if has.is_empty() { "Nobody in the party has it.".into() } else { format!("Has it: {}.", has.join(", ")) },
            if taught { format!("Taught: {}.", s.taught) } else { "Where it is taught follows the Place notes setting (Hints or Full).".into() },
        ];
        Some(CodexDetail { id, title: s.name.into(), lines })
    };
    Section { hidden: String::new(), entries, empty: "", detail: Box::new(detail) }
}

fn towns<'a>(src: &CodexSources<'a>) -> Section<'a> {
    let (notes, visited, near) = (src.notes, src.visited, src.near);
    if notes == "off" {
        return hidden("Hidden by the Place notes setting (Off, as in the original game).");
    }
    let shown = move |a: &i32| (0..crate::prices::TOWNS).contains(a) && (notes != "seen" || visited(*a));
    let entry = |a: i32| CodexEntry { id: a, name: place_name(a), note: if visited(a) { "visited" } else { "not visited" }.into() };
    let detail = move |id| {
        let v = Some(id).filter(shown).map(|id| town_view(id, None, notes, |x, y| near(id, x, y), None))?;
        let line = |l: &crate::town::BoardLine| match l.x.zip(l.y) {
            Some((x, y)) => format!("{x},{y}: {}", l.text),
            None => l.text.into(),
        };
        let mut lines: Vec<_> = v.lines.iter().map(line).collect();
        if lines.is_empty() {
            lines.push(v.why.into());
        }
        Some(CodexDetail { id, title: v.title, lines })
    };
    Section {
        hidden: String::new(),
        entries: (0..crate::prices::TOWNS).filter(shown).map(entry).collect(),
        empty: "No town visited yet. The Place notes setting can show every town.",
        detail: Box::new(detail),
    }
}

/// The codex: the section chosen, the entries whose name holds the words searched, and the entry opened (-1 for none).
pub fn codex_view(section: &'static str, query: &str, entry: i32, src: &CodexSources) -> CodexView {
    let make = [foes, items, spells, skills, towns];
    let sections: Vec<_> = CODEX_SECTIONS.iter().zip(make).map(|(s, make)| (s, make(src))).collect();
    let tabs = sections.iter().map(|(s, sec)| CodexTab { value: s.value, label: s.label, count: sec.entries.len() }).collect();
    let chosen = sections.into_iter().find(|(s, _)| s.value == section).map_or_else(|| hidden(""), |s| s.1);
    let total = chosen.entries.len();
    let want = query.to_lowercase();
    let entries: Vec<_> = chosen.entries.into_iter().filter(|e| e.name.to_lowercase().contains(&want)).collect();
    CodexView {
        on: true,
        section,
        query: query.into(),
        tabs,
        total,
        detail: if entry >= 0 && chosen.hidden.is_empty() { (chosen.detail)(entry) } else { None },
        empty: if !chosen.hidden.is_empty() {
            String::new()
        } else if total == 0 {
            chosen.empty.into()
        } else if entries.is_empty() {
            format!("No name holds \"{query}\".")
        } else {
            String::new()
        },
        hidden: chosen.hidden,
        entries,
    }
}
