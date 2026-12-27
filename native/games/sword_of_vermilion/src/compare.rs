// SPDX-License-Identifier: GPL-3.0-only
//! What the game asks right now, compared: a thing at a shop's counter, a thing to sell, a piece on the Equip page, goods and
//! spells about to be used, an open chest, a night at the inn, the church's cures. The rules are the cartridge's own:
//!
//! - a sword's figure is added to STR, a shield's or an armour's to AC, while it is worn;
//! - a hit of the sword takes STR from a foe, with every sword at the same reach and rhythm; an enemy's hit takes its own
//!   figure less an eighth of AC, and at least 1 ($B5A8).

use crate::automap::{is_playing, FIRST_PERSON, MENU};
use crate::books::{self, ARIES, BATTLE_BOOKS, EXTRIOS, INAUDIOS, LUMINOS, TOXIOS};
use crate::goods;
use crate::kit::*;
use crate::offer::{cell, figure, more, row, Answer, Brief, Kind, ListPlace, Offer, NOW};
use shared::comparetable::CompareRow;
use shared::Bytes;

/// RAM: 5 in `MENU` while a choice of the main menu runs, and which it is.
const CHOSEN: i32 = 5;
const CHOICE: i32 = 0xc418;
const TALK: i32 = 0;
const ITEM: i32 = 1;
const OPEN: i32 = 3;
const MAGIC: i32 = 4;
const EQUIP: i32 = 5;
/// The step each of them is at.
const SHOP_STEP: i32 = 0xc41e;
const ITEM_STEP: i32 = 0xc420;
const MAGIC_STEP: i32 = 0xc424;
const EQUIP_STEP: i32 = 0xc426;
const OPEN_STEP: i32 = 0xc42a;
/// The line under the cursor in a shop, its count of stock, its kind, and the stock.
const SHOP_LINE: i32 = 0xc4a0;
const STOCK_COUNT: i32 = 0xc4a2;
const SHOP_KIND: i32 = 0xc4a6;
const STOCK: i32 = 0xc4b4;
/// The lines of the lists of goods, books and the church.
const ITEM_LINE: i32 = 0xc440;
const BOOK_LINE: i32 = 0xc460;
const CHURCH_LINE: i32 = 0xc500;
/// On the Equip page: how many pieces are listed, the slot, the line, and the list.
const EQUIP_COUNT: i32 = 0xc4e0;
const EQUIP_SLOT: i32 = 0xc4e4;
const EQUIP_LINE: i32 = 0xc4e6;
const EQUIP_LIST: i32 = 0xc4e8;
/// A chest or a thing on the ground ahead: opened, there, something inside, then its kind and what it is.
const OPENED: i32 = 0xc56b;
const CHEST: i32 = 0xc56c;
const INSIDE: i32 = 0xc56f;
const REWARD_KIND: i32 = 0xc570;
const REWARD: i32 = 0xc572;

/// The cartridge's prices for a night, for lifting a curse and for curing poison, by town.
const INN: i32 = 0x21f08;
const LIFTING: i32 = 0x21f40;
const CURING: i32 = 0x21f78;
const SERVICE_TOWNS: i32 = 14;

const CRIMSON_ARMOR: i32 = 0x37;
const POISON_SHIELD: i32 = 0x23;

fn brief(text: &str, by: i32) -> Brief {
    Brief { text: text.into(), by }
}

