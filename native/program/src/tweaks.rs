// SPDX-License-Identifier: GPL-3.0-only
//! Tweaks: optional changes to the original game, each off by default. Their definitions are in `facts`.

use crate::settings::{tweak_kept_as, GameTraits, Settings};
pub use facts::{Choice, Suggest, Tweak};

/// Reading and storing the player's choice for a Tweak.
pub trait Choosing {
    /// The values with their labels, "off" first.
    fn choices(&self) -> Vec<(&'static str, &'static str)>;
    /// The chosen value; "off" if the stored one is not among the choices.
    fn value(&self, settings: &Settings, game: &GameTraits) -> &'static str;
    fn set(&self, value: &str, settings: &mut Settings, game: &GameTraits);
    /// The first choice with this value, whose words hold for all with it; `None` for "off".
    fn choice(&self, value: &str) -> Option<&'static Choice>;
}

impl Choosing for Tweak {
    fn choices(&self) -> Vec<(&'static str, &'static str)> {
        let mut all = vec![("off", self.normal)];
        for c in self.choices {
            if all.iter().all(|(value, _)| *value != c.value) {
                all.push((c.value, c.label));
            }
        }
        all
    }

    fn value(&self, settings: &Settings, game: &GameTraits) -> &'static str {
        let kept = settings.raw(&tweak_kept_as(self.id, game));
        kept.and_then(|kept| self.choice(kept)).map_or("off", |c| c.value)
    }

    fn set(&self, value: &str, settings: &mut Settings, game: &GameTraits) {
        if value == "off" || self.choice(value).is_some() {
            settings.set_raw(&tweak_kept_as(self.id, game), Some(value));
        }
    }

    fn choice(&self, value: &str) -> Option<&'static Choice> {
        self.choices.iter().find(|c| c.value == value)
    }
}

/// Shown for a Tweak that does not fit this copy of the game. Its row is greyed and it is off, whatever is stored.
pub const REFUSED: &str = "Not available for this version of the game.";
pub const NONE_YET: &str = "This game has no Tweaks yet.";
pub const ABOUT: &str = "These change the original game. They are off by default.";

/// The Tweaks that are on, each with its choice. `refused` holds the ids of those that do not fit this copy.
pub fn on(tweaks: &'static [Tweak], settings: &Settings, game: &GameTraits, refused: &[&str]) -> Vec<(&'static Tweak, &'static Choice)> {
    let fit = tweaks.iter().filter(|t| !refused.contains(&t.id));
    fit.filter_map(|t| Some((t, t.choice(t.value(settings, game))?))).collect()
}

/// The question to ask when the player leaves a row whose value is no longer `arrived`: its title, and the Tweak and
/// value to set on yes.
pub fn question(tweaks: &'static [Tweak], left: &Tweak, arrived: &str, settings: &Settings, game: &GameTraits) -> Option<(String, &'static Tweak, &'static str)> {
    let value = left.value(settings, game);
    if value == arrived {
        return None;
    }
    let suggest = left.choice(value)?.suggest.as_ref()?;
    let other = tweaks.iter().find(|t| t.id == suggest.rule)?;
    if other.value(settings, game) == suggest.value {
        return None;
    }
    let label = other.choice(suggest.value).map_or(other.normal, |c| c.label);
    Some((format!("Also set {} to {label}? (recommended)", other.label), other, suggest.value))
}
