// SPDX-License-Identifier: GPL-3.0-only
//! What the choice on the console's screen changes: a piece in a shop, on the equip page or in a chest just opened, or a move
//! of the cross that deals out techniques.
//!
//! A shop gives back half the price ($B0F8) and a member carries 15 things ($AB58). The cross ($C726) moves one from a pair of
//! techniques to the other pair.

use super::cart::*;
use super::gear::*;
use super::techniques::{strength_at, work, GROUPS, STRENGTHS};
use crate::ram::*;
use mdpages::beside::{Helper, Note, Rect};
use mdpages::say;
use mdpages::ui::thousands;
use shared::comparetable::{CompareCell, CompareRow, CompareTable};
use shared::Bytes;

#[derive(Clone, Debug, PartialEq)]
pub struct Compare {
    /// "buy", "sell", "equip", "found", "use", "technique", "level" or "idle".
    pub kind: &'static str,
    pub table: CompareTable,
    /// Who gains or loses what, in a few words.
    brief: Vec<(String, Vec<Note>)>,
    /// The line under the cursor and the windows, while a list is open.
    list: Option<(Rect, &'static [Rect])>,
}

/// The windows of a counter: the portrait, the purse, the stock, the talk, and the choice to buy or sell.
const COUNTER: &[Rect] =
    &[Rect::new(16, 24, 72, 72), Rect::new(160, 8, 128, 32), Rect::new(152, 48, 144, 96), Rect::new(32, 160, 208, 48), Rect::new(248, 160, 48, 48)];
const EQUIP_WINDOWS: &[Rect] = &[Rect::new(32, 8, 256, 200)];

impl Compare {
    pub fn helper(&self) -> Option<Helper> {
        let (row, clear) = self.list.filter(|_| !self.brief.is_empty())?;
        Some(Helper { row, clear: clear.to_vec(), lines: self.brief.clone() })
    }
}

impl say::Say for Compare {
    fn say(&self, at: &str, out: &mut String) {
        let mut fields = self.table.fields();
        fields.push(("kind".into(), &self.kind));
        say::named(fields, at, out);
    }
}

/// The step of the field menu, its row, the member, the thing, and the second page of the list; the equip page's figures to
/// come: two words and a byte.
const STEP: i32 = 0xd282;
const ROW: i32 = 0xd28d;
const MEMBER: i32 = 0xd29a;
const ITEM: i32 = 0xd29c;
const PAGE: i32 = 0xd2a8;
const TO_COME: i32 = 0xd2e8;
/// The shop: its kind, how much it has and what. The text on the screen.
const SHOP: i32 = 0xd02a;
const STOCK_COUNT: i32 = 0xd066;
const STOCK: i32 = 0xd068;
const TEXT: i32 = 0xd064;
/// The object of the cross.
const CROSS: i32 = 0xc980;

/// The scenes of the field menu, of the three counters and of the technique shop.
const MENUS: core::ops::RangeInclusive<i32> = 0x202..=0x20e;
const SHOPS: [(i32, &str); 3] = [(0x222, "Supplies"), (0x224, "Weapons"), (0x226, "Armour")];
const TECHNIQUE_SHOP: i32 = 0x22c;
/// The field menu's equip page, a step at `WINDOW`.
const EQUIP_PAGE: i32 = 0x10;
/// Steps of the shops' routine ($A570): the cursor in the stock, and who will carry it.
const BUYING: i32 = 0x3c;
const WHO_CARRIES: i32 = 0x5c;

/// A scene of the console's menus and counters.
pub fn is_menu(scene: i32) -> bool {
    (*MENUS.start()..=0x232).contains(&scene)
}

/// A counter with windows of its own look.
pub fn at_counter(ram: &[u8]) -> bool {
    matches!(ram.u16(SCENE), 0x222 | 0x224 | 0x226 | TECHNIQUE_SHOP)
}

fn on_equip_page(ram: &[u8]) -> bool {
    let scene = ram.u16(SCENE);
    MENUS.contains(&scene) && scene & 1 == 0 && ram.u16(WINDOW) == EQUIP_PAGE
}

/// The member under the hand of the equip page while its figures run, for `gear::members`.
pub fn counting(ram: &[u8]) -> Option<(i32, i32)> {
    (on_equip_page(ram) && ram.u16(STEP) == 0x18).then(|| (ram.u8(MEMBER), TO_COME))
}

/// A table with its head, to be filled.
struct Base {
    kind: &'static str,
    title: String,
    sub: String,
    price: String,
    purse: String,
    short: bool,
}

impl Base {
    fn new(kind: &'static str, title: String, sub: String) -> Base {
        Base { kind, title, sub, price: String::new(), purse: String::new(), short: false }
    }

