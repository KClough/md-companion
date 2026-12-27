// SPDX-License-Identifier: GPL-3.0-only
//! What only the processor and the video chip show: the scene, the lines of text, and the map once it has loaded. The game's
//! hand is the part of a game that sees the processor, so it notes them here, for the picture and the pages. It also enters
//! a typed name.
//!
//! The hand is called before each frame, so what it notes is the state the frame before ended in.

use crate::mapcopy::{copy_map, map_plane, Roof, LAYOUT_BYTES};
use crate::ram;
use crate::scene::{rules_fit, scene_from, stack_chain, Scene};
use crate::text::{hooks, Capture, Hooks, Line};
use crate::seen::Rect;
use mdengine::game::Watches;
use shared::nameentry::{force_grid, force_marker, Grid, NameEntry, Prompt};
use shared::touch::{Change, Hand, Hands, Moment, Touch};
use shared::Bytes;
use std::cell::RefCell;

/// How often, in frames, the layout is compared with the one last copied.
const LAYOUT_EVERY: u64 = 15;
/// A layout that differs in more words than this was replaced and not edited; roofs and doors change a few dozen.
pub const REPLACED_WORDS: usize = 512;

pub struct MapCopy {
    pub map: i32,
    pub battle: Option<i32>,
    pub plane: &'static str,
    pub backdrop: i32,
    pub roof: Option<Roof>,
    pub copy: Vec<u8>,
}

pub enum Event {
    Scene(Scene),
    Line(Line),
    Map(MapCopy),
    /// The widescreen picture showed these squares of a map.
    Squares(i32, Rect),
}

#[derive(Default)]
struct Heard {
    scene: Scene,
    /// Counts the frames; not the console's own number.
    frame: u64,
    /// The scene is of the moment the console is in, not of one before a saved state was loaded.
    fresh: bool,
    events: Vec<(u64, Event)>,
}

// The picture, the hand and the pages of a game run on one thread, and only one game at a time.
thread_local!(static HEARD: RefCell<Heard> = RefCell::default());

/// The scene, its frame, and whether it is of the present moment.
pub fn scene() -> (Scene, u64, bool) {
    HEARD.with_borrow(|h| (h.scene, h.frame, h.fresh))
}

/// Everything noted since this was called last, with the frame of each.
pub fn events() -> Vec<(u64, Event)> {
    HEARD.with_borrow_mut(|h| std::mem::take(&mut h.events))
}

pub fn note(event: Event) {
    HEARD.with_borrow_mut(|h| {
        // Without pages nobody takes them.
        if h.events.len() < 400 {
            let frame = h.frame;
            h.events.push((frame, event));
        }
    });
}

/// How many words of two layouts differ, counted up to `most`.
pub fn changed_words(a: &[u8], b: &[u8], most: usize) -> usize {
    a.chunks_exact(2).zip(b.chunks_exact(2)).filter(|(a, b)| a != b).take(most).count()
}

static NAME: Grid = force_grid(7, |now| force_marker(now, 0xaf90, 0x8805, 7, 0xffa4, 0x15d2a));

/// Notes a copy of the map when it has loaded, and again when a roof or a door has changed.
struct Copier {
    due: bool,
    map: i32,
    battle: i32,
    layout: Vec<u8>,
}

impl Copier {
    fn new() -> Copier {
        Copier { due: true, map: -1, battle: -1, layout: Vec::new() }
    }

