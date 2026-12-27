// SPDX-License-Identifier: GPL-3.0-only
//! Which page is shown: the one the game calls for, or the one the player went to.

/// How a page is reached.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Kind {
    /// By the arrows, by a swipe, and in the list of all pages.
    Page,
    /// Only from another page.
    Detail,
    /// In the list only, to look something up.
    Reference,
    /// In the player's own part of the list: saves, Tweaks and the like. The game never takes it away. By the arrows
    /// too when it stands in `Nav::included`, or when there is no `Page`.
    Player,
}

/// A page that can be opened now.
#[derive(Clone, Debug, PartialEq)]
pub struct Entry {
    pub id: &'static str,
    /// Its name in the list.
    pub title: String,
    /// Its name while it is shown, if that is another.
    pub label: Option<String>,
    pub kind: Kind,
}

impl Entry {
    pub fn new(id: &'static str, title: &str) -> Entry {
        Entry { id, title: title.to_string(), label: None, kind: Kind::Page }
    }

    pub fn label(self, label: Option<String>) -> Entry {
        Entry { label, ..self }
    }

    pub fn kind(self, kind: Kind) -> Entry {
        Entry { kind, ..self }
    }
}

/// The page the game calls for. When the page or the scene is another than before it comes up at once, unless the
/// player is choosing; otherwise only when they have left the pages alone for a while.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Wanted {
    pub page: &'static str,
    /// What the page is about, for a page that shows several things: a shop, a battle. Else empty.
    pub scene: &'static str,
}

/// Seconds that a page stays which the player went to.
const HOLD: f64 = 60.0;

#[derive(Debug)]
pub struct Nav {
    entries: Vec<Entry>,
    /// Shown to begin with and when the one shown is gone; the first of all where this is not there.
    first: &'static str,
    shown: &'static str,
    /// Where `back` goes to, from a page the arrows do not reach.
    from: Option<&'static str>,
    pub list: bool,
    /// The pages of `Kind::Player` that the arrows go through too.
    pub included: Vec<&'static str>,
    touched: f64,
    wanted: Option<Wanted>,
}

impl Default for Nav {
    fn default() -> Nav {
        Nav {
            entries: Vec::new(),
            first: "",
            shown: "",
            from: None,
            list: false,
            included: Vec::new(),
            touched: f64::NEG_INFINITY,
            wanted: None,
        }
    }
}

impl Nav {
    /// Begins with the page the player last went to, else with `first`.
    pub fn start(&mut self, page: &str, first: &'static str, entries: Vec<Entry>) {
        self.first = first;
        let of = |id: &str| entries.iter().find(|e| e.id == id && e.kind == Kind::Page);
        let found = of(page).or_else(|| of(first));
        self.shown = found.map_or("", |e| e.id);
        self.entries = entries;
    }

