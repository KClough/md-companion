// SPDX-License-Identifier: GPL-3.0-only
//! The pages in the game's own colours: parchment, its menu pictures, and its letters for names and figures. Sentences and
//! the names on the map are in plain letters, because the game's n, r and m are hard to tell apart in running words.

use super::Ask;
use crate::items::ITEMS;
use crate::memory::{HUNGRY, KIND_ENOUGH, TIRED, VIEW_H, VIEW_W};
use crate::view::{Carried, Figures, Seen, Spot};
use crate::world::{World, INSIDE_Y};
use mdpages::map::At;
use mdpages::sheet::{width, Rect, Sheet};
use mdpages::ui::{Colour, Pen};

pub const PAPER: u32 = 0xf4d8b4;
const PAPER_DARK: u32 = 0xd9ab78;
const INK: u32 = 0x2e1200;
const RED: u32 = 0x9c1c00;
const GREEN: u32 = 0x0a5c0a;
const BUTTON: u32 = 0x4a2008;
const BUTTON_EDGE: u32 = 0xe0a050;
const WHITE: u32 = 0xffffff;
const HERE: Colour = [0xff, 0x30, 0x20, 0xff];
const PLACE: Colour = [0xff, 0xe0, 0x4a, 0xff];
const RING: Colour = [0x7a, 0xd0, 0xff, 0xff];
const WAKE: Colour = [0x7c, 0xf0, 0x7c, 0xff];
const BLACK: Colour = [0, 0, 0, 0xff];
const EDGE: Colour = [0xff, 0xff, 0xff, 0xff];

/// The menu's pictures for its four commands.
const COMMANDS: [(&str, i32, i32); 4] = [("Take", 21, crate::menu::TAKE), ("Look", 22, crate::menu::LOOK), ("Talk", 26, crate::menu::TALK), ("Give", 25, crate::menu::GIVE_GOLD)];

/// Screen pixels to a pixel of a letter: words, and names and figures one more.
#[derive(Clone, Copy)]
pub struct Scale {
    pub word: i32,
    pub name: i32,
    pub pad: i32,
}

pub fn scale(unit: f32) -> Scale {
    let part = |times: f32, least: i32| ((unit * times).round() as i32).max(least);
    Scale { word: part(0.5, 1), name: part(0.6, 2), pad: part(1.0, 2) }
}

/// The columns of a letter of the game's font that have something in them: the first, and how many.
fn glyph(world: &World, c: char) -> ([u8; 8], i32) {
    let rows = world.letter(c as u8);
    let all = rows.iter().fold(0, |a, b| a | b);
    if all == 0 {
        return (rows, 3);
    }
    let left = all.leading_zeros();
    (rows.map(|b| b << left), (8 - left - all.trailing_zeros()) as i32)
}

fn game_width(world: &World, words: &str, k: i32) -> i32 {
    (words.chars().map(|c| (glyph(world, c).1 + 1) * k).sum::<i32>() - k).max(0)
}

/// Writes in the game's letters and gives where the next one would go.
fn game_words(s: &mut Sheet, world: &World, words: &str, mut x: i32, y: i32, k: i32, rgb: u32) -> i32 {
    for c in words.chars() {
        let (rows, wide) = glyph(world, c);
        for (row, bits) in rows.iter().enumerate() {
            for col in (0..wide).filter(|col| bits & (0x80 >> col) != 0) {
                s.fill([x + col * k, y + row as i32 * k, k, k], rgb);
            }
        }
        x += (wide + 1) * k;
    }
    x
}

fn icon(s: &mut Sheet, world: &World, number: i32, [x, y, w, h]: Rect, most: i32) {
    let picture = world.icon(number);
    let k = most.min(w / picture.width as i32).min(h / picture.height as i32);
    let left = x + (w - picture.width as i32 * k) / 2;
    let top = y + (h - picture.height as i32 * k) / 2;
    for (i, pixel) in picture.pixels.iter().enumerate() {
        if let Some([r, g, b, _]) = pixel {
            let (col, row) = ((i % picture.width) as i32, (i / picture.width) as i32);
            s.fill([left + col * k, top + row * k, k, k], u32::from_be_bytes([0, *r, *g, *b]));
        }
    }
}

