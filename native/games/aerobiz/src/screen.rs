// SPDX-License-Identifier: GPL-3.0-only
//! The screen as plain text, read from the video chip's memory: no pictures. The game writes on plane A with two fonts
//! at fixed tile numbers: the small one is one tile a letter, tile = character code + $478; the tall one is two tiles a
//! letter, the top tile = 2 x character code + $4B9 and the one below it that plus one.

use mdengine::vdp::Vdp;

const SMALL: i32 = 0x478;
const TALL: i32 = 0x4b9;

/// The 28 rows of small letters and of tall ones (a tall letter stands on its upper row).
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Text {
    pub small: Vec<String>,
    pub tall: Vec<String>,
}

fn printable(code: i32) -> Option<char> {
    (code > 0x20 && code < 0x7f).then(|| char::from(code as u8))
}

pub fn read(v: &Vdp) -> Text {
    let width = [32, 64, 32, 128][usize::from(v.reg[16] & 3)];
    let base = usize::from(v.reg[2] & 0x38) << 10;
    let tile = |x: usize, y: usize| {
        let a = (base + (y * width + x) * 2) & 0xffff;
        i32::from(u16::from_be_bytes([v.vram[a], v.vram[(a + 1) & 0xffff]]) & 0x7ff)
    };
    let mut text = Text::default();
    for y in 0..28 {
        let small: String = (0..32).map(|x| printable(tile(x, y) - SMALL).unwrap_or(' ')).collect();
        let tall: String = (0..32)
            .map(|x| {
                let n = tile(x, y);
                let letter = (y < 27 && (n - TALL) % 2 == 0 && tile(x, y + 1) == n + 1).then(|| printable((n - TALL) / 2));
                letter.flatten().unwrap_or(' ')
            })
            .collect();
        text.small.push(small.trim_end().to_string());
        text.tall.push(tall.trim_end().to_string());
    }
    text
}

/// What can be read of a screen seen at two looks: None while a figure or a page is changing. A line the game is still
/// typing in its message window (rows 19 to 24) is left empty, so that the rest need not wait for the end of a message.
pub fn settled(before: &Text, now: &Text) -> Option<Text> {
    if before.tall != now.tall {
        return None;
    }
    let mut small = Vec::new();
    for (y, (s, old)) in now.small.iter().zip(&before.small).enumerate() {
        if s == old {
            small.push(s.clone());
        } else if (19..=24).contains(&y) && s.starts_with(old.as_str()) {
            small.push(String::new());
        } else {
            return None;
        }
    }
    Some(Text { small, tall: now.tall.clone() })
}

/// The small letters as one line of words.
pub fn words(text: &Text) -> String {
    text.small.iter().flat_map(|s| s.split_whitespace()).collect::<Vec<_>>().join(" ")
}

/// The page for the game's screen, by its words.
pub fn page_for(text: &Text) -> Option<&'static str> {
    let small = words(text);
    let has = |any: &[&str]| any.iter().any(|w| small.contains(w));
    if has(&["Which manufacturer", "What kind of planes"]) {
        Some("planes")
    } else if has(&["shall we enter negotiations", "Shall we negotiate", "How many slots"]) {
        Some("cities")
    } else if has(&["- Routes -", "Where will the route", "What will be the destination", "Choose route"]) {
        Some("routes")
    } else if has(&["Which budget"]) || text.tall.iter().any(|s| s.contains("QUARTERLY REPORT")) {
        Some("money")
    } else {
        None
    }
}