/// STR or AC with `next` worn in `slot` instead of what is there, and the answer in a line.
fn change(ram: &[u8], t: &Tables, slot: usize, next: Option<&Piece>) -> Answer {
    let old = t.worn(ram, slot);
    let value = |piece: Option<&Piece>| piece.map_or(0, |p| p.value);
    let now = ram.u16(if slot == SWORD { STR } else { AC });
    let after = (now - value(old.as_ref()) + value(next)) & 0x7fff;
    let by = after - now;
    let heads = [old.as_ref(), next].map(|piece| piece.map_or("None", |p| &p.name));
    if slot == SWORD {
        let rows = match (&old, next) {
            (Some(_), Some(_)) => vec![row("STR", "damage a hit", vec![figure(now, after)])],
            _ => {
                let hit = |piece: Option<&Piece>, damage| piece.map_or("none".into(), |_| n(damage));
                let dir = if next.is_some() { 1 } else { -i32::from(old.is_some()) };
                vec![
                    row("Damage", "a hit", vec![cell(hit(old.as_ref(), now), hit(next, after), dir)]),
                    row("STR", "", vec![figure(now, after)]),
                ]
            }
        };
        let answer = match (&old, next) {
            (Some(_), None) => Answer::new("Without a sword you cannot strike", -1),
            (None, None) => Answer::new("No sword to strike with", 0),
            (None, Some(_)) => Answer::new(format!("Lets you strike: {} damage a hit", n(after)), 1),
            _ if by == 0 => Answer::new("The same damage a hit", 0),
            _ => Answer::new(format!("{} {} damage a hit", n(by.abs()), more(by)), by.signum()),
        };
        return Answer { brief: vec![brief(if next.is_some() { "STR" } else { "No sword" }, by)], ..answer.rows(rows, heads) };
    }
    let blocked = blocks(after) - blocks(now);
    let answer = match (blocked, by) {
        (0, 0) => Answer::new("It blocks the same", 0),
        (0, _) => Answer::new(format!("{} AC {}, but it blocks the same of a hit", n(by.abs()), more(by)), by.signum()),
        _ => Answer::new(format!("Blocks {} HP {} of each hit", n(blocked.abs()), more(blocked)), blocked.signum()),
    };
    let rows = vec![
        row("AC", "", vec![figure(now, after)]),
        row("Blocks", "HP a hit", vec![figure(blocks(now), blocks(after))]),
    ];
    let mut changes = vec![brief("AC", by)];
    if blocked != 0 {
        changes.push(brief("Blocks", blocked));
    }
    Answer { brief: changes, ..answer.rows(rows, heads) }
}

/// What a piece does beside its figure.
fn traits(p: &Piece) -> Vec<String> {
    let mut notes = Vec::new();
    if p.cursed {
        notes.push("Once worn it stays on, and no spell works, in a fight or out of it, until a church lifts the curse".into());
    }
    match p.id {
        CRIMSON_ARMOR => notes.push("Gives 5 HP back with each step ahead outside and in caves".into()),
        POISON_SHIELD => notes.push("No enemy can poison you while you wear it".into()),
        _ => {}
    }
    notes
}

fn with_curse(mut answer: Answer, p: &Piece) -> Answer {
    if p.cursed {
        answer.verdict += ", but cursed: no spell will work";
        answer.tone = -1;
        answer.brief.push(brief("Cursed: no spells", 0));
    }
    answer
}

/// A piece not yet his: bought at `ask`, or found.
fn kit_answer(ram: &[u8], rom: &[u8], t: &Tables, p: &Piece, ask: Option<i64>) -> Answer {
    let old = t.worn(ram, p.slot);
    let mut answer = change(ram, t, p.slot, Some(p));
    let missing = ask.map_or(0, |ask| ask - kims(ram));
    let mut notes = traits(p);
    if p.cursed {
        notes.push(format!("Not worn, a shop pays {} for it", n(sale(rom, KIT, p.id))));
    }
    if let Some(old) = &old {
        let pays = sale(rom, KIT, old.id);
        if old.cursed {
            notes.push(format!("Your {} is cursed: that must be lifted first", old.name));
        } else if old.id != p.id && pays != 0 && answer.tone > 0 && !p.cursed {
            notes.push(if missing > 0 && pays >= missing {
                format!("Sell your {} first ({}) and you can pay", old.name, n(pays))
            } else {
                format!("Your {} then sells for {}", old.name, n(pays))
            });
        }
    }
    answer.notes = notes;
    match () {
        _ if old.is_some_and(|old| old.id == p.id) => answer.instead("The same as you wear: a second adds nothing", 0),
        _ if holds(ram, KIT, p.id) => answer.instead("You have one in the bag: a second adds nothing", 0),
        _ if p.cursed => with_curse(answer, p),
        _ => answer.note("It goes in the bag: wear it with Equip"),
    }
}

