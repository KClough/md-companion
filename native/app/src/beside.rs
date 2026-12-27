// SPDX-License-Identifier: GPL-3.0-only
//! The small box beside one of the game's own lists, on a device with one screen: what the item under the cursor would
//! change. It is placed beside the picture or over it, never over the game's windows or text, and not shown where there is
//! no room. On a screen of 1080 rows the game's font is scaled four times or more.

use crate::page::{screen_size, Brush};
use crate::play::Play;
use mdhost::{Area, Canvas, Size};
use mdpages::beside::{Helper, STYLE};
use mdpages::ui::{when, Atlas, List, Look, Own, Page, Screen, Shape, Ui};

/// Left, top, width and height in pixels of the screen.
type Bounds = [f32; 4];

/// The shapes the box can have, of which the first that fits is used: characters in a line, and whether each note has a line
/// of its own.
const SHAPES: [(f32, bool); 3] = [(10.0, true), (22.0, false), (8.0, true)];

/// The contents of the box, and what it is placed beside.
#[derive(Clone, Debug, PartialEq)]
pub struct Shown {
    helper: Helper,
    /// The helper's `row` and `clear` on the screen.
    row: Bounds,
    clear: Vec<Bounds>,
    look: Option<Look>,
}

impl Shown {
    pub fn new(helper: Helper, look: Option<&Look>, on_screen: impl Fn(mdpages::beside::Rect) -> Bounds) -> Shown {
        Shown { row: on_screen(helper.row), clear: helper.clear.iter().map(|r| on_screen(*r)).collect(), look: look.cloned(), helper }
    }
}

pub struct Beside {
    screen: Size,
    ui: Ui<()>,
    look: Option<Look>,
    shown: Option<Shown>,
    brush: Brush,
    stale: bool,
    pub strip: Strip,
}

/// The page `Game::STRIP` in the empty space at the left of the picture.
#[derive(Default)]
pub struct Strip {
    pub at: Option<Area>,
    before: Vec<Shape>,
    brush: Brush,
    stale: bool,
}

impl Strip {
    /// Lays the page out again.
    pub fn update(&mut self, screen: Size, play: &mut Play, now: f64) {
        let em = 10.0 * font_scale(screen);
        let at = play.strip(em);
        if let Some(at) = at {
            play.pages().strip([at.width as f32, at.height as f32], em, now);
        }
        let drawn = play.pages().strip_drawn().filter(|_| at.is_some());
        let shapes = drawn.map_or(&[][..], |(list, _)| &list.shapes);
        if at != self.at || shapes != self.before {
            (self.at, self.before, self.stale) = (at, shapes.to_vec(), true);
        }
    }

    /// The page and its place, if there is something on it.
    pub fn drawn<'a>(&mut self, play: &'a mut Play) -> Option<(&'a List, &'a mut Atlas, Area)> {
        self.stale = false;
        let at = self.at.filter(|_| !self.before.is_empty())?;
        play.pages().strip_drawn().map(|(list, atlas)| (list, atlas, at))
    }
}

/// Screen pixels to a pixel of the game's font.
fn font_scale(screen: Size) -> f32 {
    (screen.height as f32 / 270.0).floor().max(2.0)
}

