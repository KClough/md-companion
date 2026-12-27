// SPDX-License-Identifier: GPL-3.0-only
//! What the pages share. All words are of one size, as large as they are in the game's menus. Sand is for headings and
//! lines, blue for figures, yellow for what is lit; green and red are good and bad news.

use crate::artmap::DuneViews;
use crate::pages::{Ask, Pages};
use mdpages::surface::MARGIN;
use mdpages::ui::Page;
use mdpages::{Act, Room};

/// The size of plain letters and of headings, in layout units. The headings' size also sets the edge of the game's look.
pub const BODY: f32 = 5.2;
pub const HEAD: f32 = 6.4;

pub const STYLE: &str = "
.d-page { --head: #c5cad6; --figure: #ffd36b; --lit: #ffd36b; --edge: #5a6478; --good: #8be9a0; --bad: #ffaaa5; --band: rgba(0, 0, 0, 0.33);
  width: 100%; height: 100%; overflow: hidden auto; display: flex; flex-direction: column; color: #e8ebf2; font-size: calc(var(--u) * 5.2); line-height: 1.15; }
.d-page > * { flex: none; }
.d-page .head { color: var(--head); }
.d-page .figure { color: var(--figure); }
.d-page .good { color: var(--good); }
.d-page .bad { color: var(--bad); }
.d-page .lit { color: var(--lit); }
.d-page .gap { margin-top: 0.35em; }
.d-page .apart { display: flex; justify-content: space-between; align-items: center; }
.d-page button { box-sizing: border-box; border: 0.08em solid var(--edge); background: transparent; padding: 0 0.4em; white-space: nowrap; }
.d-page button.on { border-color: var(--lit); }
.d-page.s1 { font-size: 10dot; }
.d-page.s2 { font-size: 20dot; }
.d-page.s3 { font-size: 30dot; }
.d-page.s4 { font-size: 40dot; }
.d-page.s5 { font-size: 50dot; }
.d-page.s6 { font-size: 60dot; }
";

pub const LOOK: &str = "
.themed .pp-nav .pp-name, .themed .pp-nav .pp-chev, .themed .pp-list button, .themed .pp-list button.on { font-size: var(--gs-body); border: 2px solid var(--gs-sand); border-radius: calc(var(--mm) * 1.4); frame: none; }
.themed .pp-list button.on { border-color: var(--gs-yellow); }
.look .d-page { --head: var(--gs-sand); --figure: var(--gs-sky); --lit: var(--gs-yellow); --edge: var(--gs-sand); color: var(--gs-text); }
.look .s1, .look .s1 * { font-size: 10dot; }
.look .s2, .look .s2 * { font-size: 20dot; }
.look .s3, .look .s3 * { font-size: 30dot; }
.look .s4, .look .s4 * { font-size: 40dot; }
.look .s5, .look .s5 * { font-size: 50dot; }
.look .s6, .look .s6 * { font-size: 60dot; }
";

/// The page being written.
pub type P<'a> = Page<'a, Act<Ask>>;

/// What a page is written from.
#[derive(Clone, Copy)]
pub struct Sight<'a> {
    pub pages: &'a Pages,
    pub views: &'a DuneViews,
    pub room: Room<'a>,
}

/// A page's room, measured in letters.
pub struct Space {
    /// Size of a letter, in pixels of the screen.
    pub letter: f32,
    pub width: f32,
    pub height: f32,
    /// Style class for smaller letters, where the page would be too narrow; else empty.
    pub size: &'static str,
}

impl Sight<'_> {
    /// `least`: the width the page needs, in letters.
    pub fn space(&self, least: f32) -> Space {
        let unit = self.room.unit;
        let whole = |size: f32| (unit * size / 10.0).floor().max(1.0) * 10.0;
        let (mut width, mut height, mut letter) = (self.room.width, self.room.height, unit * BODY);
        if self.room.look.is_some() {
            // The look has an edge of its own in the place of the plain one.
            letter = whole(BODY);
            let more = 2.0 * (unit * MARGIN - whole(HEAD).max(letter) * 0.8);
            (width, height) = (width + more, height + more);
        }
        let mut size = "";
        if width < letter * least {
            const SIZES: [&str; 6] = ["s1", "s2", "s3", "s4", "s5", "s6"];
            let n = ((width / least / 10.0) as usize).clamp(1, SIZES.len());
            (size, letter) = (SIZES[n - 1], n as f32 * 10.0);
        }
        Space { letter, width: width / letter, height: height / letter, size }
    }
}

/// A page's box, with its contents in one column.
pub fn page<'a>(p: &mut P<'a>, size: &str, inside: impl FnOnce(&mut P<'a>)) {
    p.el("div", &["d-page", size], inside);
}