    fn look(&mut self, now: &Moment, scene: &Scene, frame: u64) {
        let ram = now.m.ram;
        let (map, battle) = (ram.u8(ram::MAP), ram.u8(ram::BATTLE));
        // The map is whole on the first frame it can be walked on, and in a battle whenever a unit has its turn.
        let turn = ["moving", "choosing", "menu", "target", "enemy acting"].iter().any(|t| scene.detail.starts_with(t));
        let walking = scene.kind == "exploring" || scene.kind == "battle-map" && turn;
        // A battle copies its part of the map to the layout's corner: a picture of its own.
        if scene.kind == "transition" || map != self.map || battle != self.battle {
            self.due = true;
        } else if walking && !self.layout.is_empty() && frame % LAYOUT_EVERY == 0 {
            let changed = changed_words(ram, &self.layout, REPLACED_WORDS + 1);
            self.due |= (1..=REPLACED_WORDS).contains(&changed);
        }
        if self.due && walking {
            *self = Copier { due: false, map, battle, layout: ram[..LAYOUT_BYTES].into() };
            note(Event::Map(MapCopy {
                map,
                battle: Some(battle).filter(|&b| b != ram::NO_BATTLE),
                plane: if map_plane(ram) == 0 { "A" } else { "B" },
                backdrop: now.m.vdp.reg[7] as i32 & 63,
                roof: Roof::of(ram),
                copy: copy_map(ram, now.m.vdp),
            }));
        }
    }
}

struct Ear {
    /// The scene's rules are for this cartridge.
    known: bool,
    hooks: Option<Hooks>,
    capture: Capture,
    copier: Copier,
    names: Option<NameEntry>,
}

impl Hand for Ear {
    fn power_on(&mut self, watches: &mut Watches) {
        HEARD.set(Heard::default());
        for at in self.hooks.iter().flat_map(|h| [h.begin, h.symbol]) {
            watches.code(at as u32);
        }
    }

    fn touch(&mut self, _now: &Moment, _touch: Touch) -> bool {
        false
    }

    fn frame(&mut self, now: &Moment, held: u32, _changes: &mut Vec<Change>) -> u32 {
        let scene = if self.known {
            scene_from(stack_chain(now.m.ram, now.m.rom, now.cpu.r[15]), now.m.ram)
        } else {
            Scene { kind: "unknown", detail: "these rules are for another version of the game", turn: None }
        };
        let (frame, before) = HEARD.with_borrow_mut(|h| {
            // Counted from about the number of frames since power-on: seven master clocks to a cycle, 3,420 to a line.
            let begun = now.cpu.cycles * 7 / (3420 * now.m.vdp.lines_per_frame as i64);
            h.frame = if h.fresh { h.frame + 1 } else { begun as u64 };
            h.fresh = true;
            (h.frame, std::mem::replace(&mut h.scene, scene))
        });
        if scene != before {
            note(Event::Scene(scene));
        }
        self.copier.look(now, &scene, frame);
        self.names.as_mut().map_or(0, |n| n.frame(now, held))
    }

    fn reached(&mut self, now: &Moment, _changes: &mut Vec<Change>) {
        let Some(hooks) = self.hooks else { return };
        let (cpu, m) = (now.cpu, &now.m);
        if cpu.pc as i32 == hooks.begin {
            self.capture.begin(m.ram, m.rom, cpu.r[15], cpu.r[0]);
        } else if let Some(line) = self.capture.symbol(m.ram, cpu.r[0] as u8) {
            note(Event::Line(line));
        }
    }

    fn cancel(&mut self) {
        // What was not taken yet belongs to the time that was left.
        HEARD.with_borrow_mut(|h| {
            h.fresh = false;
            h.scene = Scene::default();
            h.events.clear();
        });
        self.capture.forget();
        self.copier = Copier::new();
        if let Some(names) = &mut self.names {
            names.cancel();
        }
    }

    fn said(&mut self) -> Option<String> {
        self.names.as_mut()?.said()
    }

    fn prompt(&self, now: &Moment) -> Option<Prompt> {
        self.names.as_ref()?.prompt(now)
    }

    fn typed(&mut self, now: &Moment, text: &str) -> String {
        self.names.as_mut().map_or(String::new(), |n| n.enter(now, text))
    }

    fn busy(&self) -> bool {
        self.names.as_ref().is_some_and(NameEntry::busy)
    }
}

pub static HANDS: Hands = Hands {
    label: "",
    hint: "",
    controls: "",
    on_with_touch: false,
    changes: &[],
    open: |rom| {
        let known = rules_fit(rom);
        Some(Box::new(Ear {
            known,
            hooks: hooks(rom),
            capture: Capture::default(),
            copier: Copier::new(),
            names: known.then(|| NameEntry::new(&NAME)),
        }))
    },
};
