// SPDX-License-Identifier: GPL-3.0-only
//! The Display pages: view, screens and panels, the picture, then the game's own rows.

use super::{View, OFF_ON};
use crate::facts::Program;
use crate::layouts::{fill, Fill, Layout, CYCLE, PLACES};
use crate::rows::{under_game, Block, Do, Page, PageId, Row, RowId};
use mdprogram::settings::{LayoutKeys, When};

/// What the two places show.
pub fn fills_of(program: &dyn Program) -> [Option<Fill>; 2] {
    let facts = program.facts();
    let keys = LayoutKeys::of(&facts.game.traits.id, facts.device.shape);
    let kept = program.settings().raw(&keys.places).unwrap_or("");
    let mut chosen = kept.split(',');
    let chosen = [chosen.next().unwrap_or(""), chosen.next().unwrap_or("")];
    let panels: Vec<&str> = facts.game.panels.iter().map(|(id, _)| id.as_str()).collect();
    fill(&panels, facts.game.quick_panel.as_deref(), chosen)
}

impl View<'_> {
    pub(super) fn display(&self) -> Page {
        let game = &self.facts.game;
        let mut rows: Vec<Row> = ["view", "zoom", "hudZoom"].into_iter().filter_map(|key| self.setting_if(key)).collect();
        if let Some(first) = rows.first_mut() {
            first.group = Some("How much you see".into());
        }
        let no_panels = self.second_screen().rows.is_empty();
        let mut second = Row::open(PageId::SecondScreen, "Second screen", "This game's panels: where they go and how they look.")
            .with(if no_panels { "No panels yet" } else { "" })
            .greyed(no_panels);
        second.group = (!rows.is_empty()).then(|| "Screens and panels".into());
        rows.push(second);
        rows.push(Row::open(
            PageId::SingleScreen,
            "Single screen",
            "Choose panel shortcuts and whether opening panels over the game pauses play.",
        ));
        rows.extend(self.layout_row());
        let full = if self.pad_words() { "Use the whole screen." } else { "Use the whole screen. Also F11, Alt+Enter or a double click on the game." };
        let on = if self.facts.device.full_screen { "on" } else { "off" };
        let mut picture = Vec::new();
        if !self.without("fullScreen") {
            picture.push(Row::choice(RowId::FullScreen, "Full screen", &OFF_ON, on, full));
        }
        picture.extend(["scaling", "shape", "filter", "effect"].map(|key| self.setting(key)));
        picture[0].group = Some("Picture".into());
        rows.append(&mut picture);
        rows.push(self.setting("strength").greyed(self.value("effect") == "none"));
        rows.extend(["sprites", "evenScroll", "messages"].into_iter().filter_map(|key| self.setting_if(key)));
        let own = ["unexplored", "panelright", "worldZoom", "worldZoomLevel", "panels", "margin", "refreshRate", "screenSleep"];
        let wide = self.has(When::Wide);
        let own = own.into_iter().filter(|key| wide || matches!(*key, "margin" | "refreshRate" | "screenSleep"));
        let own = own.filter_map(|key| {
            let row = self.setting_if(key)?;
            Some(row.greyed(key == "worldZoomLevel" && self.value("worldZoom") != "on"))
        });
        rows.extend(under_game(own.collect(), &game.title));
        Page::new("Display", rows)
    }

    fn offered(&self) -> Vec<Layout> {
        Layout::offered(self.facts.device.shape, self.screen.0, self.screen.1)
    }

    /// The layout in effect: Game alone where the screen does not offer the one stored for the game. Also returns the stored
    /// value of a column that the screen does not offer but the Second screen page does.
    fn layout_now(&self, offered: &[Layout]) -> (Layout, Option<String>) {
        let kept = self.program.settings().layout(&self.facts.game.traits.id, self.facts.device.shape);
        let layout = Layout::of(kept);
        if offered.contains(&layout) {
            return (layout, None);
        }
        (Layout::Alone, (!self.without("beside")).then(|| kept.to_string()))
    }

    /// The Layout row; none when its page would have nothing to choose or to reset.
    fn layout_row(&self) -> Option<Row> {
        if !self.has(When::Panels) {
            return None;
        }
        let offered = self.offered();
        let (shown, beside) = self.layout_now(&offered);
        if offered.len() < 2 && beside.is_none() {
            return None;
        }
        let hint = "How this screen is shared: the game alone, or panels beside it.";
        Some(Row::open(PageId::Layout, "Layout", hint).with(if beside.is_some() { "Beside the game" } else { shown.name() }))
    }

    pub(super) fn single_screen(&self) -> Vec<Row> {
        let mut rows = vec![self.setting("overPause")];
        rows.extend(self.setting_if("overTabs").map(|mut row| {
            // "on" stands for a small button per panel, which not every game has.
            if let (false, crate::rows::Kind::Choice(choices, at)) = (self.facts.game.traits.squares, &mut row.kind) {
                choices.retain(|(value, _)| value != "on");
                *at = at.saturating_sub(1);
            }
            row
        }));
        rows
    }

    pub(super) fn second_screen(&self) -> Page {
        let device = &self.facts.device;
        let game = &self.facts.game;
        let panels = self.has(When::Panels);
        let third = self.offered().contains(&Layout::Third) && !self.without("beside");
        let mut places = vec![("hidden", "Hidden")];
        let mut hints = vec!["Hidden: the game only.".to_string()];
        if panels && !self.without("beside") {
            places.push(("beside", "Beside the game"));
            let key = if self.pad_words() { String::new() } else { format!(" ({} shows or hides it)", self.key("companion")) };
            hints.push(format!("Beside the game: a column of panels{key}."));
        }
        if panels && third {
            places.push(("third", "Wide column"));
            hints.push("Wide column: a third of the width, two panels stacked, the game a size smaller.".into());
        }
        if panels && device.windows {
            places.push(("window", "In its own window"));
            hints.push("In its own window: a separate window, for a second monitor; close it to bring them back.".into());
        }
        if device.android {
            places.push(("second", "On the second screen"));
            hints.push("On the second screen: panels, saves and Tweaks on the smaller screen; with one screen, the same as Hidden.".into());
        }
        let mut rows = Vec::new();
        if places.len() > 1 {
            let kept = self.program.settings().panels_place(&game.traits, device.shape, device.starting, device.android);
            let now = if places.iter().any(|(value, _)| *value == kept) { kept } else { "hidden".into() };
            rows.push(Row::choice(RowId::Panels, "Panels", &places, &now, &hints.join(" ")));
        }
        let own = |(n, own): (usize, &mdprogram::settings::OwnSetting)| {
            Row::choice(RowId::Own(n), &own.label, &own.choices, &self.program.settings().get_own(own), &own.hint)
        };
        let (themes, others): (Vec<_>, Vec<_>) = game.own.iter().enumerate().partition(|(_, s)| s.kept.ends_with(".panelStyle"));
        rows.extend(themes.into_iter().map(own));
        let mut others: Vec<Row> = others.into_iter().map(own).collect();
        if device.starting.second_display {
            others.extend(["tall", "tallGap", "tallSize"].into_iter().filter_map(|key| self.setting_if(key)));
        }
        rows.extend(under_game(others, &game.title));
        Page::new("Second screen", rows)
    }

    pub(super) fn layout(&self) -> Page {
        let game = &self.facts.game;
        let settings = self.program.settings();
        let keys = LayoutKeys::of(&game.traits.id, self.facts.device.shape);
        let offered = self.offered();
        let (shown, beside) = self.layout_now(&offered);
        let mut choices: Vec<(&str, &str)> = offered.iter().map(|l| (l.kept(), l.name())).collect();
        if let Some(kept) = &beside {
            choices.push((kept, "Beside the game"));
        }
        let f9 = if self.pad_words() { "" } else { " or F9" };
        let hint = format!("Game alone: panels open over the game (L2 + R2{f9}). A column: panels always on show beside the game. Only layouts that fit this screen are listed.");
        let mut rows = vec![Row::choice(RowId::Layout, "Layout", &choices, beside.as_deref().unwrap_or(shown.kept()), &hint)];
        if shown != Layout::Alone {
            let mut panels = game.panels.clone();
            panels.push((CYCLE.into(), "Cycling".into()));
            let mut first = true;
            for (n, fill) in fills_of(self.program).iter().enumerate() {
                let Some(fill) = fill else { continue };
                let hint = "Pick a panel to pin it here, or Cycling to show the rest in turn (L2 and R2 step them). Only one place can cycle.";
                let mut row = Row::choice(RowId::LayoutPlace(n), PLACES[n], &panels, fill.kept(), hint);
                row.group = std::mem::take(&mut first).then(|| "Places".into());
                rows.push(row);
            }
            let side = settings.raw(&keys.side).unwrap_or("right");
            let letters = settings.raw(&keys.letters).unwrap_or("normal");
            rows.push(Row::choice(
                RowId::LayoutSide,
                "Panels side",
                &[("right", "Right"), ("left", "Left")],
                side,
                "Which side of the screen the panels are on.",
            ));
            let sizes = [("small", "Small"), ("normal", "Normal"), ("large", "Large")];
            let hint = "Text size in the panels beside the game, for every game on this screen shape. Normal matches a handheld's second screen.";
            let letters = if sizes.iter().any(|(v, _)| *v == letters) { letters } else { "normal" };
            rows.push(Row::choice(RowId::LayoutLetters, "Panel text size", &sizes, letters, hint));
        }
        rows.push(Row::action(Do::ResetLayout, "Reset this game's layout", "Restore this game's default layout on this screen shape."));
        let text = format!("L2 and R2 (Panel left and right) step through the panels not pinned anywhere. L2 + R2{f9} opens any panel over the game.");
        Page::new("Layout", rows).says(vec![Block::Words(text)])
    }
}