    /// One figure to a line, with `heads` over now and after.
    fn table(self, heads: [&str; 2], rows: Vec<CompareRow>, verdict: impl Into<String>, tone: i32, notes: Vec<String>) -> Compare {
        let heads = if rows.is_empty() { Vec::new() } else { heads.map(String::from).into() };
        self.full("one", heads, rows, verdict.into(), tone, notes)
    }

    fn full(self, layout: &'static str, heads: Vec<String>, rows: Vec<CompareRow>, verdict: String, tone: i32, notes: Vec<String>) -> Compare {
        let Base { kind, title, sub, price, purse, short } = self;
        Compare { kind, table: CompareTable { title, sub, price, purse, short, layout, heads, rows, verdict, tone, notes }, brief: Vec::new(), list: None }
    }
}

fn sells(p: &Piece) -> bool {
    p.price > 0 && p.price < 0xffff
}

fn kind_of(p: &Piece) -> &'static str {
    match p.place {
        Some(HEAD) => "Head",
        Some(RIGHT) if p.reach != 0 => "Weapon, one hand",
        Some(RIGHT) => "Shield, one hand",
        Some(BOTH) => "Weapon, both hands",
        Some(BODY) => "Body",
        Some(FEET) => "Feet",
        Some(BUCKLE) => "Buckle",
        _ => "Item",
    }
}

fn names(off: &[Piece]) -> String {
    off.iter().map(|p| p.name.as_str()).collect::<Vec<_>>().join(" + ")
}