/// The best of these pieces for each slot, where it beats what is worn.
fn best(ram: &[u8], t: &Tables, pieces: &[Piece]) -> Vec<Piece> {
    let of_slot = |slot| {
        let old = t.worn(ram, slot);
        if old.as_ref().is_some_and(|old| old.cursed) {
            return None;
        }
        // The first of those that are equal.
        let top = pieces.iter().rev().filter(|p| p.slot == slot && !p.cursed).max_by_key(|p| p.value)?;
        (top.value > old.map_or(0, |old| old.value)).then(|| top.clone())
    };
    (SWORD..=ARMOUR).filter_map(of_slot).collect()
}

/// The church's price in this town.
fn service(ram: &[u8], rom: &[u8], table: i32) -> Option<i64> {
    let town = ram.u16(TOWN);
    (town < SERVICE_TOWNS).then(|| price(rom, table + town * 4))
}

/// Anything not yet his, with what the bag and the purse say of it. `ask` is the shop's price; without one it was found.
fn new_thing(ram: &[u8], rom: &[u8], t: &Tables, kind: usize, word: i32, ask: Option<i64>) -> Offer {
    let id = word & 0xff;
    let book = t.book(word).filter(|_| kind == BOOK);
    let piece = t.piece(word).filter(|_| kind == KIT);
    let (title, sub, mut answer) = if let Some(book) = book {
        let answer = books::answer(ram, rom, t, book);
        let answer = if holds(ram, BOOK, id) {
            Answer { verdict: "You have this book: a second adds nothing".into(), tone: 0, ..answer }
        } else {
            answer
        };
        (&book.name[..], books::sub(id), answer)
    } else if let Some(piece) = &piece {
        (&piece.name[..], SLOTS[piece.slot], kit_answer(ram, rom, t, piece, ask))
    } else {
        let name = t.goods.get(id as usize).map_or("", |name| name);
        (name, "Goods", goods::new_answer(ram, id, service(ram, rom, CURING)))
    };
    if bag(ram, kind).len() >= FULL {
        let way = if ask.is_some() { "sell" } else { "drop" };
        let verdict = std::mem::take(&mut answer.verdict);
        answer.notes.insert(0, verdict);
        answer = answer.instead(format!("You hold {FULL} already, and no more fit: {way} one first"), -1);
    }
    let offer = answer.offer(if ask.is_some() { Kind::Buy } else { Kind::Found }, title, sub);
    match ask {
        Some(ask) => offer.costs(ram, ask),
        None => offer,
    }
}

/// A thing found; kinds as the game counts them.
pub fn found(ram: &[u8], rom: &[u8], t: &Tables, kind: usize, word: i32) -> Offer {
    new_thing(ram, rom, t, kind, word, None)
}

