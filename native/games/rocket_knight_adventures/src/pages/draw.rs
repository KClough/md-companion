// SPDX-License-Identifier: GPL-3.0-only
//! Status, Moves and Difficulty, in the look of the game's own status bar: its rim, hearts and segments.

use crate::facts::{hits_left, known, Guardian, Hero, Release, CRYSTAL, HARM, READY};
use mdpages::sheet::{self, fitting, part, width, Rect, Sheet};
use mdpages::ui::{Pen, SMALL_HIGH};

const BACK: u32 = 0x0a0c26;
const PLATE: u32 = 0x1a1e4a;
const GOLD: u32 = 0xffc24a;
const TEXT: u32 = 0xffffff;
const SOFT: u32 = 0xb9d4ff;
const GOOD: u32 = 0x6df09a;
const BAD: u32 = 0xff6a5a;
const EMPTY: u32 = 0x343a70;

/// The status bar's letters, figures, hearts and rim: 64 tiles from this one on, in the first palette.
pub const BAR_TILE: usize = 0x20;
pub const BAR_TILES: usize = 64;
const RIM: [usize; 4] = [0x5c, 0x5d, 0x5e, 0x5f];
const HEARTS: [usize; 2] = [0x52, 0x53];
/// A segment of the charge: lit, half and dark.
const SEGMENTS: [usize; 3] = [0x4f, 0x50, 0x51];

/// The bar's pieces, as the game has shown them.
pub struct Bar {
    pub tiles: Vec<u8>,
    pub colours: [u32; 16],
}

/// Screen pixels a letter pixel, for about Size 4 on a handheld's second screen, less where the page is small.
fn letters(s: &Sheet, unit: f32) -> i32 {
    sheet::letters(unit).min(s.w / 300).min(s.h / 205).max(1)
}

struct Page<'s, 'p, 'b> {
    s: Sheet<'s, 'p>,
    bar: Option<&'b Bar>,
    k: i32,
    pad: i32,
    line: i32,
}

impl<'s, 'p, 'b> Page<'s, 'p, 'b> {
    fn new(pen: &'s mut Pen<'p>, unit: f32, bar: Option<&'b Bar>) -> Self {
        let s = Sheet::new(pen, BACK);
        let k = letters(&s, unit);
        Page { s, bar, k, pad: k * 3, line: SMALL_HIGH * k + k * 3 }
    }

    fn text(&mut self, words: &str, x: i32, y: i32, k: i32, rgb: u32) {
        self.s.text(words, x, y, k, rgb);
    }

    /// One line in letters up to `k`, smaller where it would not fit.
    fn say(&mut self, words: &str, x: i32, y: i32, wide: i32, k: i32, rgb: u32) {
        self.s.say(words, x, y, wide, k, rgb);
    }

    /// One of the bar's 8 x 8 pieces, by its number in the game's video memory, `k` screen pixels a dot.
    fn piece(&mut self, number: usize, x: i32, y: i32, k: i32, mirrored: bool) {
        let Some(bar) = self.bar else { return };
        for row in 0..8 {
            for col in 0..8 {
                let two = bar.tiles.get((number - BAR_TILE) * 32 + row * 4 + col / 2).copied().unwrap_or(0);
                let colour = bar.colours[usize::from(if col % 2 == 1 { two & 15 } else { two >> 4 })];
                let across = if mirrored { 7 - col } else { col } as i32;
                self.s.fill([x + across * k, y + row as i32 * k, k, k], colour);
            }
        }
    }

    /// The rim along the page's top, or a gold line until the game has shown its own. Gives its height.
    fn rim(&mut self) -> i32 {
        let k = (self.k >> 1).max(1);
        if self.bar.is_none() {
            self.s.fill([0, k * 3, self.s.w, k * 2], GOLD);
        } else {
            for (i, x) in (0..self.s.w).step_by(8 * k as usize).enumerate() {
                self.piece(RIM[i & 3], x, 0, k, false);
            }
        }
        k * 8
    }

    /// The eight hearts, as the game counts them.
    fn hearts(&mut self, health: i32, x: i32, y: i32, k: i32) {
        let halves = if health <= 0 { 0 } else { ((health - 1) >> 2) + 1 };
        for i in 0..16 {
            if self.bar.is_some() {
                self.piece(HEARTS[usize::from(i >= halves)], x + i * 8 * k, y, k, i & 1 == 1);
            } else {
                self.s.fill([x + i * 8 * k, y + k, 7 * k, 6 * k], if i < halves { BAD } else { EMPTY });
            }
        }
    }

