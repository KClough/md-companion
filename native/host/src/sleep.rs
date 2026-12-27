// SPDX-License-Identifier: GPL-3.0-only
//! How long the app keeps the screens on. After that the device's own timeout runs, which the app can neither read nor
//! change. Times are milliseconds of one clock.

const MINUTE: u64 = 60_000;

#[derive(Clone, Copy, PartialEq, Eq, Debug, Default)]
pub enum Choice {
    /// Ten minutes without input while a game runs, otherwise the device's setting.
    #[default]
    Auto,
    Device,
    Never,
    Minutes(u32),
}

#[derive(Default)]
pub struct Rule {
    pub choice: Choice,
    pub playing: bool,
    /// The time of the player's last input.
    pub last: u64,
}

impl Rule {
    /// How much longer to keep the screens on, 0 for not at all; `None` for no limit.
    pub fn left(&self, now: u64) -> Option<u64> {
        let whole = match self.choice {
            Choice::Never => return None,
            Choice::Auto if self.playing => 10 * MINUTE,
            Choice::Auto | Choice::Device => 0,
            Choice::Minutes(minutes) => minutes as u64 * MINUTE,
        };
        Some(whole.saturating_sub(now.saturating_sub(self.last)))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn how_long() {
        let mut rule = Rule { last: 1000, ..Rule::default() };
        assert_eq!(rule.left(2000), Some(0));
        rule.playing = true;
        assert_eq!(rule.left(2000), Some(599_000));
        assert_eq!(rule.left(700_000), Some(0));
        rule.choice = Choice::Never;
        assert_eq!(rule.left(700_000), None);
        rule.choice = Choice::Minutes(1);
        assert_eq!(rule.left(31_000), Some(30_000));
    }
}
