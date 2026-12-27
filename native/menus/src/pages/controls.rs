// SPDX-License-Identifier: GPL-3.0-only
//! The Controls pages: touch, the keys and buttons, the list of all controls, and the help.

use super::{View, OFF_ON};
use crate::rows::{under_game, Block, Cell, Do, Kind, Page, PageId, Row, RowId};
use crate::words::{action_name, does_here, key, keys_for, pad_for, stick_for, strong};
use mdprogram::keys::{key_name, pad_name};
use mdprogram::settings::When;

const DIRECTIONS: [&str; 4] = ["Up", "Down", "Left", "Right"];
const THREE_BUTTONS: [&str; 4] = ["A", "B", "C", "Start"];
const SIX_BUTTONS: [&str; 4] = ["X", "Y", "Z", "Mode"];

const MENU_KEY: &str = "Esc always opens the menu.";
const FULL_KEY: &str = "F11 and Alt+Enter are always full screen.";
const FULL_PAD: &str = "A controller cannot start full screen here: use Display > Full screen.";

/// Why this key or button of an action cannot be changed.
pub fn fixed_note(action: &str, pad: bool) -> Option<&'static str> {
    match (action, pad) {
        ("menu", false) => Some(MENU_KEY),
        ("fullscreen", false) => Some(FULL_KEY),
        ("fullscreen", true) => Some(FULL_PAD),
        _ => None,
    }
}

/// How fast forward works in the current mode. `pad` is the controller's button, on a device whose texts name no keys.
fn fast_forward(steps: bool, own: &str, pad: Option<&str>) -> String {
    match (pad, steps) {
        (Some(""), _) => "no button is set; pick one in Controls > Shortcuts".into(),
        (Some(pad), true) => format!("each press of {pad} steps the speed up (2x, 4x, 8x, 16x, then normal); a long press goes back to normal"),
        (Some(pad), false) => format!("hold {pad} to run fast"),
        (None, true) => {
            format!("each press of {own} steps the speed up (2x, 4x, 8x, 16x, then normal); a long press, or Shift+{own}, goes back to normal")
        }
        (None, false) => format!("hold {own} to run fast, or press Shift+{own} to keep it on until pressed again"),
    }
}

