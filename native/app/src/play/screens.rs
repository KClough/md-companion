// SPDX-License-Identifier: GPL-3.0-only
//! What the menus and the second screen ask of the game being played, and what they do to it while it is paused.

use super::{Choices, Play, STOPPED};
use mdhost::Size;
use mdmenus::facts::{self, States};
use mdprogram::keys::Places;
use mdprogram::saves::{Place, Undo, SLOTS};
use mdprogram::rom::Facts;
use mdprogram::settings::{GameTraits, When};
use shared::facts::Table;

/// The games whose widescreen pictures use `displays_at_edges`.
const BARS_AT_THE_EDGES: [&str; 68] = [
    "aladdin", "alien-3", "alisia-dragoon", "asterix-and-the-great-rescue", "bart-vs-the-space-mutants", "battletech",
    "beyond-oasis", "bram-stokers-dracula", "bubsy", "bubsy-2", "castle-of-illusion", "castlevania-bloodlines",
    "chuck-rock", "chuck-rock-2", "crack-down", "crusader-of-centy", "dune", "ecco-jr", "ecco-the-dolphin",
    "ecco-tides-of-time", "fantasia", "fantastic-dizzy", "gods", "golden-axe", "golden-axe-2", "golden-axe-3",
    "greendog", "gunstar-heroes", "herzog-zwei", "hook", "james-pond-2", "jurassic-park", "kid-chameleon",
    "landstalker", "legend-of-galahad", "light-crusader", "micro-machines", "monster-world-4", "new-zealand-story",
    "quackshot", "ranger-x", "revenge-of-shinobi", "ristar", "rock-n-roll-racing", "rocket-knight-adventures",
    "rolo-to-the-rescue", "shadow-dancer", "shining-force-2", "shinobi-iii", "sonic-1", "sonic-2", "sonic-3-and-knuckles",
    "sonic-spinball", "starflight", "streets-of-rage", "streets-of-rage-2", "streets-of-rage-3", "strider",
    "taz-mania", "the-lost-vikings", "the-terminator", "tiny-toon-busters-hidden-treasure", "toejam-and-earl",
    "wonder-boy-3-monster-lair", "wonder-boy-in-monster-world", "world-of-illusion", "x-men-2", "ys-3",
];

/// Games whose status panel can be at the right edge in widescreen.
const PANEL_AT_THE_RIGHT: [&str; 3] = ["dd-warriors-eternal-sun", "gauntlet-4", "shadowrun"];

/// What the settings have to know of a game of this program.
pub fn traits(facts: &Facts, extras: bool) -> GameTraits {
    GameTraits { panel_at_right: PANEL_AT_THE_RIGHT.contains(&facts.game.id), ..GameTraits::of(facts, extras) }
}

/// Compared to see whether the lists of saved states must be made again.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Saved {
    times: Vec<u64>,
    undos: (bool, bool),
    undo: Option<Undo>,
    paused: bool,
}

impl Play {
    /// The game's facts for the menus. The Tweaks that are on can change them.
    pub fn game(&mut self) -> facts::Game {
        let panels = self.panels();
        let (tweaks, refused) = self.tweaks();
        let mut info = facts::Game {
            panels,
            own: self.rows(),
            title: self.title.clone(),
            traits: self.traits.clone(),
            tweaks,
            refused: refused.to_vec(),
            six_button: self.six_button(),
            ..Default::default()
        };
        if let Some(game) = self.game {
            info.button_names = game.button_names.0.iter().map(|(button, does)| (*button, does.to_string())).collect();
            info.buttons_help = game.buttons_help.unwrap_or("").into();
            info.right_stick = game.right_stick.0.to_vec();
        }
        let module = self.module;
        if let Some(slow) = module.and_then(|module| module.slow_down).filter(|_| self.look_out.is_some()) {
            info.has.push(When::SlowDown);
            info.slow_down = Some((slow.label.into(), slow.hint.into()));
        }
        let hands = module.and_then(|module| module.hands).filter(|hands| !hands.label.is_empty());
        if let Some(hands) = hands.filter(|_| self.console.game.has_hand()) {
            info.has.push(When::MenuInput);
            info.menu_input = Some([hands.label, hands.hint, hands.controls].map(String::from));
        }
        if self.console.game.picture.on_world_map().is_some() {
            info.has.push(When::WorldMap);
        }
        info.types_text = self.console.game.types_text();
        if info.types_text || module.is_some_and(|module| games::listed(module.game.id).typing) && self.console.game.has_hand() {
            info.has.push(When::Typing);
        }
        if self.title_ready().is_some() {
            info.has.push(When::TitleReady);
        }
        if self.paged.second.pages().hides_unseen() {
            info.has.push(When::Unexplored);
        }
        if BARS_AT_THE_EDGES.contains(&self.id.as_str()) {
            info.has.push(When::MovesPanels);
        }
        if self.paged.second.pages().has_strip() {
            info.has.push(When::Dashboard);
        }
        if self.traits.panel_at_right {
            info.has.push(When::PanelAtRight);
        }
        info
    }