/// The table for a piece: one member's figures in full, or a line for each who can wear it. `only`: just this one is asked.
fn piece_table(mut base: Base, piece: &Piece, members: &[Member], only: Option<&Member>, hand: Option<i32>) -> Compare {
    let asked: Vec<&Member> = only.map_or(members.iter().collect(), |m| vec![m]);
    let (can, cannot): (Vec<Change>, Vec<Change>) = asked.iter().map(|m| Change::wearing(m, piece, hand)).partition(|c| c.can);
    let cannot: Vec<String> = cannot.into_iter().map(|c| c.member).collect();
    let mut notes: Vec<String> = Vec::new();
    if can.is_empty() {
        let verdict = only.map_or("Nobody here can wear it".into(), |m| format!("{} cannot wear it", m.name));
        if base.kind == "found" && sells(piece) {
            notes.push(format!("A shop gives {} for it.", thousands(piece.price >> 1)));
        }
        return base.table(["", ""], Vec::new(), verdict, -1, notes);
    }
    let shot = piece.shot.then(|| "The enemy's defence does not soften its shots.".to_string());
    let not_for = (!cannot.is_empty()).then(|| format!("Not for {}.", list(&cannot)));
    if let [c] = &can[..] {
        let (words, tone) = c.verdict();
        notes.extend(Some(c.sums()).filter(|s| !s.is_empty()));
        if !c.off.is_empty() && !c.same {
            let back: i32 = c.off.iter().filter(|p| sells(p)).map(|p| p.price >> 1).sum();
            let (come, them) = if c.off.len() > 1 { ("come", "them") } else { ("comes", "it") };
            let gives = if back != 0 { format!("; a shop gives {} for {them}", thousands(back)) } else { String::new() };
            notes.push(format!("{} {come} off{gives}.", names(&c.off)));
        }
        notes.extend(shot.filter(|_| !words.contains("shots")));
        notes.extend(piece.cast.clone());
        notes.extend(not_for);
        if members.len() > 1 && base.kind != "equip" {
            base.sub += &format!(", for {}", c.member);
        }
        let now = match &names(&c.off)[..] {
            "" if piece.place == Some(RIGHT) => "Now: a free hand".into(),
            "" => "Now: nothing".into(),
            names => format!("Now: {names}"),
        };
        let table = base.table([&now, &format!("New: {}", piece.name)], c.rows(), words, tone, notes);
        return Compare { brief: vec![c.brief()], ..table };
    }
    let mut shown: Vec<usize> = (0..3).filter(|&i| can.iter().any(|c| c.after.all()[i] != c.before.all()[i])).collect();
    if shown.is_empty() {
        shown.push(0);
    }
    let gain = |c: &Change| c.after.damage + c.after.defence - c.before.damage - c.before.defence;
    let best = can.iter().skip(1).fold(&can[0], |best, c| if gain(c) > gain(best) { c } else { best });
    let better = gain(best) > 0;
    if better && !best.sums().is_empty() {
        let sums = best.sums();
        notes.push(format!("For {}: {}", best.member, sums.strip_prefix("A ").map_or(sums.clone(), |rest| format!("a {rest}"))));
    }
    notes.extend(shot);
    notes.extend(piece.cast.clone());
    notes.extend(not_for);
    let verdict = if better {
        let words = best.verdict().0;
        let mut letters = words.chars();
        let small: String = letters.next().map(|first| first.to_lowercase().chain(letters).collect()).unwrap_or_default();
        format!("Best for {}: {}", best.member, small.replacen(&format!(" {} ", best.member), " ", 1))
    } else {
        "No gain for anyone".into()
    };
    let cells = |c: &Change| shown.iter().map(|&i| cell(c.before.all()[i], c.after.all()[i])).collect();
    let rows = can.iter().map(|c| row(&c.member, cells(c))).collect();
    let heads = shown.iter().map(|&i| FIGURES[i].to_string()).collect();
    Compare { brief: can.iter().map(Change::brief).collect(), ..base.full("many", heads, rows, verdict, i32::from(better), notes) }
}

/// What a thing does when used, by the technique routine it calls ($10CE2) at its own strength.
fn use_table(base: Base, ram: &[u8], piece: &Piece, members: &[Member]) -> Compare {
    let casts = if piece.strength != 0 { piece.casts } else { 0 };
    let words = match casts {
        0x08 | 0x0a => {
            let everyone = casts == 0x0a;
            let heal = if everyone { 2 } else { 5 } * piece.strength;
            // The healing routines pass over the fallen and the poisoned ($10EFC, $10EBA).
            let barred = |m: &Member| ram.u8(m.at + STATE) & (DOWN | POISONED) != 0;
            let after = |m: &Member, hp: i32| if barred(m) { hp } else { (hp + heal).min(ram.u16(m.at + HP_MOST)) };
            let line = |m: &Member| {
                let hp = ram.u16(m.at + HP);
                row(&m.name, vec![cell(hp, after(m, hp))])
            };
            let whom = if everyone { "each member" } else { "one member" };
            let notes = members.iter().any(barred).then(|| "It does nothing for the fallen or the poisoned.".to_string());
            let rows = members.iter().map(line).collect();
            return base.table(["HP now", "HP after"], rows, format!("Heals {whom} by up to {heal} HP"), 0, notes.into_iter().collect());
        }
        0x0c => "Brings a fallen member back with full HP".into(),
        0x0e => "Cures one member of poison".into(),
        _ if piece.casts == 0xfc => "Takes the party out of a dungeon".into(),
        _ if sells(piece) => format!("A shop gives {} for it", thousands(piece.price >> 1)),
        _ => "Not something to wear or sell".into(),
    };
    base.table(["", ""], Vec::new(), words, 0, Vec::new())
}

/// "120 left", "30 short"
fn purse_after(money: i32, price: i32) -> String {
    format!("{} {}", thousands((money - price).abs()), if price <= money { "left" } else { "short" })
}

