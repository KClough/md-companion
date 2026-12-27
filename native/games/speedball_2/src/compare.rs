// SPDX-License-Identifier: GPL-3.0-only
//! The two choices that cost money, before and after: ten points of training in the gym, for a man, a line of three or
//! all twelve; and a man on the market beside the one he would replace.

use crate::facts::*;
use crate::rules::*;
use shared::comparetable::{CompareCell, CompareRow, CompareTable};
use shared::Bytes;

#[derive(Clone)]
pub struct Compare {
    /// "gym" or "market".
    pub kind: &'static str,
    pub table: CompareTable,
}

impl say::Say for Compare {
    fn say(&self, at: &str, out: &mut String) {
        let t = &self.table;
        let fields: Vec<(String, &dyn say::Say)> = vec![
            ("kind".into(), &self.kind),
            ("title".into(), &t.title),
            ("sub".into(), &t.sub),
            ("price".into(), &t.price),
            ("purse".into(), &t.purse),
            ("short".into(), &t.short),
            ("layout".into(), &t.layout),
            ("heads".into(), &t.heads),
            ("rows".into(), &t.rows),
            ("verdict".into(), &t.verdict),
            ("tone".into(), &t.tone),
            ("notes".into(), &t.notes),
        ];
        say::named(fields, at, out);
    }
}

pub fn credits(n: i32) -> String {
    let digits = n.unsigned_abs().to_string();
    let mut out = String::from(if n < 0 { "-" } else { "" });
    for (i, digit) in digits.chars().enumerate() {
        if i > 0 && (digits.len() - i) % 3 == 0 {
            out.push(',');
        }
        out.push(digit);
    }
    out
}

fn cell(now: String, after: String, dir: i32) -> CompareCell {
    CompareCell { now, after, dir, plain: None }
}
fn row(label: &str, cells: Vec<CompareCell>) -> CompareRow {
    CompareRow { label: label.into(), what: None, cells, on: None }
}
fn figure(label: &str, now: i32, after: i32) -> CompareRow {
    row(label, vec![cell(now.to_string(), after.to_string(), (after - now).signum())])
}

/// The figures a club's nine on the pitch have between them, for the sums against them.
pub fn foe_figures(groups: &[Vec<i32>]) -> Vec<i32> {
    (0..8).map(|i| mean(groups.iter().take(3).map(|g| g[i]))).collect()
}
/// The same for the player's own nine.
pub fn squad_figures(squad: &[Man]) -> Vec<i32> {
    (0..8).map(|i| mean(squad.iter().take(9).map(|m| m.figures[i]))).collect()
}

/// The routine behind the gym's ALL button: ten points of all eight figures.
const ALL_ROUTINE: i32 = 0x62fe;