    /// The sixteen segments of the charge.
    fn charge(&mut self, charge: i32, x: i32, y: i32, k: i32) {
        let halves = if charge >= 63 { 32 } else { charge >> 1 };
        for i in 0..16 {
            let lit = halves - i * 2;
            if self.bar.is_some() {
                self.piece(SEGMENTS[(2 - lit.clamp(0, 2)) as usize], x + i * 8 * k, y, k, false);
            } else {
                self.s.fill([x + i * 8 * k, y + k, 7 * k, 6 * k], if lit > 0 { GOLD } else { EMPTY });
            }
        }
    }
}

fn many(n: i32, one: &str) -> String {
    format!("{n} {one}{}", if n == 1 { "" } else { "s" })
}

/// Draws the status page, with the guardians in a fight; their button is spot 0.
pub fn status(pen: &mut Pen, unit: f32, bar: Option<&Bar>, hero: Option<&Hero>, guardians: &[Guardian], how: bool) {
    let mut p = Page::new(pen, unit, bar);
    let (w, high, k, pad, line) = (p.s.w, p.s.h, p.k, p.pad, p.line);
    let Some(h) = hero else {
        return p.s.centred("Start a game to see this.", [0, 0, w, high], (high - SMALL_HIGH * k) >> 1, k, TEXT);
    };
    let mut y = p.rim() + pad;
    let fight = !guardians.is_empty();
    // In a fight the bars stand beside their words, so that the guardian gets the room; else they fill the page.
    let hk = (if fight { (w as f32 * 0.54 / 128.0) as i32 } else { (w - pad * 2) / 128 }).max(1);
    let hits = hits_left(h.health, h.difficulty);
    let ready = h.charge >= READY;
    let down = match () {
        _ if h.health <= 0 => "Life lost".to_string(),
        _ if hits <= 1 => "The next hit ends it".to_string(),
        _ => format!("Down after {hits} hits"),
    };
    let beside = |p: &mut Page, y: &mut i32, words: &str, rgb: u32| {
        let x = if fight { pad * 2 + 128 * hk + pad } else { pad };
        let n = fitting(words, p.s.w - x - pad, part(k, 1.25));
        p.text(words, x, if fight { *y + ((8 * hk - SMALL_HIGH * n) >> 1) } else { *y + 8 * hk + k }, n, rgb);
        *y += 8 * hk + pad + if fight { 0 } else { SMALL_HIGH * n + k };
    };
    p.hearts(h.health, pad, y, hk);
    beside(&mut p, &mut y, &down, if hits <= 1 { BAD } else { TEXT });
    p.charge(h.charge, pad, y, hk);
    beside(&mut p, &mut y, if ready { "Rocket ready" } else { "Rocket" }, if ready { GOOD } else { TEXT });
    if !fight {
        y += pad;
    }
    // Four figures side by side, each under its name.
    let figures = [
        ("Spare lives", h.lives.to_string(), 0.24),
        ("Continues", h.credits.to_string(), 0.23),
        ("Score", h.score.to_string(), 0.24),
        ("Next life at", h.next_life.to_string(), 0.29),
    ];
    let large = if fight { k * 2 } else { k * 3 };
    let mut x = pad;
    let tall = line + SMALL_HIGH * large + pad * 2;
    for (name, n, share) in figures {
        let cell = ((w - pad) as f32 * share) as i32;
        p.s.fill([x, y, cell - pad, tall], PLATE);
        let plate = [x, y, cell - pad, tall];
        p.s.centred(name, plate, y + pad, fitting(name, cell - pad * 2, k), SOFT);
        let nk = fitting(&n, cell - pad * 3, large);
        p.s.centred(&n, plate, y + pad + line + ((SMALL_HIGH * (large - nk)) >> 1), nk, TEXT);
        x += cell;
    }
    y += tall + pad;
    let need = h.next_life.saturating_sub(h.score).div_ceil(CRYSTAL) as i32;
    let words = format!("{} of {CRYSTAL} points would bring the next life", many(need, "crystal"));
    p.say(&words, pad, y, w - pad * 2, k, TEXT);
    y += line + pad;
    let rest = [0, y, w, high - y];
    if fight {
        return fighting(&mut p, guardians, how, rest);
    }
    if rest[3] < line * 2 {
        return;
    }
    p.s.fill([pad, y, w - pad * 2, rest[3] - pad], PLATE);
    let calm = sheet::lines("A guardian's strength shows here, and how many blows it still needs.", k, w - pad * 6);
    let top = y + ((rest[3] - pad - line * calm.len() as i32) >> 1);
    for (i, words) in (0..).zip(&calm) {
        p.s.centred(words, rest, top + i * line, k, SOFT);
    }
}

/// A real guardian; the rest are enemies that stand a few blows.
pub fn great(g: &Guardian) -> bool {
    known(g.kind).is_some() || g.full >= 64
}