/// What giving a thing up means: sold, or dropped for good.
fn give_up(ram: &[u8], rom: &[u8], t: &Tables, kind: usize, word: i32, as_: Kind) -> Offer {
    let id = word & 0xff;
    let is_sold = as_ == Kind::Sell;
    let pays = sale(rom, kind, id);
    let again = stock(ram, rom, kind).into_iter().find(|s| is_sold && s.word & 0xff == id);
    let again: Vec<String> = again.iter().map(|s| format!("This shop asks {} for one", n(s.price))).collect();
    let last = (!is_sold).then(|| format!("Gone for good: a shop pays {} for it", n(pays)));
    let paid = |offer: Offer| if is_sold { offer.pays(ram, pays) } else { offer };
    if let Some(p) = t.piece(word).filter(|_| kind == KIT) {
        let answer = if word & WORN != 0 {
            if p.cursed {
                let answer = Answer::new("The shop will not take it: worn and cursed", -1).note("A church lifts the curse, then it can be sold");
                return answer.offer(as_, &p.name, SLOTS[p.slot]);
            }
            change(ram, t, p.slot, None).notes(again)
        } else if p.cursed {
            Answer::new("Cursed: better sold than worn", 1)
        } else if p.value > t.worn(ram, p.slot).map_or(0, |old| old.value) {
            let better = change(ram, t, p.slot, Some(&p)).notes(again);
            let verdict = better.verdict[..1].to_lowercase() + &better.verdict[1..];
            better.instead(format!("It is better than what you wear: {verdict}"), -1)
        } else {
            Answer::new("You do not wear it: you lose nothing by it", 0).notes(again)
        };
        return paid(answer.offer(as_, &p.name, SLOTS[p.slot]));
    }
    if let Some(book) = t.book(word).filter(|_| kind == BOOK) {
        let answer = if bag(ram, BOOK).iter().filter(|w| *w & 0xff == id).count() > 1 {
            Answer::new("You keep the other one", 0)
        } else {
            let notes = std::iter::once(books::words(ram, rom, t, book)).chain(again).chain(last).collect();
            Answer::new("You lose this spell", -1).notes(notes)
        };
        return paid(answer.offer(as_, &book.name, books::sub(id)));
    }
    let name = t.goods.get(id as usize).map_or("", |name| name);
    if word & QUEST != 0 {
        let way = if is_sold { "The shop will not take it" } else { "It cannot be dropped" };
        return Answer::new(format!("{way}: your quest needs it"), -1).offer(as_, name, "Goods");
    }
    paid(Answer::new(goods::words(id), 0).notes(again.into_iter().chain(last).collect()).offer(as_, name, "Goods"))
}

/// At the counter with nothing under the cursor: the purse, and what here beats all that is worn or held.
fn idle(ram: &[u8], rom: &[u8], t: &Tables, kind: usize) -> Offer {
    let stock = stock(ram, rom, kind);
    let title = ["Goods", "Weapons and armour", "Magic"][kind];
    if kind == BOOK && !stock.is_empty() {
        let row = |s: &Stocked| {
            let book = t.book(s.word)?;
            let what = if holds(ram, BOOK, book.id) { "you have it".into() } else { format!("{} kims", n(s.price)) };
            Some(row(&book.name[..], &what, vec![cell("", n(book.mp), 0), cell("", books::short_words(ram, rom, book.id), 0)]))
        };
        let answer = Answer::new("Pick one to see it beside what you have", 0).rows(stock.iter().filter_map(row).collect(), ["MP", "Does"]);
        let mut offer = answer.offer(Kind::Idle, title, "").purse(ram);
        offer.table.layout = "many";
        return offer;
    }
    if kind != KIT {
        return Answer::new("Pick something to see what it does", 0).offer(Kind::Idle, title, "").purse(ram);
    }
    let mine: Vec<Piece> = bag(ram, KIT).into_iter().filter_map(|word| t.piece(word)).filter(|p| !p.cursed).collect();
    let sold: Vec<Piece> = stock.iter().filter_map(|s| t.piece(s.word)).collect();
    let mut better = best(ram, t, &sold);
    better.retain(|p| !mine.iter().any(|m| m.slot == p.slot && m.value >= p.value));
    let have = kims(ram);
    let ask = |p: &Piece| stock.iter().find(|s| s.word & 0xff == p.id).map_or(0, |s| s.price);
    let line = |p: &Piece| {
        // The row in HP: damage a hit, or what is blocked of one.
        let of_hits = change(ram, t, p.slot, Some(p)).rows.into_iter().find(|r| r.what.is_some());
        row(&p.name[..], &format!("{} kims", n(ask(p))), of_hits.map_or(Vec::new(), |r| r.cells))
    };
    let rows: Vec<CompareRow> = better.iter().map(line).collect();
    let can: Vec<&Piece> = better.iter().filter(|p| ask(p) <= have).collect();
    let verdict = match () {
        _ if rows.is_empty() => "Nothing here beats what you have".into(),
        _ if can.is_empty() => format!("The best here, but you cannot pay for {} yet", if rows.len() > 1 { "any" } else { "it" }),
        _ if can.len() < rows.len() => {
            format!("The best here: you can pay for {}", can.iter().map(|p| &p.name[..]).collect::<Vec<_>>().join(" or "))
        }
        _ if better.iter().map(ask).sum::<i64>() > have => "The best here for you, but you cannot pay for all".into(),
        _ => "The best here for you".into(),
    };
    let mut answer = Answer::new(verdict, i32::from(!can.is_empty()));
    if !rows.is_empty() {
        answer = answer.rows(rows, NOW).note("Each alone: damage a hit for a sword, HP blocked a hit for the rest");
    }
    answer.offer(Kind::Idle, title, "").purse(ram)
}

