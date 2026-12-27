// SPDX-License-Identifier: GPL-3.0-only
//! The events since the start, for the test report and for the lines of the log: kept in memory only, until the
//! player saves the report. It holds nothing of the game's data or saves, and of a path only the file's name.

use crate::clock;
use mdhost::words::without_folders;
use mdmenus::Local;
use std::collections::VecDeque;
use std::fmt::Write;
use std::time::{Duration, Instant};

const MOST_EVENTS: usize = 200;
const MOST_KINDS: usize = 40;
/// The last of them, for every mix that has no row of its own.
const OTHERS: &str = "all others";
/// Marks that keep the seconds before them; later ones are only events.
const MOST_MARKS: usize = 10;
/// Seconds kept with a mark, because a player presses it a moment after the fault.
const BEFORE: usize = 15;
const LOG: usize = 100;
/// The whole report, in bytes.
const MOST: usize = 32 * 1024;
const LONGEST_LINE: usize = 300;

/// What was counted while the game ran for a second.
#[derive(Clone, Copy, Default)]
pub struct Second {
    pub length: Duration,
    pub frames: u32,
    /// New pictures of the game.
    pub pictures: u32,
    pub spent: Duration,
    /// The slowest frame, and the longest time from one to the next.
    pub worst: Duration,
    pub gap: Duration,
}

/// Measures the frame rate and the time per frame, second by second.
pub struct Rate {
    since: Instant,
    /// When the previous frame began; none after the game stood still.
    pub last: Option<Instant>,
    now: Second,
}

impl Rate {
    pub fn new() -> Rate {
        Rate { since: Instant::now(), last: None, now: Second::default() }
    }

    pub fn frame(&mut self, begun: Instant, new: bool) {
        match self.last.replace(begun) {
            Some(last) => self.now.gap = self.now.gap.max(begun - last),
            None => *self = Rate { since: begun, last: Some(begun), now: Second::default() },
        }
        let spent = begun.elapsed();
        self.now.frames += 1;
        self.now.pictures += u32::from(new);
        self.now.spent += spent;
        self.now.worst = self.now.worst.max(spent);
    }

    /// Returns the measurements of a second once it is over.
    pub fn second(&mut self) -> Option<Second> {
        self.now.length = self.since.elapsed();
        if self.now.length < Duration::from_secs(1) {
            return None;
        }
        self.since = Instant::now();
        Some(std::mem::take(&mut self.now))
    }
}

/// All seconds with the same game, view and zoom.
struct Kind {
    name: String,
    seconds: u32,
    slowest: f64,
    all: Second,
}

struct Mark {
    title: String,
    settings: String,
    before: Vec<String>,
}

pub struct Record {
    begun: Instant,
    events: VecDeque<String>,
    dropped: usize,
    kinds: Vec<Kind>,
    last: VecDeque<String>,
    marks: Vec<Mark>,
    marked: u32,
    log: VecDeque<String>,
    /// Counts the lines of the log.
    pub lines: u64,
}

fn ms(time: Duration) -> f64 {
    time.as_secs_f64() * 1000.0
}

impl Second {
    fn rate(&self) -> f64 {
        f64::from(self.frames) / self.length.as_secs_f64().max(0.001)
    }

    /// Milliseconds a frame took.
    fn each(&self) -> f64 {
        ms(self.spent) / f64::from(self.frames.max(1))
    }

    /// The line Frame rate shows, with the picture's size.
    pub fn words(&self, (width, height): (usize, usize)) -> String {
        let pictures = f64::from(self.pictures) / self.length.as_secs_f64().max(0.001);
        format!("{:.1} frames a second, {pictures:.1} new pictures, {:.2} ms a frame, {width} x {height}", self.rate(), self.each())
    }

    fn add(&mut self, other: &Second) {
        self.length += other.length;
        self.frames += other.frames;
        self.pictures += other.pictures;
        self.spent += other.spent;
        self.worst = self.worst.max(other.worst);
        self.gap = self.gap.max(other.gap);
    }
}

fn line(text: &str) -> String {
    let text = without_folders(&text.split_whitespace().collect::<Vec<_>>().join(" "));
    match text.char_indices().nth(LONGEST_LINE) {
        Some((at, _)) => format!("{}…", &text[..at]),
        None => text,
    }
}

impl Record {
    pub fn new() -> Record {
        Record {
            begun: Instant::now(),
            events: VecDeque::new(),
            dropped: 0,
            kinds: Vec::new(),
            last: VecDeque::new(),
            marks: Vec::new(),
            marked: 0,
            log: VecDeque::new(),
            lines: 0,
        }
    }

    pub fn marked(&self) -> u32 {
        self.marked
    }

    /// A line for the log alone, such as a press.
    pub fn log(&mut self, text: &str) {
        self.log.push_back(format!("+{:.1}s {}", self.begun.elapsed().as_secs_f64(), line(text)));
        self.log.drain(..self.log.len().saturating_sub(LOG));
        self.lines += 1;
    }

    pub fn log_end(&self, count: usize) -> Vec<String> {
        self.log.iter().skip(self.log.len().saturating_sub(count)).cloned().collect()
    }

    pub fn event(&mut self, text: &str) {
        self.log(text);
        self.events.extend(self.log.back().cloned());
        if self.events.len() > MOST_EVENTS {
            self.events.pop_front();
            self.dropped += 1;
        }
    }