    /// How many Tweaks do not fit. For some that is found only when they are to go on.
    pub fn refused(&self) -> usize {
        self.tweaks().1.len()
    }

    pub fn six_button(&self) -> bool {
        self.game.is_some_and(|game| game.six_button) || self.tweaks.on().any(|tweak| tweak.six_button)
    }

    /// What the game, and the Tweaks that are on, put on keys in place of the usual, and on buttons of the controller.
    pub fn own_places(&self) -> (Places, Places) {
        let rows = |of: &mut dyn Iterator<Item = Table<&'static str, &'static [&'static str]>>| {
            let rows = of.flat_map(|table| table.0);
            rows.map(|(action, codes)| (action.to_string(), codes.iter().map(|code| code.to_string()).collect())).collect()
        };
        let keys = rows(&mut self.game.iter().map(|game| game.keys).chain(self.tweaks.on().map(|tweak| tweak.keys)));
        (keys, rows(&mut self.game.iter().map(|game| game.pad).chain(self.tweaks.on().map(|tweak| tweak.pad))))
    }

    pub fn moment_of_play(&self) -> facts::Play {
        let Choices { exit_save, exit_load, .. } = self.choices;
        let keeps_exit = exit_save && self.saves.exit_allowed(self.now());
        // Then the Exit state from before is kept, and loaded at the next start.
        let nothing_played = self.told_title() == Some(true) || self.since.is_none();
        let screen = self.screen.unwrap_or(Size { width: 1, height: 1, per_mm: 1.0 });
        facts::Play {
            at_title: self.at_title(),
            auto_zoom: self.choices.view.auto_zoom(screen, self.console_size()) as u32,
            keeps_exit,
            comes_back: exit_save && exit_load && !self.saves.paused() && (keeps_exit || nothing_played),
            ..Default::default()
        }
    }

    pub fn states(&self) -> States {
        States::of(&self.saves)
    }

    pub fn saved(&self) -> Saved {
        let time = |place| self.saves.shown(place).map_or(0, |shown| shown.time.max(1));
        Saved { times: Place::all().map(time).collect(), undos: self.saves.undos(), undo: self.saves.undo(), paused: self.saves.paused() }
    }

    pub fn slot(&self) -> u8 {
        self.choices.slot.min(SLOTS - 1)
    }

    /// How fast it runs beside the console, or that it runs backwards, for the corner of the picture.
    pub fn badge(&self) -> String {
        match self.speed() {
            _ if self.rewinding.is_some() => "Rewind".into(),
            _ if self.halted => STOPPED.into(),
            _ if self.opening => "Skipping the opening".into(),
            speed if speed > 1.0 && speed != self.choices.game_speed => format!("Speed {speed}x"),
            _ => String::new(),
        }
    }

    /// Redraws the still picture with the current settings: runs one frame, then puts the console back.
    pub fn redraw(&mut self) {
        if self.halted || self.shown.dots.is_empty() {
            return;
        }
        // Ends a touch that is under way: the game must not act on it in a frame that is taken back.
        self.console.game.cancel();
        let here = self.console.save_state();
        self.request_size();
        self.console.set_buttons(0, 0);
        self.console.draw = true;
        self.console.run_frame();
        self.take_picture();
        self.console.load_state(&here);
        self.console.battery_changed();
        self.silence();
        self.new = true;
    }

    /// The size of the pictures to come on this screen.
    pub fn picture_size(&self) -> (usize, usize) {
        let own = self.console_size();
        let wide = self.screen.and_then(|screen| self.picture_settings().widescreen(screen, own));
        let (width, height) = wide.unwrap_or((own.width, own.height));
        (width as usize, height as usize)
    }

    pub fn shown_size(&self) -> (usize, usize) {
        (self.shown.width, self.shown.height)
    }

    /// The pixel of the picture that is shown at this point of the screen, or the nearest one, and whether the point
    /// is on the picture. Zoom, margins and what a large zoom cuts off are reckoned in.
    pub fn pixel_at(&self, x: f32, y: f32) -> Option<((i32, i32), bool)> {
        let (width, height) = self.shown_size();
        let area = self.picture_settings().area(self.screen?, self.console_size(), width, height);
        let along = |at: f32, from: i32, long: i32, dots: usize| {
            let dot = ((at - from as f32) * dots as f32 / long.max(1) as f32).floor() as i32;
            (dot.clamp(0, dots as i32 - 1), (0..dots as i32).contains(&dot))
        };
        let (across, down) = (along(x, area.x, area.width, width), along(y, area.y, area.height, height));
        (width > 0 && height > 0).then_some(((across.0, down.0), across.1 && down.1))
    }
}