fn name_of(g: &Guardian) -> &'static str {
    known(g.kind).map_or(if great(g) { "Guardian" } else { "Strong enemy" }, |(name, _)| name)
}

fn fighting(p: &mut Page, all: &[Guardian], how: bool, [_, by, bw, bh]: Rect) {
    let (k, pad, line) = (p.k, p.pad, p.line);
    let answer = known(all[0].kind).map(|(_, how)| how);
    let foot = if answer.is_some() { line + pad * 2 } else { 0 };
    // The answer goes over the lower half, so that the strength stays in sight.
    let said = answer.filter(|_| how).map_or_else(Vec::new, |words| sheet::lines(words, k, bw - pad * 4));
    let below = if said.is_empty() { 0 } else { said.len() as i32 * line + pad };
    let room = bh - foot - below;
    let shown = &all[..all.len().min(if !said.is_empty() && all.len() > 1 { 1 } else { 3 })];
    let each = room / shown.len() as i32;
    for (i, g) in (0..).zip(shown) {
        let y = by + i * each;
        p.s.fill([pad, y, bw - pad * 2, each - pad], PLATE);
        let n = part(k, if shown.len() > 1 || each < line * 5 { 1.25 } else { 2.25 });
        let count = format!("{} of {}", g.left, g.full);
        let cw = width(&count, n);
        let name = name_of(g);
        let nk = fitting(name, bw - cw - pad * 6, k);
        p.text(name, pad * 2, y + pad + (((n - nk) * SMALL_HIGH) >> 1), nk, GOLD);
        p.text(&count, bw - pad * 2 - cw, y + pad, n, TEXT);
        let top = y + pad * 2 + SMALL_HIGH * n;
        let lines = match shown.len() {
            1 => 2,
            2 => 1,
            _ => 0,
        };
        let thick = (k * 32).min(each - pad * 2 - (top - y) - lines * line).max(k * 3);
        p.s.fill([pad * 2, top, bw - pad * 4, thick], EMPTY);
        p.s.fill([pad * 2, top, (bw - pad * 4) * g.left / g.full.max(1), thick], BAD);
        if lines < 1 {
            continue;
        }
        // What it still needs, in the blows a player strikes.
        let blows = |harm: i32| (g.left + harm - 1) / harm;
        let still = format!("Still {} or {}", many(blows(HARM[1]), "rocket burst"), many(blows(HARM[0]), "sword blow"));
        p.say(&still, pad * 2, top + thick + k * 3, bw - pad * 4, k, TEXT);
        if lines < 2 {
            continue;
        }
        let y = top + thick + k * 3 + line;
        p.text(if g.open { "Can be hurt now" } else { "Cannot be hurt now" }, pad * 2, y, k, if g.open { GOOD } else { SOFT });
        if g.blow != 0 {
            let last = format!("The last blow took {}", g.blow);
            p.text(&last, bw - pad * 2 - width(&last, k), y, k, TEXT);
        }
    }
    if answer.is_none() {
        return;
    }
    for (i, words) in (0..).zip(&said) {
        p.text(words, pad * 2, by + room + pad + i * line, k, TEXT);
    }
    let label = "How to beat it";
    let button = [pad, by + bh - foot, width(label, k) + pad * 4, foot - pad];
    p.s.fill(button, if how { PLATE } else { EMPTY });
    p.s.frame(button, (k >> 1).max(2), GOLD);
    p.s.centred(if how { "Hide this" } else { label }, button, button[1] + ((button[3] - SMALL_HIGH * k) >> 1), k, TEXT);
    p.s.spot(0, button);
}