/// The steps of `SHOP_STEP`: asked for something, in the list of the stock, in the list of what he sells, and the last of a
/// shop; then those of the inn and the church.
const ASKED: i32 = 0x06;
const SHOP_LAST: i32 = 0x17;
const STOCK_STEPS: [i32; 2] = [0x0c, 0x0d];
const SELL_STEPS: [i32; 3] = [0x13, 0x14, 0x15];
const INN_STEPS: [i32; 3] = [0x1c, 0x1d, 0x1e];
const CHURCH_MENU: i32 = 0x22;
const LIFT_STEPS: [i32; 3] = [0x25, 0x26, 0x27];
const CURE_STEPS: [i32; 3] = [0x28, 0x29, 0x2a];
/// The keeper of Malaga's item shop talks in steps of his own until he has had his way ($1B4A4, $1BA44), and the bytes set
/// once he robbed the hero and once he paid for it.
const MALAGA: i32 = 7;
const THEFT_STEPS: std::ops::RangeInclusive<i32> = 0x2d..=0x34;
const ROBBED: i32 = 0xc755;
const REPAID: i32 = 0xc757;
/// The inn of the second town has a price of its own until its story is done.
const WATLING: i32 = 2;
const WATLING_DONE: i32 = 0xc77c;

pub fn is_shopping(ram: &[u8]) -> bool {
    ram.u16(MENU) == CHOSEN && ram.u16(CHOICE) == TALK && (ASKED..=SHOP_LAST).contains(&ram.u16(SHOP_STEP))
}

fn talk(ram: &[u8], rom: &[u8], t: &Tables) -> Option<Offer> {
    let step = ram.u16(SHOP_STEP);
    let town = ram.u16(TOWN);
    if town == MALAGA && THEFT_STEPS.contains(&step) && ram.u8(ROBBED) == 0 && ram.u8(REPAID) == 0 {
        let answer = Answer::new("He takes every sword and every kim you have, whatever you buy", -1)
            .note("Spend your kims elsewhere first: armour and books are safe")
            .note("It leads to a better sword, much later in the story");
        return Some(answer.offer(Kind::Idle, "Beware", "").purse(ram));
    }
    if (ASKED..=SHOP_LAST).contains(&step) {
        let kind = Some(ram.u16(SHOP_KIND) as usize).filter(|&kind| kind <= BOOK)?;
        let line = ram.u16(SHOP_LINE) as usize;
        if STOCK_STEPS.contains(&step) {
            let count = ram.u16(STOCK_COUNT) as usize;
            let word = ram.u16(STOCK + line as i32 * 2);
            let thing = stock(ram, rom, kind).into_iter().nth(line).filter(|s| line < count && s.word == word)?;
            return Some(new_thing(ram, rom, t, kind, word, Some(thing.price)).at(ListPlace::stock(line, count)));
        }
        if SELL_STEPS.contains(&step) {
            let held = bag(ram, kind);
            return Some(give_up(ram, rom, t, kind, *held.get(line)?, Kind::Sell).at(ListPlace::bag(line, held.len())));
        }
        return Some(idle(ram, rom, t, kind));
    }
    let lift = |ram: &[u8]| {
        let cursed = !t.cursed(ram).is_empty();
        let answer = if cursed { lifted(ram, t) } else { Answer::new("Nothing you wear is cursed", 0) };
        (cursed, answer.offer(Kind::Church, "Lift the curse", ""))
    };
    let cure = |ram: &[u8]| {
        let sick = ram.u16(POISONED) != 0;
        let answer = if sick { goods::cure(ram, false, "the kims would be lost") } else { Answer::new("You are not poisoned", 0) };
        (sick, answer.offer(Kind::Church, "Cure the poison", ""))
    };
    let line = ram.u16(CHURCH_LINE);
    let ((is_needed, offer), prices) = match step {
        _ if town >= SERVICE_TOWNS => return None,
        _ if INN_STEPS.contains(&step) && (town != WATLING || ram.u8(WATLING_DONE) != 0) => ((true, rest(ram)), INN),
        _ if LIFT_STEPS.contains(&step) || step == CHURCH_MENU && line == 0 => (lift(ram), LIFTING),
        _ if CURE_STEPS.contains(&step) || step == CHURCH_MENU && line == 1 => (cure(ram), CURING),
        _ => return None,
    };
    Some(if is_needed { offer.costs(ram, service(ram, rom, prices)?) } else { offer })
}