/// The cross works on a copy: the member's own bytes stay as they were until it is accepted.
fn technique_table(rom: &[u8], ram: &[u8], cart: &Cart, members: &[Member]) -> Compare {
    let money = ram.u32(MONEY) as i32;
    let base = |kind, title: String, sub: &str| Base {
        price: "10 meseta".into(),
        purse: purse_after(money, 10),
        short: money < 10,
        ..Base::new(kind, title, sub.into())
    };
    let from = (ram.u16(CROSS + 0x3a) - STRENGTHS) & 0xffff;
    let (member, group) = (members.get((from >> 5) as usize), (from & 0x1f) >> 3);
    let ready = ram.u8(CROSS) & 0x80 != 0 && ram.u32(CROSS + 4) == cart.cross && from & 7 == 0;
    let Some(member) = member.filter(|_| ready) else {
        let notes = vec!["The panel then shows what each move of the cross gives and takes.".into()];
        let base = base("idle", "Techniques".into(), "Strength moved between four");
        return base.table(["", ""], Vec::new(), "Pick a member and a group", 0, notes);
    };
    let (mut up, mut down, mut rows) = (Vec::new(), Vec::new(), Vec::new());
    for i in 0..4 {
        let index = group * 4 + i;
        let was = strength_at(ram, STRENGTHS + from + i * 2);
        let now = strength_at(ram, CROSS + 0x30 + i * 2);
        let name = cart.technique(rom, index);
        if now != was {
            if now > was { &mut up } else { &mut down }.push(name.clone());
        }
        let (a, b) = (work(index, was), work(index, now));
        let cells = vec![CompareCell { now: a.does, after: b.does, dir: (b.size - a.size).signum(), plain: None }];
        rows.push(CompareRow { what: Some(a.what.into()), ..row(&name, cells) });
    }
    let mut notes = vec!["The TP cost stays the same. Going back leaves all as it was, for nothing.".to_string()];
    if group == 1 {
        notes.push("HP healed is the most it can give.".into());
    }
    // After Hugues Johnson's guide to the game.
    let proof: Vec<String> = [&[][..], &[], &[9, 10, 11], &[13]][group as usize].iter().map(|&i| cart.technique(rom, i)).collect();
    if !proof.is_empty() {
        notes.push(format!("{} {} not work on bosses.", list(&proof), if proof.len() > 1 { "do" } else { "does" }));
    }
    let verdict = if up.is_empty() { "Each press makes two stronger, two weaker".into() } else { format!("{} up, {} down", list(&up), list(&down)) };
    let title = format!("{}: {}", member.name, GROUPS[group as usize]);
    base("technique", title, "Technique distribution").table(["Now", "After"], rows, verdict, 0, notes)
}

/// Everyone's figures as they stand, while nothing is chosen.
fn idle(title: &str, verdict: &str, members: &[Member], purse: String, on: Option<i32>) -> Compare {
    let line = |m: &Member| {
        let cells = [m.damage, m.defence, m.speed].map(|n| CompareCell { after: thousands(n), ..CompareCell::default() });
        CompareRow { on: (on == Some(m.index)).then_some(true), ..row(&m.name, cells.into()) }
    };
    let rows = members.iter().map(line).collect();
    let base = Base { purse, ..Base::new("idle", title.into(), "As things stand".into()) };
    base.full("many", FIGURES.map(String::from).into(), rows, verdict.into(), 0, Vec::new())
}

