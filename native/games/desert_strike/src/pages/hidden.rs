// SPDX-License-Identifier: GPL-3.0-only
//! The game's own pause screen without pausing: a copy of the running console, in which Start is pressed where the player
//! does not see it. It gives the game's look, whose letters are in video memory only while that screen shows, and the
//! pictures of its pages.
//!
//! The Mission page is no still: its target turns, and Left and Right step through the targets. It has a copy of its own
//! that stays on the page and runs a frame after each of the game's.

use crate::facts::Strike;
use mdengine::genesis::{Genesis, Settings};
use mdengine::renderer::Renderer;
use mdpages::gamestyle;
use mdpages::ui::{contrast, Land, Look};
use mdpages::Console;
use shared::Bytes;
use std::sync::Arc;

/// The mission page's frame in the picture: the cells it clears on plane A for its target, words and arrows.
const MISSION_FRAME: [usize; 4] = [80, 32, 192, 152];
pub const MISSION_SIZE: [f32; 2] = [MISSION_FRAME[2] as f32, MISSION_FRAME[3] as f32];

/// The bits of the console's buttons.
const LEFT: u32 = 1 << 2;
const RIGHT: u32 = 1 << 3;
const B: u32 = 1 << 4;
const C: u32 = 1 << 5;
const START: u32 = 1 << 7;

/// Times are in frames of the game. A page that is shown is asked for at least this often, and for so long after that its
/// picture is kept fresh.
const WANTED: u64 = 240;
/// From one picture of a page to the next, and from one try to read the look to the next.
const EVERY: u64 = 60;
const LOOK_EVERY: u64 = 180;
/// Frames the copy runs for each of the game's until a page is ready.
const PACE: u32 = 4;
/// How long a button is held, and how long a change of page fades.
const PRESS: u32 = 6;
const PAGE_WAIT: u32 = 70;
/// The Mission page changes its picture every 12 frames and its arrows every 15. A step is a press of two frames and two
/// frames of rest.
const MISSION_LOOKS: u32 = 3;
const STEP_PRESS: u32 = 2;
const STEP_REST: u32 = 2;
/// RAM: the target the Mission page is on, and the number of the last.
const CHOSEN: i32 = 0x103a;
const LAST: i32 = 0x102a;

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Shot {
    Map,
    Mission,
    Status,
}

/// Holds buttons for some frames; then the page shown may be looked at.
#[derive(Clone, Copy)]
struct Step {
    buttons: u32,
    frames: u32,
    page: Option<Shot>,
}

type Copy = Box<Genesis<Renderer>>;

fn run(copy: &mut Copy, buttons: u32, draw: bool) {
    copy.draw = draw;
    copy.set_buttons(0, buttons);
    copy.run_frame();
}

/// The pages, one after the other, from a game that runs: the pause screen opens on the map.
fn steps(wait: u32, pages: &[Shot]) -> Vec<Step> {
    let step = |buttons, frames, page| Step { buttons, frames, page };
    let mut all = vec![step(START, PRESS, None), step(0, wait, Some(Shot::Map))];
    for (button, page) in [(C, Shot::Status), (B, Shot::Mission)] {
        if pages.contains(&page) {
            all.extend([step(button, PRESS, None), step(0, PAGE_WAIT, Some(page))]);
        }
    }
    all
}

/// A part of the picture drawn last.
fn picture(copy: &Copy, [x, y, w, h]: [usize; 4]) -> Vec<u32> {
    use mdengine::game::Game;
    let image = copy.game.image();
    let all = image.colours();
    all.chunks(image.width).skip(y).take(h).flat_map(|row| row.iter().skip(x).take(w)).copied().collect()
}

fn land(dots: &[u32], wide: usize) -> Option<Arc<Land>> {
    let dot = |x: usize, y: usize| {
        let [r, g, b, _] = dots[y * wide + x].to_le_bytes();
        [r, g, b, 255]
    };
    Land::from_picture(wide, dots.len() / wide, dot).map(Arc::new)
}

/// The look a console shows now. The game writes everything in capitals, so its letters stand for the small ones too.
pub fn look_of(strike: &Strike, vdp: &mdengine::vdp::Vdp) -> Option<Look> {
    let mut look = gamestyle::read(&strike.style, vdp).filter(|l| contrast(l.text, l.back) >= 4.5)?;
    let small: Vec<_> = look.letters.iter().filter(|l| l.0.is_ascii_uppercase()).map(|l| (l.0.to_ascii_lowercase(), l.1)).collect();
    look.letters.extend(small);
    Some(look)
}