/// A night at the inn.
fn rest(ram: &[u8]) -> Offer {
    let rows = [("HP", HP, MAX_HP), ("MP", MP, MAX_MP)].map(|(label, now, most)| row(label, "", vec![figure(ram.u16(now), ram.u16(most))]));
    let answer = if rows.iter().any(|r| r.cells[0].dir > 0) {
        Answer::new("All your HP and MP back", 1).rows(rows.to_vec(), NOW)
    } else {
        Answer::new("You are rested already: nothing to gain", 0)
    };
    let poison = (ram.u16(POISONED) != 0).then(|| "A night does not cure poison: the church does".to_string());
    answer.notes(poison.into_iter().collect()).offer(Kind::Rest, "A night at the inn", "")
}

/// STR and AC with the curses gone. The cartridge takes an empty slot for a cursed one and adds 256 STR for it ($1CE20).
pub fn lifted(ram: &[u8], t: &Tables) -> Answer {
    let cursed = t.cursed(ram);
    let empty = (SWORD..=ARMOUR).filter(|&slot| t.worn(ram, slot).is_none()).count() as i32;
    let loss = |sword: bool| cursed.iter().filter(|p| (p.slot == SWORD) == sword).map(|p| p.value).sum::<i32>();
    let (str, ac) = (ram.u16(STR), ram.u16(AC));
    let (str_after, ac_after) = ((str - loss(true) + 256 * empty) & 0xffff, (ac - loss(false)) & 0xffff);
    let has_sword = cursed.iter().any(|p| p.slot == SWORD);
    let mut rows = Vec::new();
    if has_sword {
        rows.push(row("Damage", "a hit", vec![cell(n(str), "none", -1)]));
    }
    if str_after != str {
        // What an empty slot adds is no reason to seek it, so it is not marked as better.
        let mut gained = figure(str, str_after);
        gained.dir = gained.dir.min(0);
        rows.push(row("STR", "", vec![gained]));
    }
    if ac_after != ac {
        rows.push(row("AC", "", vec![figure(ac, ac_after)]));
    }
    let names = cursed.iter().map(|p| &p.name[..]).collect::<Vec<_>>().join(" and ");
    let (come, bagged) = match cursed.len() {
        2.. => ("come", "They stay in your bag, still cursed: sell them"),
        _ => ("comes", "It stays in your bag, still cursed: sell it"),
    };
    let answer = if has_sword {
        Answer::new(format!("{names} {come} off: you cannot strike until you wear a sword"), 0).note("Your spells work again")
    } else {
        Answer::new(format!("{names} {come} off and your spells work again"), 1)
    };
    answer.note(bagged).rows(rows, NOW)
}

const ITEM_DROP: [i32; 2] = [5, 6];
const ITEM_USE: i32 = 9;

