// SPDX-License-Identifier: GPL-3.0-only
//! Writes saves on a separate thread, so that slow storage never delays a frame. Failed writes are retried, and a newer
//! write of a key replaces one that is still waiting.

use crate::store::{Kept, Proof, Store, Trouble};
use std::sync::{Arc, Condvar, LazyLock, Mutex, MutexGuard};
use std::thread;
use std::time::{Duration, Instant};

const AGAIN: Duration = Duration::from_secs(2);

/// The bytes to write, made by the thread that first needs them: nearly always the writer thread.
type Bytes = Arc<LazyLock<Vec<u8>, Box<dyn FnOnce() -> Vec<u8> + Send>>>;

struct Job {
    key: String,
    bytes: Bytes,
    proof: Option<Proof>,
    ticket: u64,
}

/// Result of the write with this ticket. A failed write stays queued and is reported again when it succeeds, except after
/// `Trouble::Newer`, which no retry can help. One that a newer write of its key replaced, or `cancel` dropped, ends with
/// `Trouble::Replaced`.
pub struct Outcome {
    pub ticket: u64,
    pub key: String,
    pub bytes: Bytes,
    /// The number the store gave it.
    pub done: Result<u64, Trouble>,
}

#[derive(Default)]
struct Queue {
    waiting: Vec<Job>,
    /// The job being written, so that `get` can still return it.
    writing: Option<(String, Bytes)>,
    outcomes: Vec<Outcome>,
    /// The last ticket given out.
    tickets: u64,
    /// When to retry after a failure.
    again: Option<Instant>,
    /// A write failed for good (`Trouble::Newer`) and `Keeper::refused` has not reported it yet.
    refused: bool,
    closed: bool,
}

struct Shared {
    queue: Mutex<Queue>,
    changed: Condvar,
    store: Mutex<Store>,
}

pub struct Keeper {
    shared: Arc<Shared>,
    thread: Option<thread::JoinHandle<()>>,
}

fn held<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    // A panic elsewhere must not stop saves from being written.
    mutex.lock().unwrap_or_else(|e| e.into_inner())
}

impl Keeper {
    /// `begin` runs first on the writer thread, for example to lower its priority.
    pub fn new(store: Store, begin: impl FnOnce() + Send + 'static) -> Keeper {
        let shared = Arc::new(Shared { queue: Mutex::default(), changed: Condvar::new(), store: Mutex::new(store) });
        let own = shared.clone();
        let thread = thread::Builder::new().name("saves".into()).spawn(move || {
            begin();
            write_all(&own);
        });
        let thread = thread.ok();
        Keeper { shared, thread }
    }

    /// Queues a write. The ticket comes back in `outcomes`.
    pub fn keep(&self, key: &str, bytes: Vec<u8>, proof: Option<Proof>) -> u64 {
        self.keep_made(key, move || bytes, proof)
    }

    /// The same for bytes that take time to make.
    pub fn keep_made(&self, key: &str, make: impl FnOnce() -> Vec<u8> + Send + 'static, proof: Option<Proof>) -> u64 {
        let mut queue = held(&self.shared.queue);
        queue.tickets += 1;
        let ticket = queue.tickets;
        // Always at the end, even if an older write of this key was waiting: the store's numbers must follow the order in which
        // a game's saves were made.
        let (gone, stay): (Vec<Job>, Vec<Job>) = std::mem::take(&mut queue.waiting).into_iter().partition(|j| j.key == key);
        queue.waiting = stay;
        queue.outcomes.extend(gone.into_iter().map(|j| Outcome { ticket: j.ticket, key: j.key, bytes: j.bytes, done: Err(Trouble::Replaced) }));
        queue.waiting.push(Job { key: key.to_string(), bytes: Arc::new(LazyLock::new(Box::new(make))), proof, ticket });
        queue.again = None;
        self.shared.changed.notify_all();
        ticket
    }

    /// Drops a failed write instead of retrying it, when the caller has another way.
    pub fn give_up(&self, ticket: u64) {
        held(&self.shared.queue).waiting.retain(|job| job.ticket != ticket);
    }