fn button(s: &mut Sheet, world: &World, at: Rect, words: &str, picture: Option<i32>, z: Scale, waiting: bool) {
    let [x, y, w, h] = at;
    s.fill(at, BUTTON);
    s.frame(at, (z.word / 2).max(2), BUTTON_EDGE);
    let long = game_width(world, words, z.name);
    // The game's picture goes first where both fit.
    let size = picture.map(|n| world.icon(n).width as i32 * z.word).filter(|size| size + long + z.pad * 3 <= w);
    let mut left = x + (w - long - size.map_or(0, |size| size + z.pad)) / 2;
    if let (Some(number), Some(size)) = (picture, size) {
        icon(s, world, number, [left, y, size, h], z.word);
        left += size + z.pad;
    }
    game_words(s, world, words, left, y + (h - 8 * z.name) / 2, z.name, if waiting { BUTTON_EDGE } else { WHITE });
}

/// The height of the line over the map.
pub fn top_high(z: Scale) -> i32 {
    z.name * 8 + z.pad * 2
}

/// How many commands stand side by side in this width, and how high each is.
fn commands(width: i32, unit: f32) -> (i32, i32) {
    let z = scale(unit);
    let across = if width >= z.name * 8 * 26 { 4 } else { 2 };
    (across, (z.name * 8 + z.pad * 2).max((unit * 11.0).round() as i32))
}

pub fn commands_high(width: i32, unit: f32) -> i32 {
    let (across, high) = commands(width, unit);
    COMMANDS.len() as i32 / across * (high + scale(unit).pad) + scale(unit).pad
}

pub fn command_actions() -> impl Iterator<Item = Ask> {
    COMMANDS.iter().map(|&(_, _, choice)| Ask::Command(choice))
}

pub fn command_buttons(s: &mut Sheet, world: &World, unit: f32, busy: bool) {
    let z = scale(unit);
    let (across, high) = commands(s.w, unit);
    let each = (s.w - z.pad * (across + 1)) / across;
    for (i, &(words, picture, _)) in COMMANDS.iter().enumerate() {
        let at = [z.pad + (i as i32 % across) * (each + z.pad), z.pad + i as i32 / across * (high + z.pad), each, high];
        button(s, world, at, words, Some(picture), z, busy);
        s.spot(i, at);
    }
}