fn items(ram: &[u8], rom: &[u8], t: &Tables) -> Option<Offer> {
    let step = ram.u16(ITEM_STEP);
    let (held, line) = (bag(ram, GOODS), ram.u16(ITEM_LINE) as usize);
    let word = *held.get(line)?;
    let offer = match step {
        ITEM_USE => goods::use_answer(ram, t, word & 0xff).offer(Kind::Use, t.goods.get((word & 0xff) as usize)?, "Use now"),
        _ if ITEM_DROP.contains(&step) => give_up(ram, rom, t, GOODS, word, Kind::Drop),
        _ => return None,
    };
    Some(offer.at(ListPlace::bag(line, held.len())))
}

const BOOK_DROP: [i32; 2] = [4, 5];
const CAST: i32 = 7;
const READY: [i32; 2] = [13, 14];

fn magic(ram: &[u8], rom: &[u8], t: &Tables) -> Option<Offer> {
    let step = ram.u16(MAGIC_STEP);
    let (held, line) = (bag(ram, BOOK), ram.u16(BOOK_LINE) as usize);
    let word = *held.get(line)?;
    let book = t.book(word)?;
    let offer = match step {
        CAST => cast_answer(ram, rom, t, book).offer(Kind::Cast, &book.name, books::sub(book.id)),
        _ if BOOK_DROP.contains(&step) => give_up(ram, rom, t, BOOK, word, Kind::Drop),
        _ if READY.contains(&step) => {
            let answer = match book.id {
                BATTLE_BOOKS.. => Answer::new("Not for a fight: choose Cast", 0).note(books::words(ram, rom, t, book)),
                _ if word & WORN != 0 => Answer { verdict: "Ready now".into(), tone: 0, ..books::answer(ram, rom, t, book) },
                _ => books::answer(ram, rom, t, book),
            };
            answer.offer(Kind::Ready, &book.name, books::sub(book.id))
        }
        _ => return None,
    };
    Some(offer.at(ListPlace::bag(line, held.len())))
}

/// A spell cast from the menu, now and here. The game takes the MP before it looks whether the spell can work.
fn cast_answer(ram: &[u8], rom: &[u8], t: &Tables, book: &Book) -> Answer {
    let Book { id, mp, .. } = *book;
    let have = ram.u16(MP);
    let lost = "the MP would be lost";
    let mut answer = match books::healed(ram, id) {
        _ if id < BATTLE_BOOKS => {
            return Answer::new("Only for fights: choose Ready, then press A in a fight", 0).note(books::words(ram, rom, t, book));
        }
        _ if !t.cursed(ram).is_empty() => {
            return Answer::new("No spell works while you wear a cursed piece", -1).note("A church lifts the curse");
        }
        _ if mp > have => return Answer::new(format!("Not enough MP: it takes {mp}, and you have {have}"), -1),
        Some(heal) => {
            let heal = heal.unwrap_or(0xffff);
            goods::refill(ram, "HP", heal, heal, lost)
        }
        None if id == TOXIOS => goods::cure(ram, false, lost),
        None => {
            let here = match id {
                LUMINOS => goods::is_dark(ram),
                EXTRIOS => goods::in_cave(ram),
                ARIES | INAUDIOS => goods::is_outdoors(ram),
                _ => true,
            };
            if here { Answer::new(books::words(ram, rom, t, book), 1) } else { Answer::new(format!("Not here: {lost}"), -1) }
        }
    };
    let mut rows = std::mem::take(&mut answer.rows);
    rows.push(row("MP", "", vec![figure(have, have - mp)]));
    answer.rows(rows, NOW)
}

/// The steps of the Equip page: which slot to put something on, what, and which slot to clear.
const PUT_ON_SLOT: i32 = 2;
const PUT_ON: i32 = 3;
const REMOVE_SLOT: i32 = 5;