pub fn gym_compare(ram: &[u8], rom: &[u8]) -> Option<Compare> {
    let table = ram.address(GYM_SQUAD);
    if table != SQUAD_ROM && table != RIVAL_SQUAD_ROM {
        return None;
    }
    let squad = read_squad(ram, rom, table)?;
    let price = prices(rom);
    let button = ram.address(KEY);
    let all = button > 0 && (button as usize) < rom.len() - 12 && rom.address(button + 8) == ALL_ROUTINE;
    let chosen = (0..8).find(|&i| rom.u32(BUTTONS_ROM + i * 4) == ram.u32(BUTTON)).map(|i| i as usize);
    if !all && chosen.is_none() {
        return None;
    }
    let chosen = chosen.unwrap_or(0);
    let kind = ram.u16(WHO_KIND);
    let who = ram.u16(WHO) as usize;
    if kind > 2 || (kind == 0 && who > 11) || (kind == 1 && who > 3) {
        return None;
    }
    let men: Vec<usize> = match kind {
        0 => vec![who],
        1 => (who * 3..who * 3 + 3).collect(),
        _ => (0..squad.len()).collect(),
    };
    let figures: Vec<usize> = if all { (0..8).collect() } else { vec![chosen] };
    let purse = read_money(ram).bank;
    let mut limit = gym_limit(&squad, ram);
    // The game trains the men one by one and works the limit out again for each. It asks for the money of all of
    // them first, and takes it only for those who gain.
    let mut after = squad.clone();
    let (mut cost, mut short, mut held, mut bought) = (0, false, 0, 0);
    for &f in &figures {
        if price[f] * men.len() as i32 > purse - cost {
            short = true;
            break;
        }
        bought += 1;
        for &i in &men {
            limit = gym_limit(&after, ram);
            if after[i].figures[f] < limit_of(&squad[i], f, limit) {
                after[i].figures[f] += STEP;
                cost += price[f];
            } else {
                held += 1;
            }
        }
    }
    let value = |list: &[Man], f: usize| mean(men.iter().map(|&i| list[i].figures[f]));
    let asked = figures.iter().map(|&f| price[f]).sum::<i32>() * men.len() as i32;
    let mut rows = Vec::new();
    if all {
        rows.extend(figures.iter().map(|&f| figure(FIGURES[f], value(&squad, f), value(&after, f))));
    } else if kind == 2 {
        for (g, name) in GROUPS.iter().enumerate() {
            let line = |list: &[Man]| mean(list.iter().skip(g * 3).take(3).map(|m| m.figures[chosen]));
            rows.push(figure(name, line(&squad), line(&after)));
        }
    } else {
        for &i in &men {
            let label = if kind != 0 { squad[i].name.as_str() } else { FIGURES[chosen] };
            rows.push(figure(label, squad[i].figures[chosen], after[i].figures[chosen]));
        }
    }
    let rival = read_rival(ram);
    if let (false, Some(rival)) = (all, &rival) {
        let foe = foe_figures(&rival.groups);
        let keeper = kind == 0 && who == 0;
        let before = effects(chosen, value(&squad, chosen), &foe, keeper);
        for (b, a) in before.into_iter().zip(effects(chosen, value(&after, chosen), &foe, keeper)) {
            let way = if a.size > b.size { 1 } else if a.size < b.size { -1 } else { 0 };
            rows.push(row(b.label, vec![cell(b.value, a.value, way * b.better)]));
        }
    }
    let name = match kind {
        0 => squad[who].name.clone(),
        1 => GROUPS[who].into(),
        _ => "Team".into(),
    };
    let one = men.len() == 1 && !all;
    let full = held == men.len() * figures.len();
    let top = if one { limit_of(&squad[men[0]], chosen, limit) } else { limit };
    let weakest = format!("The limit is {limit} now: 30 over your weakest line.");
    let star = "A man from the market trains only back to the figures he came with.";
    let verdict = if short && bought != 0 {
        format!("Money for the first {bought} of 8 only.")
    } else if short {
        format!("Not enough money: {} short.", credits(price[figures[0]] * men.len() as i32 - purse))
    } else if full {
        let why = if one { format!("he is at his limit, {top}") } else { "all at their limit".into() };
        format!("No more to gain here: {why}.")
    } else {
        let rest = if all {
            "Every figure up ten.".into()
        } else if held != 0 {
            format!("{} of {} gain; the rest are at their limit.", men.len() - held, men.len())
        } else {
            format!("Limit {top}.")
        };
        format!("{} left. {rest}", credits(purse - cost))
    };
    let mut notes = Vec::new();
    if !all {
        let against = match &rival {
            Some(rival) if [ATT, DEF, POW, STA].contains(&chosen) => format!(" Here against {}.", rival.name),
            _ => String::new(),
        };
        notes.push(format!("{}{against}", MEANINGS[chosen]));
    }
    notes.push(if men.len() == 1 && squad[men[0]].own.is_some() { star.into() } else { weakest });
    let table = CompareTable {
        title: if all { format!("{name}: all eight") } else { format!("{name}: {}", FIGURES[chosen]) },
        sub: if kind == 0 { PLACES[who].into() } else { format!("{} men", men.len()) },
        price: format!("Costs {}", credits(if bought != 0 { cost } else { asked })),
        purse: format!("Bank {}", credits(purse)),
        short,
        layout: "one",
        heads: if rows.is_empty() { Vec::new() } else { vec!["Now".into(), "After".into()] },
        rows,
        verdict,
        tone: if short || full { -1 } else { 1 },
        notes,
    };
    Some(Compare { kind: "gym", table })
}

pub fn market_compare(ram: &[u8], rom: &[u8]) -> Option<Compare> {
    let squad = read_squad(ram, rom, SQUAD_ROM)?;
    let market = read_market(ram, rom);
    let star = market.get(ram.u16(WHO) as usize).filter(|s| s.here)?;
    let slot = (ram.u16(ROW) * 3 + ram.u16(COLUMN)) as usize;
    let mine = squad.get(slot)?;
    let price = prices(rom);
    let cost = worth(&star.man, &price, ram) - worth(mine, &price, ram);
    let purse = read_money(ram).bank;
    let group = slot / 3;
    let fits = group == 3 || group as i32 == star.group;
    let short = cost > purse;
    let better = star.man.figures.iter().zip(&mine.figures).filter(|(a, b)| a > b).count();
    let line = GROUPS[(star.group as usize).min(3)];
    let verdict = if !fits {
        format!("He cannot stand there: {} or the bench only.", line.to_lowercase())
    } else if short {
        format!("Not enough money: {} short.", credits(cost - purse))
    } else {
        format!("{better} of 8 figures better. {} left.", credits(purse - cost))
    };
    let table = CompareTable {
        title: format!("{} for {}", star.man.name, mine.name),
        sub: format!("{line}. Place: {}", PLACES[slot]),
        price: if cost < 0 { format!("You get {}", credits(-cost)) } else { format!("Costs {}", credits(cost)) },
        purse: format!("Bank {}", credits(purse)),
        short,
        layout: "one",
        heads: vec![mine.name.clone(), star.man.name.clone()],
        rows: (0..8).map(|i| figure(FIGURES[i], mine.figures[i], star.man.figures[i])).collect(),
        verdict,
        tone: if !fits || short { -1 } else { 1 },
        notes: vec![
            format!("{} leaves for good. His worth is off the price.", mine.name),
            format!("{} never trains past these figures.", star.man.name),
        ],
    };
    Some(Compare { kind: "market", table })
}