    /// Drops the waiting write of a key. `None` if there is none, false if it is being written just now.
    pub fn cancel(&self, key: &str) -> Option<bool> {
        let mut queue = held(&self.shared.queue);
        if let Some(at) = queue.waiting.iter().position(|job| job.key == key) {
            let job = queue.waiting.remove(at);
            queue.outcomes.retain(|o| o.ticket != job.ticket);
            queue.outcomes.push(Outcome { ticket: job.ticket, key: job.key, bytes: job.bytes, done: Err(Trouble::Replaced) });
            return Some(true);
        }
        queue.writing.as_ref().is_some_and(|(writing, _)| writing == key).then_some(false)
    }

    /// The key's contents, including a write that is still queued.
    pub fn get(&self, key: &str, proof: Option<Proof>) -> Result<Option<Kept>, Trouble> {
        let coming = {
            let queue = held(&self.shared.queue);
            let waiting = queue.waiting.iter().find(|j| j.key == key).map(|j| &j.bytes);
            let writing = queue.writing.as_ref().filter(|(k, _)| k == key).map(|(_, bytes)| bytes);
            waiting.or(writing).cloned()
        };
        if let Some(bytes) = coming {
            return Ok(Some(Kept { bytes: bytes.to_vec(), time: crate::disk::now(), number: Some(u64::MAX), earlier: false }));
        }
        held(&self.shared.store).get_proved(key, proof)
    }

    /// Direct access to the store, for rare operations. Waits for a write in progress.
    pub fn store(&self) -> MutexGuard<'_, Store> {
        held(&self.shared.store)
    }

    pub fn outcomes(&self) -> Vec<Outcome> {
        std::mem::take(&mut held(&self.shared.queue).outcomes)
    }

    /// True if a write failed for good since the last call, because a file of a newer version is in the way: tell the player
    /// before leaving a game.
    pub fn refused(&self) -> bool {
        std::mem::take(&mut held(&self.shared.queue).refused)
    }

    /// Waits at most `most` until everything is written. False if something still is not: tell the player before leaving a
    /// game.
    pub fn flush(&self, most: Duration) -> bool {
        let until = Instant::now() + most;
        let mut queue = held(&self.shared.queue);
        queue.again = None;
        self.shared.changed.notify_all();
        while !queue.waiting.is_empty() || queue.writing.is_some() {
            let left = until.saturating_duration_since(Instant::now());
            if left.is_zero() || (queue.writing.is_none() && queue.again.is_some()) {
                return false;
            }
            queue = self.shared.changed.wait_timeout(queue, left).unwrap_or_else(|e| e.into_inner()).0;
        }
        true
    }
}

impl Drop for Keeper {
    fn drop(&mut self) {
        self.flush(Duration::from_secs(10));
        held(&self.shared.queue).closed = true;
        self.shared.changed.notify_all();
        if let Some(thread) = self.thread.take() {
            let _ = thread.join();
        }
    }
}

fn write_all(shared: &Shared) {
    let mut queue = held(&shared.queue);
    loop {
        if queue.closed {
            return;
        }
        let wait = queue.again.map(|at| at.saturating_duration_since(Instant::now()));
        if queue.waiting.is_empty() || wait.is_some_and(|w| !w.is_zero()) {
            let most = wait.filter(|_| !queue.waiting.is_empty()).unwrap_or(Duration::from_secs(3600));
            queue = shared.changed.wait_timeout(queue, most).unwrap_or_else(|e| e.into_inner()).0;
            continue;
        }
        queue.again = None;
        // Each job once, in order, so that a failing one does not block the others.
        let mut failed = false;
        for _ in 0..queue.waiting.len() {
            if queue.waiting.is_empty() {
                break;
            }
            let job = queue.waiting.remove(0);
            queue.writing = Some((job.key.clone(), job.bytes.clone()));
            drop(queue);
            let done = held(&shared.store).set_proved(&job.key, &job.bytes, job.proof, None);
            queue = held(&shared.queue);
            queue.writing = None;
            queue.outcomes.retain(|o| o.ticket != job.ticket);
            failed |= done.is_err();
            let replaced = queue.waiting.iter().any(|j| j.key == job.key);
            let done = if done.is_err() && replaced { Err(Trouble::Replaced) } else { done };
            let newer = matches!(done, Err(Trouble::Newer));
            queue.refused |= newer;
            let again = done.is_err() && !replaced && !newer;
            queue.outcomes.push(Outcome { ticket: job.ticket, key: job.key.clone(), bytes: job.bytes.clone(), done });
            if again {
                queue.waiting.push(job);
            }
        }
        if failed {
            queue.again = Some(Instant::now() + AGAIN);
        }
        shared.changed.notify_all();
    }
}
