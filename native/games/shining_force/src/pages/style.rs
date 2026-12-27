// SPDX-License-Identifier: GPL-3.0-only
//! What the pages share: their styles, the game's own look, and small parts.

use super::Ask;
use mdpages::gamestyle::StyleFacts;
use mdpages::ui::Page;
use mdpages::{Act, Style};

const SHEET: &str = "
.sf1 { display: flex; flex-direction: column; gap: calc(var(--mm) * 1.5); width: 100%; height: 100%; overflow-y: auto; font-size: calc(var(--mm) * 5.2); line-height: 1.25; color: #dfe4ec; }
.sf1 > * { flex: none; }
.sf1.strip { overflow-y: hidden; }
.sf1 .names { display: flex; flex-wrap: wrap; gap: 0 1em; }
.sf1 b { font-weight: 650; }
.sf1 .card { padding: calc(var(--mm) * 0.8) 0; border-top: 1px solid #262c3a; }
.sf1 .card b { color: #f2d488; }
.sf1 .card b.dear { color: #ffaaa5; }
.sf1 .low { color: #e08a8a; }
.sf1 .up { color: #8fd49c; }
.sf1 .num { font-size: calc(var(--mm) * 6.4); line-height: 1.1; font-weight: 650; }
.sf1 .force { display: grid; grid-template-columns: minmax(0, 1fr); gap: calc(var(--mm) * 1.2); }
.sf1 .force.pair { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.sf1 .force .card { border: 2px solid #39415a; padding: calc(var(--mm) * 1) calc(var(--mm) * 1.5); min-width: 0; }
.sf1 .force .line { flex-wrap: wrap; align-items: baseline; gap: 0 calc(var(--mm) * 2); }
.sf1 .five { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); text-align: center; margin: calc(var(--mm) * 0.5) 0; }
.sf1 .pick { display: flex; gap: calc(var(--mm) * 1.2); flex-wrap: wrap; }
.sf1 .fr { display: flex; align-items: center; justify-content: center; min-height: calc(var(--mm) * 10); box-sizing: border-box; border: 2px solid #333a4a; border-radius: calc(var(--mm) * 1.5); background: #1b202b; color: #dfe4ec; padding: 0 calc(var(--mm) * 2); }
.sf1 .fr.on { border-color: #66aaff; background: #182a44; color: #ffffff; }

.sf1.page { gap: calc(var(--mm) * 1.2); }
.sf1 h3 { margin: 0; font-size: calc(var(--mm) * 6.4); line-height: 1.15; font-weight: 650; color: #f2d488; }
.sf1 p { margin: 0; }
.sf1 .line { display: flex; justify-content: space-between; gap: calc(var(--mm) * 2); }
.sf1.page .line .end { white-space: nowrap; text-align: right; }
.sf1 .good { color: #8be9a0; }
.sf1 .bad { color: #ffaaa5; }
.sf1 .gold { color: #ffe086; }
.sf1 .ours { color: #78d7ff; }
.sf1 .foes { color: #ff937b; }
.sf1 .ways { color: #9dbcff; }
.sf1 .land { color: #7ddc8c; }
.sf1 .shut { color: #dcbb9c; }
.sf1 .risky { color: #ff6a50; }
.sf1 .strike { color: #ffa050; }
.sf1 .safe { color: #82c8ff; }
.sf1 .leader { color: #ff50ff; }
.sf1 .white { color: #ffffff; }
.sf1 .table { display: grid; }
.sf1 .table.n4 { grid-template-columns: 1fr auto auto auto; }
.sf1 .table.n3 { grid-template-columns: 1fr auto auto; }
.sf1 .table > * { padding: calc(var(--mm) * 0.35) 0 calc(var(--mm) * 0.35) calc(var(--mm) * 2); text-align: right; white-space: nowrap; border-top: 1px solid #6a78a8; }
.sf1 .table .first { border-top: none; }
.sf1 .table .name { text-align: left; padding-left: 0; }

.sf1.two { flex-direction: row; gap: calc(var(--mm) * 2.5); overflow-y: hidden; }
.sf1.two > * { min-width: 0; height: 100%; display: flex; flex-direction: column; gap: calc(var(--mm) * 1); overflow-y: auto; }
.sf1.two > * > * { flex: none; }
.sf1.two > p { flex: 1 1 0; display: block; }
.sf1.two > .choose { flex: 0 0 36%; }
.sf1.two > .told { flex: 1 1 0; }
.sf1 .choose .fr { flex-direction: column; align-items: stretch; text-align: left; width: 100%; line-height: 1.15; padding: calc(var(--mm) * 0.8) calc(var(--mm) * 1.5); }
.sf1.two > .ground { flex: none; overflow: hidden; }
.sf1 .field { position: relative; align-self: center; }
.sf1 .field canvas { position: absolute; inset: 0; }
.sf1 .view { flex: 1; min-height: 0; position: relative; overflow: hidden; }
.sf1 .view canvas { position: absolute; inset: 0; }
";

/// The game's look: golden-rimmed royal blue windows, white letters, gold for names, bronze for lines.
const LOOK: &str = "
.look .sf1 { color: var(--gs-text); line-height: 1.2; }
.look .sf1 > b, .look .sf1 .card b, .look .sf1 h3, .look .sf1 .num { font-size: var(--gs-head); }
.look .sf1 > b, .look .sf1 .told > b, .look .sf1 .card b, .look .sf1 h3 { color: var(--gs-gold); }
.look .sf1 .card b.dear, .look .sf1 h3.bad { color: #ffaaa5; }
.look .sf1 .card { border-top: 2px solid var(--gs-bronze); }
.look .sf1 .force .card { border: 2px solid var(--gs-bronze); }
.look .sf1 .low { color: #ff8b82; }
.look .sf1 .up { color: #56d364; }
.look .sf1 .fr { min-height: calc(var(--mm) * 12); background: var(--gs-back); color: var(--gs-text); border-color: transparent; border-radius: 0; frame: calc(var(--gs-step) * 1.6); padding: 0 calc(var(--mm) * 2); line-height: 1.15; }
.look .sf1 .choose .fr { padding: calc(var(--mm) * 0.8) calc(var(--mm) * 2); }
.look .sf1 .fr.on { color: var(--gs-gold); }
";

pub const STYLE: Style = Style { sheets: &[SHEET], letters: [5.0, 6.2], look: &[LOOK] };

const ACROSS: u16 = 0x0800;
const DOWN: u16 = 0x1000;
const CORNER: u16 = 0x080;
const TOP: u16 = 0x081;
const SIDE: u16 = 0x090;
const FILL: u16 = 0x020;

/// The window font, frame and colours stay in video memory in towns and battles, whether a window is open or not. The tile of
/// a letter has its ASCII number.
pub const FACTS: StyleFacts = StyleFacts {
    text: 1,
    back: 13,
    frame: Some([CORNER, TOP, CORNER | ACROSS, SIDE, FILL, SIDE | ACROSS, CORNER | DOWN, TOP | DOWN, CORNER | ACROSS | DOWN]),
    frame_line: Some(2),
    accents: &[("gold", 2, 11), ("bronze", 2, 12), ("peach", 2, 8), ("black", 2, 14)],
    still_lines: &[2],
    accept: |look| {
        let [r, g, b, _] = look.back;
        b > r && b > g
    },
    ..StyleFacts::new(0, 0x7a, letter)
};

fn letter(code: usize) -> Option<char> {
    match code as u8 {
        // Small pictures.
        b'$' | b';' | b'<' | b'>' | b'['..=b'^' | b'`' => None,
        c @ 0x21..=0x7a => Some(c as char),
        _ => None,
    }
}

pub type P<'a> = Page<'a, Act<Ask>>;

pub fn button(p: &mut P, name: &str, ask: Ask, words: &str) {
    p.button(&["fr", name], Act::Do(ask), |p| p.text(words));
}

/// Two ends of a line, the first perhaps a heading.
pub fn line(p: &mut P, tag: &str, left: (&str, &str), right: (&str, &str)) {
    p.el("div", &["line"], |p| {
        p.say(tag, &[left.1], left.0);
        p.say("span", &["end", right.1], right.0);
    });
}

/// The names to choose from, down the left side: each with a line under it, and that line's colour.
pub fn choices(p: &mut P, all: impl Iterator<Item = (Ask, bool, String, String, &'static str)>) {
    p.el("div", &["choose"], |p| {
        for (ask, on, name, under, tone) in all {
            p.button(&["fr", if on { "on" } else { "" }], Act::Do(ask), |p| {
                p.say("div", &[], &name);
                p.say("div", &[tone], &under);
            });
        }
    });
}

/// "7" or "6-7".
pub fn span([low, high]: [i32; 2]) -> String {
    if low == high { low.to_string() } else { format!("{low}-{high}") }
}

/// The colour of a figure that changes to another.
pub fn tone(after: i32, now: i32) -> &'static str {
    match after.cmp(&now) {
        std::cmp::Ordering::Greater => "good",
        std::cmp::Ordering::Less => "bad",
        std::cmp::Ordering::Equal => "",
    }
}