/// The Mission page's own copy.
#[derive(Default)]
struct Mission {
    copy: Option<Copy>,
    /// What is still to be done to open the page, once it was begun.
    opening: Option<Vec<Step>>,
    /// The campaign and the missions done when it was opened: the page lists what the game reveals.
    of: Option<(i32, u8)>,
    asked: Option<u64>,
    /// The target the player is on, and the presses still to make, to the right above 0.
    chosen: Option<i32>,
    presses: i32,
    held: u32,
    pressing: u32,
    tick: u32,
    dots: Vec<u32>,
}

pub struct Hidden {
    strike: &'static Strike,
    copy: Option<Copy>,
    steps: Vec<Step>,
    made: Vec<(Shot, Arc<Land>)>,
    started: Option<u64>,
    /// Which copies are waited for: that of the stills, and the Mission page's.
    waits: [bool; 2],
    mission: Mission,
    /// The last frame at which a page was on show, by `Shot`.
    wanted: [Option<u64>; 3],
    pictures: [Option<Arc<Land>>; 3],
    look: Option<Look>,
    /// Something new is to be shown.
    news: bool,
}

impl Hidden {
    pub fn new(strike: &'static Strike) -> Hidden {
        Hidden {
            strike,
            copy: None,
            steps: Vec::new(),
            made: Vec::new(),
            started: None,
            waits: [false; 2],
            mission: Mission::default(),
            wanted: [None; 3],
            pictures: [None, None, None],
            look: None,
            news: false,
        }
    }

    pub fn look(&self) -> Option<&Look> {
        self.look.as_ref()
    }

    pub fn picture(&self, shot: Shot) -> Option<&Arc<Land>> {
        self.pictures[shot as usize].as_ref()
    }

    pub fn take_news(&mut self) -> bool {
        std::mem::take(&mut self.news)
    }

    pub fn wants_copy(&self) -> bool {
        self.waits != [false; 2]
    }

    /// The page is on show at this frame.
    pub fn want(&mut self, shot: Shot, frame: u64) {
        self.wanted[shot as usize] = Some(frame);
    }

    fn wants(&self, shot: Shot, now: u64) -> bool {
        self.wanted[shot as usize].is_some_and(|at| now.abs_diff(at) < WANTED)
    }

    /// The next target of the Mission page, or the one before; a few may wait their turn.
    pub fn step(&mut self, by: i32) {
        self.mission.presses = (self.mission.presses + by).clamp(-8, 8);
    }

    /// The game went back in time or was switched on.
    pub fn reset(&mut self) {
        (self.steps, self.started, self.waits) = (Vec::new(), None, [false; 2]);
        self.pictures = [None, None, None];
        let copy = self.mission.copy.take();
        self.mission = Mission { copy, ..Mission::default() };
        self.news = true;
    }

    /// A flight is on and not paused.
    fn can_open(&self, c: &Console) -> bool {
        (self.strike.flying)(c.ram) && gamestyle::read(&self.strike.style, c.vdp).is_none()
    }

    /// The copy of the console asked for.
    pub fn begin(&mut self, rom: &[u8], state: &[u8]) {
        let fill = |copy: &mut Option<Copy>| {
            let new = || Box::new(Genesis::new(rom.to_vec(), Settings::default(), Renderer::new()));
            copy.get_or_insert_with(new).load_state(state)
        };
        let [stills, mission] = std::mem::take(&mut self.waits);
        if stills && !fill(&mut self.copy) {
            self.steps.clear();
        }
        if mission && !fill(&mut self.mission.copy) {
            self.mission.opening = None;
        }
    }