/// Where the player is and the time of day, with a button at the right when there is something to go back to.
pub fn top(s: &mut Sheet, world: &World, unit: f32, v: &Seen, words: Option<&str>) {
    let z = scale(unit);
    let y = (s.h - 8 * z.name) / 2;
    let mut room = s.w - z.pad;
    if let Some(words) = words {
        let wide = game_width(world, words, z.name) + z.pad * 3;
        let at = [s.w - wide - z.pad / 2, 2, wide, s.h - 4];
        button(s, world, at, words, None, z, false);
        s.spot(0, at);
        room = at[0] - z.pad * 2;
    }
    let end = game_words(s, world, &v.r#where, z.pad, y, z.name, INK);
    let time = v.figures.as_ref().map_or("", |f| f.time);
    if end + z.pad * 3 + game_width(world, time, z.name) <= room {
        game_words(s, world, time, room - game_width(world, time, z.name), y, z.name, RED);
    }
}

/// Words on the map, outlined in black.
fn sign(pen: &mut Pen, words: &str, x: f32, y: f32, k: i32, colour: Colour) {
    let off = (k / 2).max(1) as f32;
    for [dx, dy] in [[-1.0, -1.0], [0.0, -1.0], [1.0, -1.0], [-1.0, 0.0], [1.0, 0.0], [-1.0, 1.0], [0.0, 1.0], [1.0, 1.0]] {
        pen.small(words, x + dx * off, y + dy * off, k as f32, BLACK);
    }
    pen.small(words, x, y, k as f32, colour);
}

/// The marks on the land: places reached with their names, where the fairy brings him back to, the game's picture and the
/// player. `under` is the map of what is under a roof.
pub fn marks(pen: &mut Pen, at: &At, unit: f32, world: &World, v: &Seen, under: bool) {
    let z = scale(unit);
    let down = if under { INSIDE_Y } else { 0 };
    let to = |x: i32, y: i32| at.to([x as f32, (y - down) as f32]);
    let here: Option<Spot> = if under || v.hero.y < INSIDE_Y { Some(v.hero) } else { v.outside };
    let r = z.pad.max(4) as f32;
    let (w, h) = (pen.width, pen.height);
    let mut taken: Vec<[f32; 4]> = Vec::new();
    if let Some(here) = here {
        let [x, y] = to(here.x, here.y);
        taken.push([x - r * 2.0, y - r * 2.0, r * 4.0, r * 4.0]);
    }
    let mut name = |pen: &mut Pen, words: &str, [x, y]: [f32; 2], colour: Colour, pin: bool| {
        if x < -r || y < -r || x > w + r || y > h + r {
            return;
        }
        if pin {
            pen.fill(x - r / 2.0 - 2.0, y - r / 2.0 - 2.0, r + 4.0, r + 4.0, BLACK);
            pen.fill(x - r / 2.0, y - r / 2.0, r, r, colour);
        }
        let (wide, high) = (width(words, z.word) as f32, (z.word * 9) as f32);
        // Under the pin, over it, or beside it: the first that covers no other name; else the pin alone.
        for [left, top] in [[x - wide / 2.0, y + r], [x - wide / 2.0, y - r - high], [x + r, y - high / 2.0], [x - r - wide, y - high / 2.0]] {
            let left = left.min(w - wide - 2.0).max(2.0);
            let free = taken.iter().all(|t| t[0] + t[2] <= left || left + wide <= t[0] || t[1] + t[3] <= top || top + high <= t[1]);
            if top < 0.0 || top + high > h || !free {
                continue;
            }
            taken.push([left, top, wide, high]);
            sign(pen, words, left.round(), top.round(), z.word, colour);
            return;
        }
    };
    if !under {
        // Named places before rings, so that where room is short the names that matter most stand.
        let mut found: Vec<_> = v.found.iter().filter_map(|f| world.place(f.x, f.y).map(|place| (place, [f.x, f.y]))).collect();
        found.sort_by_key(|(place, _)| place.ring);
        for (place, reached) in found {
            let [x, y] = place.middle.unwrap_or(reached);
            name(pen, &place.name, to(x, y), if place.ring { RING } else { PLACE }, place.middle.is_some());
        }
    }
    if let (Some(wake), Some(here)) = (v.wake, here) {
        let away = ((wake.x - here.x) as f32).hypot((wake.y - here.y) as f32) * at.scale[0];
        if (wake.y >= INSIDE_Y) == under && away > r * 4.0 {
            name(pen, "You wake here", to(wake.x, wake.y), WAKE, true);
        }
    }
    let Some(here) = here else { return };
    if (under || v.hero.y < INSIDE_Y) && VIEW_W as f32 * at.scale[0] > r * 6.0 {
        let [x, y] = to(v.view.x, v.view.y);
        let size = [VIEW_W as f32 * at.scale[0], VIEW_H as f32 * at.scale[1]];
        pen.edge(x, y, size[0], size[1], (z.word / 2).max(2) as f32, EDGE);
    }
    let [x, y] = to(here.x, here.y);
    for (radius, colour) in [(r + (r / 2.0).max(2.0), BLACK), (r + (r / 4.0).max(1.0), EDGE), (r, HERE)] {
        pen.circle(x, y, radius, 0.0, colour);
    }
}

struct Line {
    name: &'static str,
    value: String,
    words: String,
    /// How full its bar is, 0 to 1.
    part: Option<f32>,
    rgb: u32,
}

fn state(n: i32, limits: &[i32], words: [&'static str; 4]) -> String {
    let past = if n > limits[2] { 3 } else if n >= limits[1] { 2 } else { usize::from(n >= limits[0]) };
    words[past].to_string()
}

fn lines(f: &Figures) -> [Line; 8] {
    let lives = ((f.luck - 1) / 5).max(0);
    let missed = (((f.bravery + 1) as f32 / 256.0 * 100.0).round() as i32).min(100);
    let weapon = usize::try_from(f.weapon).ok().and_then(|w| ITEMS.get(w));
    let line = |name, value: i32, words: String, part, rgb| Line { name, value: value.to_string(), words, part, rgb };
    [
        Line {
            name: "Vitality",
            value: format!("{} of {}", f.vitality, f.most),
            words: "15, and 1 more for every 4 of bravery.".into(),
            part: Some(f.vitality as f32 / f.most.max(1) as f32),
            rgb: if f.vitality * 3 <= f.most { RED } else { GREEN },
        },
        line("Bravery", f.bravery, format!("{missed} in 100 blows miss you. Each foe beaten adds 1."), None, INK),
        line(
            "Luck",
            f.luck,
            match lives {
                0 => "The next death is the last for this brother.".into(),
                1 => "The fairy saves you once more. A death costs 5.".into(),
                _ => format!("The fairy saves you {lives} more times. A death costs 5."),
            },
            None,
            if lives > 0 { INK } else { RED },
        ),
        line(
            "Kindness",
            f.kindness,
            if f.kindness >= KIND_ENOUGH {
                "Wizards and priests help you.".into()
            } else {
                format!("Wizards and priests help from {KIND_ENOUGH} on. Give to the poor.")
            },
            None,
            if f.kindness >= KIND_ENOUGH { INK } else { RED },
        ),
        line("Gold", f.wealth, "Given to the poor, it can make you kinder.".into(), None, INK),
        line(
            "Hunger",
            f.hunger,
            state(f.hunger, HUNGRY, ["Not hungry.", "Hungry.", "Very hungry. Over 100 it costs vitality.", "Starving. It costs vitality."]),
            Some(f.hunger as f32 / HUNGRY[2] as f32),
            if f.hunger >= HUNGRY[1] { RED } else { INK },
        ),
        line(
            "Tiredness",
            f.tiredness,
            state(f.tiredness, TIRED, ["Rested.", "Tired enough to sleep in a bed.", "Tired. Over 160 it costs vitality.", "Worn out. It costs vitality."]),
            Some(f.tiredness as f32 / TIRED[2] as f32),
            if f.tiredness >= TIRED[1] { RED } else { INK },
        ),
        Line {
            name: "In hand",
            value: weapon.map_or("Nothing", |w| w.name).into(),
            words: match weapon {
                Some(w) if f.weapon == 3 => format!("{} {} left", w.does, f.arrows),
                Some(w) => w.does.into(),
                None => String::new(),
            },
            part: None,
            rgb: INK,
        },
    ]
}

/// The page of the brother: a line a figure, with what it does.
pub fn hero(s: &mut Sheet, world: &World, unit: f32, f: &Figures) {
    let z = scale(unit);
    let lines = lines(f);
    let each = (s.h - z.pad) / lines.len() as i32;
    let values = lines.iter().map(|l| game_width(world, l.name, z.name)).max().unwrap_or(0) + z.pad * 3;
    for (i, line) in lines.iter().enumerate() {
        let y = z.pad / 2 + i as i32 * each;
        if i > 0 {
            s.fill([z.pad, y, s.w - z.pad * 2, (z.word / 2).max(1)], PAPER_DARK);
        }
        let top = (each - (z.name + z.word) * 8 - z.pad / 2) / 2 + y + z.word / 2;
        game_words(s, world, line.name, z.pad, top, z.name, INK);
        let end = game_words(s, world, &line.value, values, top, z.name, line.rgb);
        if let Some(part) = line.part {
            let left = (end + z.pad * 2).max((s.w as f32 * 0.55) as i32);
            let bar = [left, top, s.w - z.pad - left, z.name * 7];
            s.fill(bar, PAPER_DARK);
            s.fill([left, top, (bar[2] as f32 * part.clamp(0.0, 1.0)) as i32, bar[3]], line.rgb);
            s.frame(bar, (z.word / 2).max(2), INK);
        }
        s.say(&line.words, z.pad, top + z.name * 8 + z.pad / 2, s.w - z.pad * 2, z.word, INK);
    }
}

/// What a page of the bag shows: the rows of things, and whether there are more.
pub struct Bag {
    pub shown: Vec<Carried>,
    pub high: i32,
    /// The part shown, of how many, and the rows above the button that turns to the next.
    pub part: usize,
    pub parts: usize,
    rows: usize,
}

/// A row a thing, those with a button first.
pub fn bag_layout(v: &Seen, height: i32, unit: f32, turned: usize) -> Bag {
    let z = scale(unit);
    let high = (z.name + z.word) * 8 + z.pad * 2;
    let mut all = v.bag.clone();
    all.sort_by_key(|b| (!b.usable, b.item));
    let fit = (height / high).max(1) as usize;
    // More than one part: the last row is for the button that turns to the next.
    let rows = if all.len() <= fit { fit } else { (fit - 1).max(1) };
    let parts = all.len().div_ceil(rows).max(1);
    let part = turned % parts;
    Bag { shown: all.into_iter().skip(part * rows).take(rows).collect(), high, part, parts, rows }
}

impl Bag {
    /// What can be pressed, in the order of `bag`'s spots.
    pub fn actions(&self) -> impl Iterator<Item = Ask> + '_ {
        let uses = self.shown.iter().filter(|b| b.usable).map(|b| Ask::Use(b.item));
        uses.chain((self.parts > 1).then_some(Ask::More))
    }
}

pub fn bag(s: &mut Sheet, world: &World, unit: f32, v: &Seen, at: &Bag, busy: bool) {
    let z = scale(unit);
    let left = z.pad * 2 + 16 * z.word;
    let button_wide = z.name * 8 * 5;
    let mut spot = 0;
    for (i, carried) in at.shown.iter().enumerate() {
        let thing = &ITEMS[carried.item as usize];
        let y = i as i32 * at.high;
        if i > 0 {
            s.fill([z.pad, y, s.w - z.pad * 2, (z.word / 2).max(1)], PAPER_DARK);
        }
        if let Some(number) = thing.icon {
            icon(s, world, number, [z.pad, y, 16 * z.word, at.high - z.word], z.word);
        }
        let mut end = game_words(s, world, thing.name, left, y + z.pad, z.name, INK);
        if carried.count > 1 {
            end = game_words(s, world, &format!("x {}", carried.count), end + z.pad * 2, y + z.pad, z.name, RED);
        }
        if v.figures.as_ref().is_some_and(|f| f.weapon == carried.item) {
            game_words(s, world, "in hand", end + z.pad * 2, y + z.pad, z.name, RED);
        }
        let under = y + z.pad + z.name * 8 + z.pad / 2;
        let wide = s.w - left - if carried.usable { button_wide + z.pad * 2 } else { z.pad };
        s.say(thing.does, left, under, wide, z.word, INK);
        if carried.usable {
            let place = [s.w - button_wide - z.pad, y + z.pad / 2, button_wide, at.high - z.pad];
            button(s, world, place, if thing.r#use == Some(0) { "Draw" } else { "Use" }, None, z, busy);
            s.spot(spot, place);
            spot += 1;
        }
    }
    if at.parts > 1 {
        let place = [z.pad, at.rows as i32 * at.high + z.pad / 2, s.w - z.pad * 2, at.high - z.pad];
        button(s, world, place, &format!("More things: {} of {}", at.part + 1, at.parts), None, z, false);
        s.spot(spot, place);
    }
}