    pub fn second(&mut self, frame: u32, kind: &str, second: &Second) {
        let (rate, gap, worst) = (second.rate(), ms(second.gap), ms(second.worst));
        self.last.push_back(format!(
            "f{frame} {rate:.0} fps, {} new pictures, longest gap {gap:.0} ms, mean {:.2} ms, worst {worst:.2} ms | {kind}",
            second.pictures,
            second.each(),
        ));
        self.last.drain(..self.last.len().saturating_sub(BEFORE));
        let name = line(kind);
        let at = self.kinds.iter().position(|k| k.name == name).unwrap_or_else(|| {
            if self.kinds.len() < MOST_KINDS {
                let name = if self.kinds.len() + 1 < MOST_KINDS { name } else { OTHERS.into() };
                self.kinds.push(Kind { name, seconds: 0, slowest: f64::MAX, all: Second::default() });
            }
            self.kinds.len() - 1
        });
        let kind = &mut self.kinds[at];
        kind.seconds += 1;
        kind.slowest = kind.slowest.min(rate);
        kind.all.add(second);
    }

    /// "Mark this moment": the seconds before it, with the settings in force. Returns its number.
    pub fn mark(&mut self, frame: u32, settings: &str) -> u32 {
        self.marked += 1;
        let title = format!("MARK {}", self.marked);
        let kept = self.marks.len() < MOST_MARKS;
        self.event(&format!("{title} at frame {frame}{}", if kept { "" } else { " (without its seconds: there are enough)" }));
        if kept {
            let title = format!("{title} +{:.1}s frame {frame}", self.begun.elapsed().as_secs_f64());
            self.marks.push(Mark { title, settings: line(settings), before: self.last.iter().cloned().collect() });
        }
        self.marked
    }

    /// The report. `about` is its head: a name and a value each.
    pub fn text(&self, about: &[(&str, String)], saved: &str) -> String {
        let (mut events, mut log) = (self.events.len(), self.log.len());
        loop {
            let mut out = self.compose(about, saved, events, log);
            if out.len() <= MOST {
                return out;
            }
            match (log, events) {
                (0, 0) => {
                    let end = (0..=MOST - 40).rev().find(|at| out.is_char_boundary(*at)).unwrap_or(0);
                    out.truncate(end);
                    return out + "\n[the report was cut here]\n";
                }
                (0, _) => events = events.saturating_sub(20),
                _ => log = log.saturating_sub(20),
            }
        }
    }

    fn compose(&self, about: &[(&str, String)], saved: &str, events: usize, log: usize) -> String {
        let mut out = format!("MD COMPANION TEST REPORT\nSaved: {saved}\nCovers: {} s since the app started\n\n== Setup\n", self.begun.elapsed().as_secs());
        for (name, value) in about {
            let _ = writeln!(out, "{name}: {}", line(value));
        }
        out += "\n== Speed by setting (only while the game ran)\n";
        out += "seconds | fps mean / slowest second | new pictures a second | ms a frame | slowest frame ms | longest gap ms | game, view, zoom, picture\n";
        for Kind { name, seconds, slowest, all } in &self.kinds {
            let pictures = f64::from(all.pictures) / all.length.as_secs_f64().max(0.001);
            let (each, worst, gap) = (all.each(), ms(all.worst), ms(all.gap));
            let _ = writeln!(out, "{seconds} | {:.1} / {slowest:.1} | {pictures:.1} | {each:.2} | {worst:.1} | {gap:.0} | {name}", all.rate());
        }
        let _ = writeln!(out, "\n== Marks ({} made)", self.marked);
        for mark in &self.marks {
            let _ = writeln!(out, "{}\n  settings: {}\n  the {} seconds before it, oldest first:", mark.title, mark.settings, mark.before.len());
            mark.before.iter().for_each(|second| out += &format!("  {second}\n"));
        }
        let dropped = self.dropped + self.events.len() - events;
        let _ = writeln!(out, "\n== Events ({events}{})", if dropped > 0 { format!(", {dropped} older ones left out") } else { String::new() });
        self.events.iter().skip(self.events.len() - events).for_each(|event| out += &format!("{event}\n"));
        let _ = writeln!(out, "\n== Log (last {log} lines)");
        self.log.iter().skip(self.log.len() - log).for_each(|line| out += &format!("{line}\n"));
        out
    }
}

/// "md-companion-report-20261225-1430.txt"
pub fn file_name(now: u64) -> String {
    let Local { year, month, day, hour, minute } = clock::local(now);
    format!("md-companion-report-{year:04}{month:02}{day:02}-{hour:02}{minute:02}.txt")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_report_stays_short() {
        let mut record = Record::new();
        for n in 0..300 {
            record.event(&format!("event {n} {}", "x".repeat(200)));
            record.second(n, "Game | fill | 4x", &Second { length: Duration::from_secs(1), frames: 60, ..Second::default() });
        }
        for _ in 0..12 {
            record.mark(300, "view fill");
        }
        let text = record.text(&[("App", "0".into())], "now");
        assert!(text.len() <= MOST && text.contains("MARK 12 at frame 300") && text.contains("300 | 60.0 / 60.0"));
        assert_eq!(text.matches("the 15 seconds before it").count(), MOST_MARKS);
    }

    #[test]
    fn a_setting_without_a_row_is_not_counted_as_another() {
        let mut record = Record::new();
        for n in 0..45 {
            record.second(n, &format!("Game | fill | {n}x"), &Second { length: Duration::from_secs(1), frames: 60, ..Second::default() });
        }
        let rows: Vec<_> = record.kinds.iter().map(|kind| (kind.name.as_str(), kind.seconds)).collect();
        assert_eq!((rows.len(), rows[38], rows[39]), (40, ("Game | fill | 38x", 1), (OTHERS, 6)));
    }
}