    /// Called after every frame of the game. `known`: the look is known from an earlier run.
    pub fn after_frame(&mut self, c: &Console, known: bool) {
        if self.waits != [false; 2] {
            return;
        }
        self.mission_frame(c);
        let now = c.frame;
        let stills = [Shot::Map, Shot::Status].map(|shot| self.wants(shot, now));
        let shown = stills.contains(&true);
        if self.steps.is_empty() {
            let since = self.started.map_or(u64::MAX, |at| now.saturating_sub(at));
            let due = if shown { since >= EVERY } else { !known && self.look.is_none() && since >= LOOK_EVERY };
            if due {
                self.started = Some(now);
                if self.can_open(c) {
                    let pages: &[Shot] = if stills[1] { &[Shot::Status] } else { &[] };
                    self.steps = steps(self.strike.pause.opens, pages);
                    self.made.clear();
                    self.waits[0] = true;
                }
            }
            return;
        }
        let Some(copy) = &mut self.copy else { return };
        for _ in 0..PACE {
            let Some(step) = self.steps.first_mut() else { break };
            step.frames -= 1;
            let step = *step;
            run(copy, step.buttons, step.page.is_some() && step.frames == 0);
            if step.frames > 0 {
                continue;
            }
            self.steps.remove(0);
            let Some(page) = step.page else { continue };
            if page == Shot::Map {
                // Without the pause screen's letters this is another screen: a briefing, the frigate, a crash.
                let Some(look) = look_of(self.strike, &copy.board.vdp) else { return self.steps.clear() };
                self.news |= self.look.as_ref() != Some(&look);
                self.look = Some(look);
            }
            let dots = picture(copy, [0, 0, 320, 240]);
            self.made.extend(land(&dots, 320).filter(|_| page != Shot::Map || stills[0]).map(|land| (page, land)));
        }
        if self.steps.is_empty() {
            for (page, land) in self.made.drain(..) {
                self.pictures[page as usize] = Some(land);
                self.news = true;
            }
        }
    }

    fn mission_frame(&mut self, c: &Console) {
        let flying = (self.strike.flying)(c.ram);
        if !self.wants(Shot::Mission, c.frame) || !flying {
            (self.mission.opening, self.mission.presses) = (None, 0);
            return;
        }
        let done = |i: i32| u8::from(c.ram.s16(self.strike.objects.progress + i * 2) >= 0) << i;
        let of = Some((c.ram.u16(self.strike.pause.status_index), (0..8).map(done).sum()));
        let rested = self.mission.asked.is_none_or(|at| c.frame.saturating_sub(at) >= EVERY);
        // Opened from the game as it is now. A page already open stays on show until it can be.
        if (self.mission.opening.is_none() || self.mission.of != of) && rested && self.can_open(c) {
            let m = &mut self.mission;
            (m.asked, m.of, m.presses, m.pressing) = (Some(c.frame), of, 0, 0);
            m.opening = Some(steps(self.strike.pause.opens, &[Shot::Mission]));
            self.waits[1] = true;
            return;
        }
        let m = &mut self.mission;
        let (Some(copy), Some(opening)) = (&mut m.copy, &mut m.opening) else { return };
        if !opening.is_empty() {
            for _ in 0..PACE {
                let Some(step) = opening.first_mut() else { break };
                run(copy, step.buttons, false);
                step.frames -= 1;
                if step.frames > 0 {
                    continue;
                }
                if step.page == Some(Shot::Map) && gamestyle::read(&self.strike.style, &copy.board.vdp).is_none() {
                    m.opening = None;
                    return;
                }
                opening.remove(0);
            }
            if opening.is_empty() {
                // The page opens on the target the game showed last: from there the short way round to the player's.
                let ram = &copy.board.mem.ram[..];
                let count = ram.u16(LAST) + 1;
                if let Some(chosen) = m.chosen.filter(|&n| n < count) {
                    let way = (chosen - ram.u16(CHOSEN)).rem_euclid(count);
                    m.presses = if way > count / 2 { way - count } else { way };
                }
            }
            return;
        }
        if m.pressing == 0 && m.presses != 0 {
            m.held = if m.presses > 0 { RIGHT } else { LEFT };
            m.presses -= m.presses.signum();
            m.pressing = STEP_PRESS + STEP_REST;
        }
        let buttons = if m.pressing > STEP_REST { m.held } else { 0 };
        m.pressing = m.pressing.saturating_sub(1);
        m.tick += 1;
        // Not looked at on the way round to another target.
        let looks = m.tick % MISSION_LOOKS == 0 && m.presses == 0;
        run(copy, buttons, looks);
        m.chosen = Some(copy.board.mem.ram[..].u16(CHOSEN));
        if looks {
            let dots = picture(copy, MISSION_FRAME);
            if dots != m.dots {
                self.pictures[Shot::Mission as usize] = land(&dots, MISSION_FRAME[2]);
                m.dots = dots;
                self.news = true;
            }
        }
    }
}