fn equip(ram: &[u8], t: &Tables) -> Option<Offer> {
    let slot = Some(ram.u16(EQUIP_SLOT) as usize).filter(|&slot| slot <= ARMOUR)?;
    let old = t.worn(ram, slot);
    let is_cursed = old.as_ref().is_some_and(|old| old.cursed);
    let old_name = old.as_ref().map_or("", |old| &old.name);
    let stays = || Answer::new(format!("The {old_name} you wear is cursed and stays on"), -1).note("A church lifts the curse");
    match ram.u16(EQUIP_STEP) {
        PUT_ON => {
            let (line, count) = (ram.u16(EQUIP_LINE), ram.u16(EQUIP_COUNT).min(FULL as i32));
            let p = t.piece(ram.u16(EQUIP_LIST + line * 2)).filter(|_| line < count)?;
            let is_worn = old.as_ref().is_some_and(|old| old.id == p.id);
            let answer = match () {
                _ if is_worn => Answer::new("You wear it now", 0).notes(traits(&p)),
                _ if is_cursed => stays(),
                _ => with_curse(change(ram, t, slot, Some(&p)).notes(traits(&p)), &p),
            };
            Some(answer.offer(Kind::Equip, &p.name, SLOTS[slot]).at(ListPlace::bag(line as usize, count as usize)))
        }
        REMOVE_SLOT => {
            let title = if old.is_some() { format!("Take off {old_name}") } else { SLOTS[slot].into() };
            let answer = match () {
                _ if old.is_none() => Answer::new("Nothing worn here", 0),
                _ if is_cursed => stays(),
                _ => change(ram, t, slot, None),
            };
            Some(answer.offer(Kind::Equip, &title, SLOTS[slot]))
        }
        PUT_ON_SLOT => {
            let mine: Vec<Piece> = bag(ram, KIT).into_iter().filter_map(|word| t.piece(word)).collect();
            let mut here = mine.iter().filter(|p| p.slot == slot).peekable();
            let any = here.peek().is_some();
            let any_cursed = here.any(|p| p.cursed);
            let top = best(ram, t, &mine).into_iter().find(|p| p.slot == slot);
            let answer = match top {
                _ if is_cursed => stays(),
                Some(top) => change(ram, t, slot, Some(&top)).note(format!("{} is the best in your bag", top.name)),
                None if old.is_some() && any_cursed => Answer::new("You wear the best without a curse", 0),
                None if old.is_some() => Answer::new("You wear the best you have", 0),
                None if any_cursed => Answer::new("Only a cursed one in your bag", 0),
                None if any => Answer::new("Nothing in your bag is better than none", 0),
                None => Answer::new("You have none", 0),
            };
            let sub = if old.is_some() { format!("Now {old_name}") } else { "None worn".into() };
            Some(answer.offer(Kind::Equip, SLOTS[slot], sub))
        }
        _ => None,
    }
}

/// What stands in an open chest, or lies on the ground, before it is taken.
fn chest(ram: &[u8], rom: &[u8], t: &Tables) -> Option<Offer> {
    let is_open = [FIRST_PERSON, CHEST, OPENED, INSIDE].iter().all(|&at| ram.u8(at) != 0);
    let lid_moves = ram.u16(MENU) == CHOSEN && ram.u16(CHOICE) == OPEN && ram.u16(OPEN_STEP) == 5;
    let kind = ram.u16(REWARD_KIND) as usize;
    (is_open && !lid_moves && kind <= BOOK).then(|| found(ram, rom, t, kind, ram.u16(REWARD)))
}

/// None when the game asks nothing of this kind.
pub fn asked(ram: &[u8], rom: &[u8], t: &Tables) -> Option<Offer> {
    if !is_playing(ram) {
        return None;
    }
    let choice = match ram.u16(CHOICE) {
        _ if ram.u16(MENU) != CHOSEN => None,
        TALK => talk(ram, rom, t),
        ITEM => items(ram, rom, t),
        MAGIC => magic(ram, rom, t),
        EQUIP => equip(ram, t),
        _ => None,
    };
    choice.or_else(|| chest(ram, rom, t))
}