fn equip_table(rom: &[u8], ram: &[u8], cart: &Cart, members: &[Member]) -> Option<Compare> {
    let m = members.get(ram.u8(MEMBER) as usize)?;
    let step = ram.u16(STEP);
    let hand = step == 0x28;
    let row = if hand { ram.u8(ITEM) } else { ram.u8(ROW) };
    let index = (row + (ram.u16(PAGE) >> 1) * 5) as usize;
    let chosen = m.bag.get(index).filter(|_| matches!(step, 0x0c | 0x14 | 0x18 | 0x28) && row <= 4);
    let Some(&word) = chosen else {
        let words = if members.len() > 1 { "Pick a member, then a piece" } else { "Pick a piece to see what it changes" };
        return Some(idle("Equip", words, members, String::new(), Some(m.index)));
    };
    let piece = cart.piece(rom, word);
    let base = Base { price: m.name.clone(), ..Base::new("equip", piece.name.clone(), kind_of(&piece).into()) };
    let table = if !hand && word & 0x8000 != 0 {
        off_table(base, m, Some(index), Vec::new())
    } else if piece.place.is_none() {
        use_table(base, ram, &piece, members)
    } else {
        piece_table(base, &piece, members, Some(m), hand.then(|| RIGHT + (ram.u8(ROW) & 2)))
    };
    Some(Compare { list: Some((Rect::new(208, 24 + 16 * row, 80, 16), EQUIP_WINDOWS)), ..table })
}

/// A piece coming off, by choosing it again on the equip page or by selling it. `more`: lines before its own.
fn off_table(base: Base, m: &Member, index: Option<usize>, more: Vec<CompareRow>) -> Compare {
    let c = Change::new(m, |w| index.is_some() && w.index == index, None, true);
    let worn = !c.off.is_empty();
    let mut rows = more;
    if worn {
        rows.extend(c.rows().into_iter().filter(|r| r.label != "Hits"));
    }
    let after = if base.kind == "sell" { "If sold" } else { "Taken off" };
    let (words, tone) = if worn { c.verdict() } else { (format!("{} is not wearing it", m.name), 0) };
    let heads = ["Now", after].map(String::from).into();
    let notes = Some(c.sums()).filter(|s| !s.is_empty()).into_iter().collect();
    let brief = if worn { vec![c.brief()] } else { Vec::new() };
    Compare { brief, ..base.full("one", heads, rows, words, tone, notes) }
}

fn shop_table(rom: &[u8], ram: &[u8], cart: &Cart, members: &[Member]) -> Option<Compare> {
    let &(_, title) = SHOPS.get(ram.u8(SHOP) as usize).filter(|(scene, _)| *scene == ram.u16(SCENE))?;
    let (step, row) = (ram.u16(WINDOW), ram.u8(ROW));
    let money = ram.u32(MONEY) as i32;
    // The three pages of what the party sells, with the rows before each; then the piece chosen.
    let selling = match step {
        0xfc => Some(row).filter(|r| *r <= 4),
        0x214 => Some(row + 5).filter(|_| row <= 4),
        0x224 => Some(row + 10).filter(|_| row <= 4),
        0x100..=0x128 => Some(ram.u16(ITEM)),
        _ => None,
    };
    let seller = members.get(ram.u8(MEMBER) as usize);
    if let Some((m, index, &word)) = seller.zip(selling).and_then(|(m, index)| Some((m, index as usize, m.bag.get(index as usize)?))) {
        let piece = cart.piece(rom, word);
        let base = Base::new("sell", piece.name.clone(), format!("{}, {}'s", kind_of(&piece), m.name));
        if !sells(&piece) {
            return Some(base.table(["", ""], Vec::new(), "The shop will not take it", -1, Vec::new()));
        }
        let back = piece.price >> 1;
        let base = Base { price: format!("+{}", thousands(back)), purse: "Half its price".into(), ..base };
        return Some(off_table(base, m, Some(index), vec![super::gear::row("Meseta", vec![cell(money, money + back)])]));
    }
    let word = match step {
        BUYING if row < ram.u16(STOCK_COUNT) && row < 5 => Some(ram.u16(STOCK + row * 2)),
        // A piece chosen, too dear, a bag full, one who cannot use it.
        0x3d..=0x68 | 0x190..=0x1a0 | 0x1b0..=0x1c0 | 0x1d0..=0x1f8 => Some(ram.u16(ITEM)),
        _ => None,
    };
    // The word is a record's own place: anything else is not a choice.
    let Some(word) = word.filter(|w| w & 0xf00f == 0 && *w <= 0xac0) else {
        return Some(idle(title, "Pick a piece to see what it changes", members, format!("{} held", thousands(money)), None));
    };
    let piece = cart.piece(rom, word);
    let carried = members.iter().flat_map(|m| &m.bag).filter(|w| *w & 0xff0 == piece.id).count();
    let has = if carried > 0 { format!(", you have {carried}") } else { String::new() };
    let base = Base {
        price: format!("{} meseta", thousands(piece.price)),
        purse: purse_after(money, piece.price),
        short: piece.price > money,
        ..Base::new(if piece.place.is_some() { "buy" } else { "use" }, piece.name.clone(), format!("{}{has}", kind_of(&piece)))
    };
    // Once the shop asks who will carry it, the member under the cursor alone.
    let who = if step == WHO_CARRIES { members.get(row as usize) } else { None };
    let table = if piece.place.is_some() { piece_table(base, &piece, members, who, None) } else { use_table(base, ram, &piece, members) };
    let table = Compare { list: (step == BUYING).then(|| (Rect::new(160, 64 + 16 * row, 128, 8), COUNTER)), ..table };
    Some(with_bags(table, ram, &who.map_or(members.iter().collect::<Vec<_>>(), |m| vec![m])))
}

