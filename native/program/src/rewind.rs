// SPDX-License-Identifier: GPL-3.0-only
//! A history of the console's states, for rewinding. Only the newest is stored whole. Each older one is stored as the XOR
//! difference from the one after it, without the unchanged words.

use std::collections::VecDeque;

/// Frames from one stored state to the next.
pub const EVERY: u32 = 2;
const MOST_BYTES: usize = 200 << 20;
const FRAMES_A_SECOND: f64 = 53_693_175.0 / 3420.0 / 262.0;

pub const IS_OFF: &str = "Rewind is off. Turn it on in Game > Speed and rewind.";

struct Older {
    /// Runs of changed words: the number of words to skip, the length of the run, then the XOR of each word. Or a whole state.
    delta: Vec<u32>,
    /// Set if `delta` is a whole state, because its size differs from the one after it: that size in bytes.
    whole: Option<usize>,
    frame: u32,
    tag: String,
}

#[derive(Default)]
pub struct Rewind {
    /// The most states held; 0 turns rewinding off.
    capacity: usize,
    head: Vec<u32>,
    size: usize,
    spare: Vec<u32>,
    frame: u32,
    tag: String,
    older: VecDeque<Older>,
    bytes: usize,
}

fn words(bytes: &[u8], out: &mut Vec<u32>) {
    out.clear();
    let (whole, rest) = bytes.as_chunks::<4>();
    out.extend(whole.iter().map(|w| u32::from_le_bytes(*w)));
    if !rest.is_empty() {
        let mut last = [0; 4];
        last[..rest.len()].copy_from_slice(rest);
        out.push(u32::from_le_bytes(last));
    }
}

fn difference(a: &[u32], b: &[u32]) -> Vec<u32> {
    let mut out = Vec::new();
    let mut i = 0;
    while let Some(skip) = a[i..].iter().zip(&b[i..]).position(|(a, b)| a != b) {
        let start = i + skip;
        i = start;
        let head = out.len();
        out.extend([skip as u32, 0]);
        // One unchanged word inside a run costs less than starting a new run; two end the run.
        while i < a.len() && (a[i] != b[i] || (i + 1 < a.len() && a[i + 1] != b[i + 1])) {
            out.push(a[i] ^ b[i]);
            i += 1;
        }
        out[head + 1] = (i - start) as u32;
    }
    out.shrink_to_fit();
    out
}

fn apply(target: &mut [u32], delta: &[u32]) {
    let (mut at, mut rest) = (0, delta);
    while let [skip, run, after @ ..] = rest {
        at += *skip as usize;
        let (changes, after) = after.split_at(*run as usize);
        for (word, change) in target[at..].iter_mut().zip(changes) {
            *word ^= change;
        }
        at += changes.len();
        rest = after;
    }
}

impl Rewind {
    /// `minutes` as in the setting; 0 turns it off.
    pub fn set_length(&mut self, minutes: f64) {
        self.capacity = (minutes * 60.0 * FRAMES_A_SECOND / EVERY as f64).ceil() as usize;
        self.trim();
    }

    pub fn is_on(&self) -> bool {
        self.capacity > 0
    }

    pub fn is_empty(&self) -> bool {
        self.size == 0
    }

    pub fn clear(&mut self) {
        *self = Rewind { capacity: self.capacity, ..Default::default() };
    }

    /// Stores the console's state at `frame`, with its playthrough.
    pub fn push(&mut self, console: &[u8], frame: u32, tag: &str) {
        if self.capacity == 0 || console.is_empty() {
            return;
        }
        words(console, &mut self.spare);
        if self.size > 0 {
            let same = self.size == console.len();
            let delta = if same { difference(&self.spare, &self.head) } else { self.head.clone() };
            self.bytes += delta.len() * 4;
            let whole = (!same).then_some(self.size);
            self.older.push_back(Older { delta, whole, frame: self.frame, tag: std::mem::take(&mut self.tag) });
        }
        std::mem::swap(&mut self.head, &mut self.spare);
        self.size = console.len();
        self.frame = frame;
        self.tag = tag.into();
        self.trim();
    }

    fn trim(&mut self) {
        if self.capacity == 0 {
            return self.clear();
        }
        while self.older.len() >= self.capacity || self.bytes > MOST_BYTES {
            let Some(gone) = self.older.pop_front() else { return };
            self.bytes -= gone.delta.len() * 4;
        }
    }

    /// The newest state: the console's bytes, its frame and its playthrough.
    pub fn newest(&self) -> Option<(Vec<u8>, u32, &str)> {
        if self.size == 0 {
            return None;
        }
        let mut bytes: Vec<u8> = self.head.iter().flat_map(|w| w.to_le_bytes()).collect();
        bytes.truncate(self.size);
        Some((bytes, self.frame, &self.tag))
    }

    /// Drops the newest state. False if there is none before it.
    pub fn step_back(&mut self) -> bool {
        let Some(older) = self.older.pop_back() else { return false };
        self.bytes -= older.delta.len() * 4;
        match older.whole {
            Some(size) => {
                self.head = older.delta;
                self.size = size;
            }
            None => apply(&mut self.head, &older.delta),
        }
        self.frame = older.frame;
        self.tag = older.tag;
        true
    }
}

/// The rewind speed, as a multiple of the console's, after the button was held this long. Starts slow, to find a moment.
pub fn speed(held_ms: f64) -> f64 {
    (2.0 * 2f64.powf(held_ms.max(0.0) / 3000.0)).min(16.0)
}

/// The distance rewound, as text: "-0:42".
pub fn label(frames: u32) -> String {
    let seconds = (frames as f64 / FRAMES_A_SECOND).round() as u32;
    format!("-{}:{:02}", seconds / 60, seconds % 60)
}