impl View<'_> {
    pub(super) fn controls(&self) -> Page {
        let game = &self.facts.game;
        let (keys, pad) = self.program.maps();
        let changed = !keys.is_normal() || !pad.is_normal();
        let mut rows: Vec<Row> = self.setting_if("touch").into_iter().collect();
        if let Some(mut row) = self.setting_if("typebar") {
            if game.types_text {
                row.label = "Type with the on-screen keyboard".into();
            }
            rows.push(row);
        }
        let reset = if changed { "Put every key and button back to its default." } else { "Every key and button is at its default." };
        rows.extend([
            Row::open(PageId::GameButtons, "Game buttons", "Choose what each button does."),
            Row::open(PageId::Shortcuts, "Shortcuts", "Remap the menu, pause, fast forward, rewind and save states."),
            Row::action(Do::ResetButtons, "Reset to defaults", reset).greyed(!changed),
            Row::open(PageId::AllControls, "All controls", "Every control at a glance."),
        ]);
        if let Some([label, hint, _]) = &game.menu_input {
            let row = Row::choice(RowId::Setting("menuinput"), label, &OFF_ON, &self.value("menuinput"), hint);
            rows.extend(under_game(vec![row], &game.title));
        }
        Page { below: self.buttons_here(), ..Page::new("Controls", rows) }
    }

    /// What each controller button does in this game, if the game has descriptions.
    fn buttons_here(&self) -> Option<(String, Vec<(String, String)>)> {
        let game = &self.facts.game;
        let buttons = THREE_BUTTONS.iter().chain(&SIX_BUTTONS).filter_map(|b| {
            let button = [pad_for(b, self.program.maps().1), stick_for(b, game), "none".into()].into_iter().find(|w| !w.is_empty())?;
            Some((button, does_here(b, game)?.to_string()))
        });
        let buttons: Vec<_> = buttons.collect();
        let whose = if self.facts.device.pad_only { "The buttons" } else { "The controller's buttons" };
        (!buttons.is_empty()).then(|| (format!("{whose} in {}", game.title), buttons))
    }

    pub(super) fn game_buttons(&self) -> Page {
        // Without a keyboard the action buttons come first, and the directions last.
        let order: Vec<&'static str> = if self.facts.device.pad_only {
            [THREE_BUTTONS, SIX_BUTTONS, DIRECTIONS].concat()
        } else {
            [DIRECTIONS, THREE_BUTTONS, SIX_BUTTONS].concat()
        };
        self.bindings("Game buttons", &order)
    }

    pub(super) fn shortcuts(&self) -> Page {
        let mut order = vec!["menu", "pause", "fast", "rewind", "save", "load"];
        if !self.without("fullScreen") {
            order.push("fullscreen");
        }
        if self.has(When::Panels) {
            order.extend(["companion", "panelPrev", "panelNext"]);
        }
        if self.facts.game.map {
            order.push("map");
        }
        self.bindings("Shortcuts", &order)
    }

    fn bindings(&self, title: &str, order: &[&'static str]) -> Page {
        let mut rows: Vec<Row> = order.iter().map(|action| self.binding(action)).collect();
        rows.push(Row::back());
        Page::new(title, rows)
    }

    pub fn row_name(&self, action: &str) -> String {
        action_name(action, &self.facts.game)
    }

    /// The row of an action, with its keys and its controller button.
    fn binding(&self, action: &'static str) -> Row {
        let game = &self.facts.game;
        let (keys, pad) = self.program.maps();
        let pad_only = self.facts.device.pad_only;
        let waits = |on_pad, place| self.waiting.is_some_and(|w| w.action == action && w.pad == on_pad && w.place == place);
        let cell = |on_pad: bool, place: usize, words: String| {
            let waiting = waits(on_pad, place);
            let words = match (waiting, on_pad) {
                (true, true) => "Press a button".into(),
                (true, false) => "Press a key".into(),
                _ if words.is_empty() => "none".into(),
                _ => words,
            };
            Cell { pad: on_pad, place, words, waiting, fixed: fixed_note(action, on_pad) }
        };
        let stick = stick_for(action, game);
        let button = pad_for(action, pad);
        let mut cells: Vec<Cell> = match action {
            _ if pad_only => Vec::new(),
            "menu" => vec![cell(false, 0, "Esc".into())],
            "fullscreen" => vec![cell(false, 0, "F11".into())],
            _ => keys.places(action).iter().enumerate().map(|(n, code)| cell(false, n, if code.is_empty() { String::new() } else { key_name(code) })).collect(),
        };
        cells.push(match action {
            "fullscreen" => cell(true, 0, "in the menu".into()),
            _ => cell(true, 0, if button.is_empty() { stick.clone() } else { button.clone() }),
        });
        let tall = game.has.contains(&When::TallTable);
        let what = match action {
            "menu" if pad_only => "open this menu and pause; Select with Start always opens it too",
            "menu" => "open this menu and pause; Select with Start, and Guide, always open it too",
            "pause" => "pause and resume",
            "fast" => "run fast (Hold or Steps: Game > Speed and rewind)",
            "rewind" => "hold to rewind, once Rewind is on (Game > Speed and rewind)",
            "save" => "save to the current slot; Select with R1 always saves too",
            "load" => "load the current slot; Select with L1 always loads too",
            "fullscreen" => "turn full screen on or off",
            "companion" if self.without("beside") => "with one screen: open or close the panels over the game",
            "companion" => "with one screen: open or close the panels over the game, or show or hide them beside it",
            "panelPrev" if tall => "show the previous panel; with two screens: Next table view",
            "panelPrev" => "show the previous panel",
            "panelNext" if tall => "show the next panel; with two screens: Previous table view",
            "panelNext" => "show the next panel",
            "map" => "open or close the game's map (the game pauses while it is open)",
            _ => "",
        };
        let name = self.row_name(action);
        let about = if !what.is_empty() {
            format!("{name}: {what}. ")
        } else if SIX_BUTTONS.contains(&action) && !game.six_button && does_here(action, game).is_none() {
            "Not used by this game (it uses the three-button pad). ".into()
        } else if !stick.is_empty() {
            format!("The right stick does this{}. ", if button.is_empty() { "" } else { " too" })
        } else {
            String::new()
        };
        let how = if !pad_only {
            "Enter: change · Delete: clear."
        } else if !stick.is_empty() && button.is_empty() {
            "Press A, then a button, to give it one as well."
        } else {
            "Press A, then the button you want for this. Y takes its button away."
        };
        let how = if cells.iter().all(|c| c.fixed.is_some()) { "" } else { how };
        let first = if pad_only { "A" } else { "Up" };
        let mut row = Row::new(RowId::Bind(action), &name, Kind::Bind(cells), format!("{about}{how}").trim());
        row.group = match action {
            _ if action == first => Some("Three-button pad".into()),
            "X" => Some("Six-button pad only".into()),
            "Up" => Some("Directions".into()),
            _ => None,
        };
        row
    }

    /// The game's buttons and the app's shortcuts, each with its name, its keys and its controller button.
    fn table(&self) -> [Vec<[String; 3]>; 2] {
        let game = &self.facts.game;
        let (keys, pad) = self.program.maps();
        let own = |action: &str| {
            let names = keys_for(action, keys);
            if names.is_empty() { "no key".into() } else { names.iter().map(|k| self::key(k)).collect::<Vec<_>>().join(" ") }
        };
        let or = |words: String, other: &str| if words.is_empty() { other.to_string() } else { words };
        let button = |action: &str, other: &str| or(pad_for(action, pad), other);
        let ways = ["Left", "Up", "Down", "Right"];
        let usual = ways.iter().zip(["14", "12", "13", "15"]).all(|(way, code)| pad.codes(way).eq([code]));
        let ways_pad = if usual {
            "D-pad or left stick".into()
        } else {
            format!("{}, or left stick", ways.map(|w| button(w, "none")).join(", "))
        };
        let ways_keys = ways.map(|w| keys_for(w, keys).first().map_or("no key".into(), |k| self::key(k))).join(" ");
        let mut buttons = vec![["D-pad".into(), ways_keys, ways_pad]];
        let extra = SIX_BUTTONS.into_iter().filter(|b| keys.codes(b).chain(pad.codes(b)).next().is_some());
        for b in THREE_BUTTONS.into_iter().chain(extra) {
            buttons.push([self.row_name(b), own(b), button(b, &or(stick_for(b, game), "none"))]);
        }
        let menu = pad_for("menu", pad);
        let mut menus = vec![or(menu.clone(), "none")];
        menus.extend((menu != pad_name("8")).then(|| "Select with Start".into()));
        menus.extend((!self.pad_words()).then(|| pad_name("16")));
        let rewind = pad_for("rewind", pad);
        let rewind = if rewind.is_empty() { "none".into() } else { format!("{rewind} (hold)") };
        let sides: Vec<String> = ["panelPrev", "panelNext"].iter().flat_map(|a| keys_for(a, keys)).map(|k| self::key(&k)).collect();
        let mut app: Vec<[String; 3]> = vec![
            ["Menu".into(), self::key("Esc"), menus.join(", ")],
            ["Pause".into(), own("pause"), button("pause", "none (the menu pauses)")],
            ["Fast forward".into(), own("fast"), button("fast", "none")],
            ["Rewind".into(), format!("{} hold, when on", own("rewind")), rewind],
            ["Save state".into(), own("save"), button("save", "Select with R1")],
            ["Load state".into(), own("load"), button("load", "Select with L1")],
            ["State slot".into(), format!("{} next; with Shift, previous", self::key("F7")), "Select with D-pad left or D-pad right".into()],
        ];
        if !self.without("fullScreen") {
            app.push(["Full screen".into(), self::key("F11"), "in the menu".into()]);
        }
        if self.has(When::Panels) {
            app.push(["Panels".into(), own("companion"), button("companion", "none")]);
            let sides = if sides.is_empty() { "no key".into() } else { sides.join(" ") };
            app.push(["Panel left, right".into(), sides, format!("{}, {}", button("panelPrev", "none"), button("panelNext", "none"))]);
        }
        if game.map && keys.codes("map").chain(pad.codes("map")).next().is_some() {
            app.push(["Map".into(), own("map"), button("map", "none")]);
        }
        [buttons, app]
    }

    pub(super) fn all_controls(&self) -> Page {
        let [mut buttons, mut app] = self.table();
        let with_keys = !self.pad_words();
        buttons.insert(0, ["The game's buttons".into(), "Keyboard".into(), "Controller".into()]);
        app.insert(0, ["The app".into(), "Keyboard".into(), "Controller".into()]);
        let button = self.button("fast");
        let how = fast_forward(self.value("fastButton") == "steps", &self.key("fast"), self.pad_words().then_some(button.as_str()));
        let full = if with_keys { "Full screen: also Alt+Enter, or a double click on the game. " } else { "" };
        let mut text = vec![
            Block::Table(buttons, with_keys),
            Block::Table(app, with_keys),
            Block::Small(format!("Fast forward: {how}. Its mode (Hold or Steps) and speed are under Game > Speed and rewind, where Rewind is turned on. {full}In menus a controller's A chooses and B goes back.")),
        ];
        if let Some([.., controls]) = &self.facts.game.menu_input {
            text.push(Block::Small(controls.clone()));
        }
        Page::new("All controls", vec![Row::back()]).says(text)
    }

    /// The game's buttons, and how to open the menu.
    pub(super) fn welcome(&self) -> Page {
        let game = &self.facts.game;
        let [mut table, app] = self.table();
        let with_keys = !self.pad_words();
        table.insert(0, [String::new(), "Keyboard".into(), "Controller".into()]);
        table.extend(app.into_iter().take(1));
        let both = format!("{} + {}", key("Select"), key("Start"));
        let opens = if with_keys { format!("{} (on a controller, {both} together) opens", key("Esc")) } else { format!("{both} together open") };
        let about = if game.buttons_help.is_empty() { String::new() } else { format!("{} ", game.buttons_help) };
        let wide = if self.has(When::Wide) { " Display > View sets how much of the map you see." } else { "" };
        let text = vec![
            Block::Words("The game's buttons:".into()),
            Block::Table(table, with_keys),
            Block::Words(format!("{about}{opens} the menu at any time: save states, display, sound, controls, and this page again under Advanced > Help.{wide}")),
        ];
        Page::new(&format!("{}: buttons", game.title), vec![Row::action(Do::Resume, "Back to the game", "")]).says(text)
    }

    pub(super) fn help(&self) -> Page {
        let device = &self.facts.device;
        let pad = self.pad_words();
        let both = format!("{} + {} together", key("Select"), key("Start"));
        let opens = if pad {
            format!("{both} open it and pause the game")
        } else {
            format!("{}, or {both} on a controller, opens it and pauses the game", key("Esc"))
        };
        let tabs = if pad { "L1 and R1".into() } else { format!("{} and {} (L1 and R1 on a controller)", key("PgUp"), key("PgDn")) };
        let back = if pad { "B".into() } else { format!("{} (B)", key("Esc")) };
        let bar = if self.facts.play.launched { "Quit app" } else { "Change game and Quit app" };
        let by_keys = if pad {
            String::new()
        } else {
            let k = |a| key(&self.key(a));
            format!("{} saves, {} loads and {} changes the slot ({}+{} goes back); on a controller, ", k("save"), k("load"), key("F7"), key("Shift"), key("F7"))
        };
        let button = self.button("fast");
        let fast = fast_forward(self.value("fastButton") == "steps", &self.key("fast"), pad.then_some(button.as_str()));
        let opening = if self.has(When::TitleReady) { ", and can skip the opening" } else { "" };
        let rewind = match (pad, self.button("rewind")) {
            (true, b) if b.is_empty() => "Turned on under Game > Speed and rewind. No button is set for it: pick one in Controls > Shortcuts.".into(),
            (pad, b) => {
                let own = if pad {
                    format!("{b} held")
                } else if b.is_empty() {
                    format!("{} held", key(&self.key("rewind")))
                } else {
                    format!("{} held (on a controller, {b})", key(&self.key("rewind")))
                };
                format!("Turned on under Game > Speed and rewind, {own} runs the game backwards; let go to play on from that moment.")
            }
        };
        let full = if pad { String::new() } else { format!(", and full screen ({})", key("F11")) };
        let picture = if self.has(When::Wide) {
            format!("Display > View: Fill shows more of the map around you, and Original is the console's own image. Zoom sets how big each game pixel is, so a lower Zoom shows more. Display also has the pixel shape, filters and screen effects such as scanlines{full}.")
        } else {
            format!("The game is shown as the console drew it, as big as the window allows. Display has the scaling, the pixel shape, filters and screen effects such as scanlines{full}.")
        };
        let mut text = vec![
            Block::Words(format!("{} {opens}. It has four tabs: Game, Display, Controls and Advanced; {tabs} change the tab, and {back} goes back. The bottom bar has {bar}. A game's own options are at the end of a page, under its name.", strong("The menu."))),
            Block::Words(format!("{} The game's own saves work as on the console. Save states are extra: Game > Save state and Load state use the current slot (one of twelve), State slot changes it, and All states shows every slot. While playing, {by_keys}hold {} with {} to save, {} to load, or left and right to change the slot. Saving and loading happen at once. Undo under Game reverses the last one. Autosave also makes a save state every few minutes (All states > Autosave), and on the title screen the menu offers to continue from the latest.", strong("Saving."), key("Select"), key("R1"), key("L1"))),
            Block::Words(format!("{} Fast forward: {fast}. Game > Speed and rewind sets the mode (Hold or Steps), how fast it goes and the normal game speed{opening}.", strong("Speed."))),
            Block::Words(format!("{} {rewind}", strong("Rewind."))),
            Block::Words(format!("{} {picture}", strong("Picture."))),
        ];
        if self.has(When::Panels) {
            let f9 = if pad { "" } else { " or F9" };
            let mut panels = format!("Maps, status and more, filled in as you play from what you have seen. On one screen, both triggers together (L2 + R2){f9} open them over the game; Display > Single screen sets their shortcuts and whether the game pauses meanwhile.");
            if device.android {
                panels += " On a device with two screens they are on the second one.";
            }
            if crate::layouts::Layout::offered(device.shape, self.screen.0, self.screen.1).len() > 1 {
                let shows = if pad { String::new() } else { format!(" ({} shows or hides it)", self.key("companion")) };
                let window = if device.windows { "; Display > Second screen > Panels > In its own window gives them a window" } else { "" };
                panels += &format!(" Display > Layout puts them in a column beside the game{shows}{window}.");
            }
            text.push(Block::Words(format!("{} {panels}", strong("Panels."))));
        }
        if device.touch {
            text.push(Block::Words(format!("{} Controls > Touch buttons shows or hides the on-screen pad and menu button. Auto keeps them hidden on Retroid Pocket Flip 2 and Duo; panels and name boxes still take taps.", strong("Touch."))));
        }
        let rows = vec![
            Row::open(PageId::Controls, "Controls", "Remap keys and buttons, or see them all."),
            Row::open(PageId::Welcome, "The game's buttons", ""),
            Row::back(),
        ];
        Page::new("Help", rows).says(text)
    }
}
