// SPDX-License-Identifier: GPL-3.0-only
//! What to do next, as the game's own Talk command knows it, and the jobs of the Hunters' Guild.

use super::ram::{bag, story_flag, MAP};
use crate::pages::tables::{GOALS, JOB};
use mdpages::{say, Bytes};

/// The Talk command's table: a story flag and the entry that is said while it is set; the first that fits.
const TALK_CODE: [u8; 10] = [0x0c, 0x50, 0xff, 0xff, 0x67, 0x18, 0x10, 0x10, 0x4e, 0xb9];
/// The Anger Tower has no entry in it, only a flag for when it is done.
const ANGER_TOWER: i32 = 0xfe;
const ANGER_TOWER_DONE: i32 = 0xe7;
const ANGER_TOWER_GOAL: usize = 50;
/// The last goal all ways through the game share.
const LAST_SHARED: usize = 44;

/// Where the table is, found by the code that reads it.
pub fn talk_table(rom: &[u8]) -> Option<usize> {
    let code = |at: &usize| rom[*at..].starts_with(&TALK_CODE) && rom.u16(at - 6) == 0x41f9;
    let at = (6..rom.len().checked_sub(TALK_CODE.len())?).step_by(2).find(code)?;
    Some(rom.address(at - 4)).filter(|table| table + 2 <= rom.len())
}

/// The number of the goal, for `GOALS`.
pub fn goal(rom: &[u8], ram: &[u8], table: usize) -> usize {
    if ram.u16(MAP) == ANGER_TOWER && !story_flag(ram, ANGER_TOWER_DONE) {
        return ANGER_TOWER_GOAL;
    }
    let entries = rom[table..].chunks_exact(2).take_while(|e| e != &[0xff, 0xff]);
    entries.into_iter().find(|e| story_flag(ram, e[0].into())).map_or(0, |e| e[1].into())
}

/// The two goals before it, the latest first.
pub fn goals_before(goal: usize) -> Vec<&'static str> {
    if goal == ANGER_TOWER_GOAL {
        return Vec::new();
    }
    let last = goal.min(LAST_SHARED + 1);
    GOALS[..last.min(GOALS.len())].iter().rev().take(2).copied().collect()
}

/// Eight bytes of flags for each job, then what each pays in thousands.
const JOBS: usize = 0x71d74;
const REWARDS: usize = 0x71db4;

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum State {
    Later,
    Open,
    Taken,
    Paid,
    Gone,
}

impl say::Say for State {
    fn say(&self, at: &str, out: &mut String) {
        ["later", "open", "taken", "paid", "gone"][*self as usize].say(at, out);
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Quest {
    pub name: &'static str,
    pub state: State,
    pub next: &'static str,
    pub reward: i32,
}
say::fields!(Quest { name, state, next, reward });

/// A job the player has taken, with no more than they know of it.
#[derive(Clone, Debug, PartialEq)]
pub struct Note {
    pub name: &'static str,
    pub status: &'static str,
}
say::fields!(Note { name, status });

pub fn journal(rom: &[u8], ram: &[u8]) -> Vec<Note> {
    let status = |i: usize| {
        let flag = |n: usize| story_flag(ram, rom.u8(JOBS + i * 8 + n));
        if flag(2) {
            Some("Finished")
        } else if flag(1) {
            Some("Ready to report")
        } else {
            (flag(0) && !flag(7)).then_some("In progress")
        }
    };
    let mut all: Vec<Note> = JOB.iter().enumerate().filter_map(|(i, job)| Some(Note { name: job.name, status: status(i)? })).collect();
    all.sort_by_key(|n| n.status == "Finished");
    all
}

pub fn quests(rom: &[u8], ram: &[u8]) -> Vec<Quest> {
    const REPORT: &str = "Go back to the Hunters' Guild in Aiedo to finish the job.";
    let quest = |(i, job): (usize, &crate::pages::tables::Job)| {
        let flag = |n: usize| story_flag(ram, rom.u8(JOBS + i * 8 + n));
        let has = |item: i32| bag(ram).contains(&(item as u8));
        let step = || job.steps.iter().find(|s| !story_flag(ram, s.flag) && !s.item.is_some_and(has));
        let (state, next) = if flag(2) {
            (State::Paid, "Done.")
        } else if flag(1) {
            (State::Taken, REPORT)
        } else if flag(7) {
            (State::Gone, "No longer offered.")
        } else if flag(0) {
            (State::Taken, step().map_or(REPORT, |s| s.text))
        } else if flag(6) {
            (State::Open, "Take it at the Hunters' Guild in Aiedo.")
        } else {
            (State::Later, job.opens)
        };
        Quest { name: job.name, state, next, reward: rom.u8(REWARDS + i) * 1000 }
    };
    JOB.iter().enumerate().map(quest).collect()
}