/// The moves, with the buttons as the player has them.
pub fn moves(pen: &mut Pen, unit: f32, bar: Option<&Bar>, sword: &str, jump: &str) {
    let [light, heavy, spin] = HARM.map(|harm| harm.to_string());
    let list = [
        ("Sword", format!("Tap {sword}"), "A wave flies on from the blade".to_string(), light),
        ("Rocket burst", format!("Hold {sword}, hold a direction, let go"), "Once the bar is full. Eight ways".into(), heavy.clone()),
        ("Spin", format!("Hold {sword}, let go with no direction"), "Clears small enemies round you".into(), spin),
        ("Burst by stick", "Push the right stick, let it go".into(), "Charges, then flies where you pointed".into(), heavy),
        ("Charge and jump", format!("Hold X, jump with {jump}"), "X is the sword button once more".into(), String::new()),
        ("Too long", "Half a minute with a full bar".into(), "The pack blows up and stuns you".into(), String::new()),
    ];
    let mut p = Page::new(pen, unit, bar);
    let (w, high, k, pad) = (p.s.w, p.s.h, p.k, p.pad);
    let rim = p.rim();
    let head = rim + pad + SMALL_HIGH * k + pad;
    let wide = width("Harm", k) + pad * 2;
    p.text("Move and buttons", pad * 2, rim + pad, k, SOFT);
    p.text("Harm", w - wide, rim + pad, k, SOFT);
    let each = (high - head) / list.len() as i32;
    for (i, (name, press, does, harm)) in (0..).zip(&list) {
        let y = head + i * each;
        p.s.fill([pad, y, w - pad * 2, each - k * 2], PLATE);
        let inside = w - pad * 3 - wide;
        let gap = ((each - k * 2 - SMALL_HIGH * k * 2) / 3).max(k);
        p.text(name, pad * 2, y + gap, k, GOLD);
        let at = pad * 2 + width(name, k) + 6 * k;
        p.say(press, at, y + gap, if harm.is_empty() { w - pad * 3 } else { inside } - at, k, TEXT);
        p.say(does, pad * 2, y + gap * 2 + SMALL_HIGH * k, inside, k, SOFT);
        if !harm.is_empty() {
            let n = part(k, 1.75);
            let x = w - wide + ((width("Harm", k) - width(harm, n)) >> 1);
            p.text(harm, x, y + ((each - k * 2 - SMALL_HIGH * n) >> 1), n, TEXT);
        }
    }
}

/// The four steps of difficulty beside each other: what the game changes from one to the next, the same in every
/// release.
pub fn difficulty(pen: &mut Pen, unit: f32, bar: Option<&Bar>, r: &Release, now: i32) {
    let mut p = Page::new(pen, unit, bar);
    let (w, high, k, pad, line) = (p.s.w, p.s.h, p.k, p.pad, p.line);
    let top = p.rim() + pad;
    let rows: [(&str, [&str; 4]); 5] = [
        ("Lives", ["3", "2", "1", "1"]),
        ("Continues", ["5", "3", "1", "0"]),
        ("Hits on you", ["As usual", "As usual", "Half more", "One hit"]),
        ("Guardians", ["75%", "100%", "125%", "125%"]),
        ("The end", [if r.short { "Cut short" } else { "Whole" }, "Whole", "Whole", "Whole"]),
    ];
    let offer = if r.offered == 4 {
        "Its menu offers all four.".to_string()
    } else {
        format!("Its menu offers {} and {}. The other two need a code.", r.steps[0], r.steps[1])
    };
    let names = if r.name == "US" {
        "Its Easy is the European and Japanese Hard."
    } else {
        "The US release calls these Children, Easy, Normal and Hard."
    };
    let mut notes = vec![format!("This is the {} release. {offer}", r.name), names.to_string()];
    if r.short {
        notes.push(format!("{} stops before the last fight.", r.steps[0]));
    }
    let notes: Vec<String> = notes.iter().flat_map(|note| sheet::lines(note, k, w - pad * 4)).collect();
    let first = rows.iter().map(|row| width(row.0, k)).max().unwrap_or(0) + pad * 3;
    let wide = (w - first - pad) / 4;
    let foot = notes.len() as i32 * line + pad;
    let head = line * 2 + pad;
    let each = (high - top - head - foot) / rows.len() as i32;
    for (i, step) in (0..).zip(r.steps) {
        let column = [first + i * wide, top, wide - k, head + each * rows.len() as i32 - k];
        p.s.fill(column, if i == now { 0x4a3a00 } else { PLATE });
        let words = sheet::lines(step, k, wide - pad);
        let half = if words.len() == 1 { line >> 1 } else { 0 };
        for (l, word) in (0..).zip(&words) {
            p.s.centred(word, column, top + pad + l * line + half, fitting(word, wide - k * 2, k), GOLD);
        }
        for (n, (_, values)) in (0..).zip(&rows) {
            let value = values[i as usize];
            let number = value.bytes().all(|b| b.is_ascii_digit());
            let f = fitting(value, wide - pad * 2, if number { part(k, 1.75) } else { k });
            let y = top + head + n * each + ((each - SMALL_HIGH * f) >> 1);
            p.s.centred(value, column, y, f, if i == now { TEXT } else { SOFT });
        }
        if i == now {
            p.s.frame(column, (k >> 1).max(2), GOLD);
        }
    }
    for (n, (name, _)) in (0..).zip(&rows) {
        p.text(name, pad, top + head + n * each + ((each - SMALL_HIGH * k) >> 1), k, TEXT);
    }
    for (i, words) in (0..).zip(&notes) {
        p.text(words, pad, high - foot + pad + i * line, k, TEXT);
    }
}