    pub fn shown(&self) -> &'static str {
        self.shown
    }

    pub fn entries(&self) -> &[Entry] {
        &self.entries
    }

    pub fn entry(&self, id: &str) -> Option<&Entry> {
        self.entries.iter().find(|e| e.id == id)
    }

    fn kind(&self) -> Kind {
        self.entry(self.shown).map_or(Kind::Page, |e| e.kind)
    }

    /// Whether the arrows go through this page.
    fn on_the_way(&self, entry: &Entry) -> bool {
        match entry.kind {
            Kind::Page => true,
            Kind::Player => self.included.contains(&entry.id) || self.entries.iter().all(|e| e.kind != Kind::Page),
            Kind::Detail | Kind::Reference => false,
        }
    }

    fn shown_on_the_way(&self) -> bool {
        self.entry(self.shown).is_none_or(|e| self.on_the_way(e))
    }

    /// The pages in the list, those of the game and those of the player.
    pub fn listed(&self) -> [Vec<&Entry>; 2] {
        let of = |kinds: &[Kind]| kinds.iter().flat_map(|&k| self.entries.iter().filter(move |e| e.kind == k)).collect();
        [of(&[Kind::Page, Kind::Reference]), of(&[Kind::Player])]
    }

    /// Whether the bottom row is needed.
    pub fn row(&self) -> bool {
        self.entries.len() > 1
    }

    /// Whether the arrows lead anywhere.
    pub fn arrows(&self) -> bool {
        self.shown_on_the_way() && self.entries.iter().filter(|e| self.on_the_way(e)).count() > 1
    }

    /// Whether the middle of the row leads back, not to the list.
    pub fn returns(&self) -> bool {
        self.from.is_some() && !self.shown_on_the_way()
    }

    /// Takes the pages there are now, and the one the game calls for.
    pub fn update(&mut self, entries: Vec<Entry>, wanted: Option<Wanted>, now: f64) {
        let there = |id: &str| entries.iter().any(|e| e.id == id);
        let first = if there(self.first) { self.first } else { entries.first().map_or("", |e| e.id) };
        self.from = self.from.filter(|id| there(id));
        if !there(self.shown) {
            self.shown = self.from.take().unwrap_or(first);
        }
        self.entries = entries;
        let Some(want) = wanted else { return };
        let new = self.wanted.replace(want) != Some(want);
        let busy = self.list || self.kind() == Kind::Player;
        if want.page != self.shown && !busy && (new || now - self.touched >= HOLD) && self.entry(want.page).is_some() {
            (self.shown, self.from) = (want.page, None);
        }
    }

    /// The player used a page: it is held from now on.
    pub fn touch(&mut self, now: f64) {
        self.touched = now;
    }

    /// Goes to a page; false when there is none of that name.
    pub fn open(&mut self, page: &str, now: f64) -> bool {
        let Some(entry) = self.entry(page) else { return false };
        let (id, kind) = (entry.id, entry.kind);
        self.touch(now);
        self.list = false;
        if kind == Kind::Page {
            self.from = None;
        } else if id != self.shown {
            // From one such page to another, back still leads to where the player came from.
            self.from = if self.shown_on_the_way() { Some(self.shown) } else { self.from.or(Some(self.shown)) }.filter(|f| *f != id);
        }
        self.shown = id;
        true
    }

    /// To the next page at 1 or the one before at -1, round from the last to the first.
    pub fn step(&mut self, by: isize, now: f64) {
        if self.list || !self.arrows() {
            return;
        }
        let pages: Vec<_> = self.entries.iter().filter(|e| self.on_the_way(e)).map(|e| e.id).collect();
        let at = pages.iter().position(|id| *id == self.shown).unwrap_or(0) as isize;
        self.open(pages[(at + by).rem_euclid(pages.len() as isize) as usize], now);
    }

    /// Closes the list or goes back to where the player came from; false when there is nothing to go back to.
    pub fn back(&mut self, now: f64) -> bool {
        if std::mem::take(&mut self.list) {
            return true;
        }
        let from = self.from.filter(|_| self.returns());
        from.is_some_and(|page| self.open(page, now))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn entries() -> Vec<Entry> {
        let of = |id, kind| Entry::new(id, id).kind(kind);
        vec![of("map", Kind::Page), of("party", Kind::Page), of("bag", Kind::Detail), of("saves", Kind::Player)]
    }

    #[test]
    fn the_game_calls_and_the_player_goes() {
        let mut nav = Nav::default();
        let call = |scene| Some(Wanted { page: "map", scene });
        nav.start("party", "", entries());
        nav.update(entries(), None, 0.0);
        assert_eq!(nav.shown(), "party");
        nav.update(entries(), call("walk"), 1.0);
        assert_eq!(nav.shown(), "map");
        // The player's own page stays for a minute, but a fight brings the map's page at once.
        nav.step(-1, 2.0);
        nav.update(entries(), call("walk"), 61.0);
        assert_eq!(nav.shown(), "party");
        nav.update(entries(), call("fight"), 61.5);
        assert_eq!(nav.shown(), "map");
        nav.step(1, 62.0);
        nav.update(entries(), call("fight"), 122.0);
        assert_eq!(nav.shown(), "map");
        // From party to the bag and back.
        nav.step(1, 130.0);
        assert!(nav.open("bag", 130.0) && nav.returns() && !nav.arrows());
        assert!(nav.back(131.0) && nav.shown() == "party" && !nav.back(131.0));
        // Saves are never taken away.
        nav.open("saves", 140.0);
        nav.update(entries(), call("walk"), 900.0);
        assert_eq!(nav.shown(), "saves");
        // A page that is no longer there.
        nav.open("bag", 901.0);
        nav.update(entries().into_iter().filter(|e| e.id != "bag").collect(), None, 902.0);
        assert_eq!(nav.shown(), "party");
        // The arrows come by the saves once the player wants that, and in a game that has nothing else.
        nav.step(1, 903.0);
        assert_eq!(nav.shown(), "map");
        nav.included = vec!["saves"];
        nav.step(-1, 904.0);
        assert!(nav.shown() == "saves" && nav.arrows() && !nav.returns());
        nav.included.clear();
        assert!(!nav.arrows() && nav.returns());
        let own = |id| Entry::new(id, id).kind(Kind::Player);
        nav.update(vec![own("saves"), own("tweaks")], None, 905.0);
        nav.step(1, 906.0);
        assert!(nav.shown() == "tweaks" && nav.arrows() && !nav.returns());
    }
}