fn new_ui(screen: Size, look: Option<Look>) -> Ui<()> {
    let (view, k) = (screen_size(screen), font_scale(screen));
    let widths: String = SHAPES.iter().map(|(letters, _)| format!(".letters{letters} {{ max-width: {}dot; }}\n", (letters * 8.0 + 8.0) * k)).collect();
    let style = format!(
        "{STYLE}{widths}
.at {{ width: 100%; height: 100%; display: flex; flex-direction: column; align-items: flex-start; }}
.at > div {{ flex: none; display: flex; align-items: flex-start; }}
.helper {{ flex: none; box-sizing: border-box; padding: {pad}dot; background: #0b0d18; color: #eceff6; border: {line}dot solid #8a94b8; border-radius: {k}dot; font-size: {letters}dot; line-height: 1.1; }}
",
        pad = 3.0 * k,
        line = k,
        letters = 9.0 * k,
    );
    let dress = format!(
        "
.themed {{ font-family: game; font-weight: normal; font-size: {}dot; padding: {}dot; background: var(--gs-back); color: var(--gs-text); border: none; border-radius: 0; frame: {}dot; }}
",
        10.0 * k,
        4.0 * k,
        8.0 * (k - 2.0).max(1.0),
    );
    let screen = Screen { width: view.width, height: view.height, unit: k, ratio: view.ratio };
    Ui::new(screen, look, &[&style], (10.0, 10.0, &dress)).expect("the styles are our own")
}

fn describe(p: &mut Page<()>, helper: &Helper, themed: bool, (letters, apart): (f32, bool), [x, y]: [f32; 2]) {
    let space = |width, height| Own { width: Some(width), height: Some(height), ..Own::default() };
    p.el("div", &["at"], |p| {
        p.sized("div", &[], space(1.0, y), |_| {});
        p.el("div", &[], |p| {
            p.sized("div", &[], space(x, 1.0), |_| {});
            p.press("div", &["helper", when(themed, "themed"), &format!("letters{letters}")], (), |p| helper.describe(p, apart));
        });
    });
}

/// The free place nearest to `row` for a box of this size, `gap` from the edges of the screen and from all of `clear`.
fn place([width, height]: [f32; 2], screen: [f32; 2], row: Bounds, clear: &[Bounds], gap: f32) -> Option<[f32; 2]> {
    let most = [screen[0] - gap - width, screen[1] - gap - height];
    if most[0] < gap || most[1] < gap {
        return None;
    }
    let size = [width, height];
    // Level with the row, at an edge of the screen, or next to something it must not cover.
    let along = |n: usize| -> Vec<f32> {
        let beside = clear.iter().flat_map(|c| [c[n] - gap - size[n], c[n] + c[n + 2] + gap]);
        beside.chain([gap, most[n], row[n] + (row[n + 2] - size[n]) / 2.0]).map(|at| at.clamp(gap, most[n]).round()).collect()
    };
    let free = |[x, y]: &[f32; 2]| {
        clear.iter().all(|c| x + width <= c[0] || c[0] + c[2] <= *x || y + height <= c[1] || c[1] + c[3] <= *y)
    };
    let far = |at: [f32; 2]| -> f32 {
        let apart = |n: usize| (row[n] - at[n] - size[n]).max(at[n] - row[n] - row[n + 2]).max(0.0);
        let middles = |n: usize| (at[n] + size[n] / 2.0 - row[n] - row[n + 2] / 2.0).abs();
        // Of two as near, the one more level with the row.
        apart(0).hypot(apart(1)) + (middles(0) + middles(1)) / 100.0
    };
    let down = along(1);
    let all = along(0).into_iter().flat_map(|x| down.iter().map(move |&y| [x, y]));
    all.filter(free).min_by(|a, b| far(*a).total_cmp(&far(*b)))
}

impl Beside {
    pub fn new(screen: Size) -> Beside {
        Beside { screen, ui: new_ui(screen, None), look: None, shown: None, brush: Brush::default(), stale: false, strip: Strip::default() }
    }

    pub fn is_for(&self, screen: Size) -> bool {
        self.screen == screen
    }

    /// To be called after a frame of play, or while the game is paused.
    pub fn update(&mut self, play: &mut Play, now: f64) {
        // The pages read the game after every fourth frame.
        let (number, _) = play.frame_number();
        if number % 16 == 0 {
            self.strip.update(self.screen, play, now);
        }
        if number % 4 == 0 {
            let mut shown = play.helper();
            if let (Some(shown), Some(Area { x, y, width, height })) = (&mut shown, self.strip.at) {
                shown.clear.push([x, y, width, height].map(|n| n as f32));
            }
            self.show(shown);
        }
    }

    /// Shows this, or nothing. It is laid out only when it changed.
    fn show(&mut self, shown: Option<Shown>) {
        if shown == self.shown {
            return;
        }
        (self.shown, self.stale) = (shown, true);
        let Some(shown) = &self.shown else { return self.ui.show(|_| {}) };
        if shown.look != self.look {
            self.look = shown.look.clone();
            self.ui = new_ui(self.screen, self.look.clone());
        }
        let (themed, screen) = (self.look.is_some(), [self.screen.width as f32, self.screen.height as f32]);
        for shape in SHAPES {
            self.ui.show(|p| describe(p, &shown.helper, themed, shape, [0.0; 2]));
            let Some([.., width, height]) = self.ui.rect(&()) else { break };
            if let Some(at) = place([width, height], screen, shown.row, &shown.clear, 2.0 * font_scale(self.screen)) {
                return self.ui.show(|p| describe(p, &shown.helper, themed, shape, at));
            }
        }
        self.ui.show(|_| {});
    }

    pub fn stale(&self) -> bool {
        self.stale || self.strip.stale
    }

    pub fn drawn(&mut self) -> (&List, &mut Atlas) {
        self.stale = false;
        self.ui.drawn()
    }

    pub fn draw(&mut self, play: Option<&mut Play>, canvas: &mut dyn Canvas) {
        self.stale = false;
        let mut brush = std::mem::take(&mut self.strip.brush);
        if let Some((list, atlas, at)) = play.and_then(|play| self.strip.drawn(play)) {
            brush.inside((list, atlas), at, canvas);
        }
        self.strip.brush = brush;
        if !self.ui.list().shapes.is_empty() {
            self.brush.over(self.ui.drawn(), canvas);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_box_takes_the_nearest_free_place() {
        let screen = [1920.0, 1080.0];
        let list = [900.0, 200.0, 700.0, 400.0];
        let row = [920.0, 300.0, 600.0, 40.0];
        // Beside the list where the row is nearer, level with it.
        assert_eq!(place([280.0, 200.0], screen, row, &[list], 8.0), Some([612.0, 220.0]));
        // Below what is there already.
        let portrait = [560.0, 100.0, 300.0, 300.0];
        assert_eq!(place([352.0, 160.0], screen, row, &[list, portrait], 8.0), Some([540.0, 408.0]));
        // A window over the whole picture, and bars too narrow.
        assert_eq!(place([352.0, 160.0], screen, row, &[[188.0, 0.0, 1543.0, 1080.0]], 8.0), None);
    }
}
