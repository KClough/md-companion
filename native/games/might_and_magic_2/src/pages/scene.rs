// SPDX-License-Identifier: GPL-3.0-only
//! Chooses the page that suits what the party is doing. When the scene changes, its page is requested until it has
//! been shown once: walking, Map; a fight whose foes may be shown, Fight; at a town's service, Notes; at a rest,
//! Party; a choice, Before and after. After a fight or a choice the page the player had before comes back, if they
//! are still on the one that came up. Between changes nothing is requested, so a page the player went to stays.

use mdpages::Wanted;
use std::cell::Cell;

#[derive(Default)]
pub struct Scenes {
    scene: &'static str,
    /// The page requested, until it was shown.
    pending: Cell<Option<&'static str>>,
    /// The page shown before a fight or a choice replaced it.
    back: Option<&'static str>,
    /// Whether a fight or a choice replaced the page.
    moved: bool,
}

/// The page for each scene, as `Companion::scene` names it.
fn page_of(scene: &str) -> Option<&'static str> {
    match scene {
        "walking" => Some("map"),
        "town" => Some("place"),
        "battle" => Some("fight"),
        "rest" => Some("party"),
        "choosing" => Some("compare"),
        _ => None,
    }
}

impl Scenes {
    /// The page newly requested, if any. `fight_shown`: the Fight page has something to show of the foes.
    pub fn follow(&mut self, scene: &'static str, fight_shown: bool, shown: &'static str) -> Option<&'static str> {
        if scene == self.scene {
            return None;
        }
        let was = std::mem::replace(&mut self.scene, scene);
        let visit = |scene| page_of(scene).filter(|page| matches!(*page, "fight" | "compare"));
        let pending = if let Some(page) = visit(scene) {
            self.moved = page == "compare" || fight_shown;
            self.back = Some(shown).filter(|s| self.moved && *s != page);
            self.moved.then_some(page)
        } else if let Some(page) = visit(was) {
            let returns = std::mem::take(&mut self.moved) && shown == page;
            self.back.take().or(page_of(scene)).filter(|_| returns)
        } else {
            page_of(scene)
        };
        self.pending.replace(pending);
        pending
    }

    pub fn shown(&self, page: &str) {
        if self.pending.get() == Some(page) {
            self.pending.set(None);
        }
    }

    pub fn wanted(&self) -> Option<Wanted> {
        self.pending.get().map(|page| Wanted { page, scene: self.scene })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_fight_and_a_choice_give_the_page_back() {
        let mut s = Scenes::default();
        assert_eq!(s.follow("walking", false, ""), Some("map"));
        s.shown("map");
        assert!(s.wanted().is_none());
        // The player went to World; the fight comes up, and World is back after it.
        assert_eq!(s.follow("battle", true, "world"), Some("fight"));
        s.shown("fight");
        assert_eq!(s.follow("walking", false, "fight"), Some("world"));
        // The Fight page has nothing to show of the foes: the page stays.
        assert_eq!(s.follow("battle", false, "world"), None);
        assert_eq!(s.follow("walking", false, "world"), None);
        // The player went to another page during a choice.
        assert_eq!(s.follow("choosing", false, "place"), Some("compare"));
        assert_eq!(s.follow("town", false, "party"), None);
        assert_eq!(s.follow("rest", false, "party"), Some("party"));
    }
}