/// What a full bag does to an offer: with room in none of these bags the shop refuses, which goes before all else.
fn with_bags(mut view: Compare, ram: &[u8], carriers: &[&Member]) -> Compare {
    let laden = carriers.iter().filter(|m| bag_is_full(ram, m.index)).map(|m| m.name.as_str());
    let full: Vec<String> = laden.clone().map(|name| format!("{name}'s")).collect();
    if full.is_empty() {
        return view;
    }
    let all = full.len() == carriers.len();
    let whose = if all && full.len() > 1 { "Every".into() } else { list(&full) };
    let words = format!("{whose} bag is full: 15 things");
    if all {
        view.brief = laden.map(|name| (name.into(), vec![Note { text: "bag full".into(), dir: -1, arrow: true }])).collect();
    }
    let t = &mut view.table;
    if !all {
        t.notes.insert(0, format!("{words}."));
        return view;
    }
    if !t.short {
        t.purse = "Bag full".into();
    }
    t.notes.insert(0, format!("{}.", t.verdict));
    (t.short, t.verdict, t.tone) = (true, words, -1);
    view
}

/// While the message of a chest just opened is up: what was in it.
fn found_table(rom: &[u8], ram: &[u8], cart: &Cart, members: &[Member]) -> Option<Compare> {
    if ram.u16(TEXT) != cart.chest_text || no_window(ram) {
        return None;
    }
    let who = (ram.address(cart.who) & 0xffff) - LEADER - NAME;
    let m = members.iter().find(|m| m.index * RECORD_BYTES == who)?;
    let piece = cart.piece(rom, *m.bag.last()?);
    if ram.address(cart.what) != cart.name_of(rom, piece.id) {
        return None;
    }
    let base = Base::new("found", piece.name.clone(), format!("Found, in {}'s bag", m.name));
    Some(if piece.place.is_some() { piece_table(base, &piece, members, None, None) } else { use_table(base, ram, &piece, members) })
}

/// The choice on the console's screen, if there is one.
pub fn compare(rom: &[u8], ram: &[u8], cart: &Cart) -> Option<Compare> {
    if no_window(ram) || in_battle(ram) {
        return None;
    }
    let members = members(rom, ram, cart, counting(ram));
    if members.is_empty() {
        None
    } else if on_equip_page(ram) {
        equip_table(rom, ram, cart, &members)
    } else if ram.u16(SCENE) == TECHNIQUE_SHOP && ram.u8(SHOP) == 5 {
        Some(technique_table(rom, ram, cart, &members))
    } else {
        shop_table(rom, ram, cart, &members).or_else(|| found_table(rom, ram, cart, &members))
    }
}

/// A level gained: a table of its own kind, for `level`.
pub fn level_table(title: String, sub: String, heads: Vec<String>, rows: Vec<CompareRow>, verdict: String, notes: Vec<String>) -> Compare {
    let layout = if heads[0] == "Before" { "one" } else { "many" };
    Base::new("level", title, sub).full(layout, heads, rows, verdict, 1, notes)
}
