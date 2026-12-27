// SPDX-License-Identifier: GPL-3.0-only
//! The player's games: all those in the program's own `roms` folder, and those the player added from the folder they
//! picked. Folders and files are read on background threads, and the results come back as `News`.

use crate::carrying::{self, Exported, Taken, Waiting};
use crate::find::{self, Found, Wanted};
use crate::games::{title, FACTS};
use crate::read_most;
use crate::tree::Tree;
use mdhost::{How, Shell};
use mdmenus::facts::{self, File};
use mdprogram::carry;
use mdprogram::gamelist::{self, Entry};
use mdprogram::keeper::Keeper;
use mdprogram::library::{self, Library, RomFile, RomFolder, MOST_ROM};
use mdprogram::rom::{self, PLAIN_NOTE};
use mdprogram::settings::Settings;
use mdprogram::shared_folder::{self, Reach, Running, Synced};
use mdprogram::store::Trouble;
use std::collections::{BTreeSet, HashMap};
use std::io::{self, Write};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::mpsc::Sender;
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};

/// The prefix for paths in the picked folder. No file in the program's own folder can have such a name.
const PICKED: &str = "picked:";
/// The prefix for files on a device's second memory card.
const SECOND: &str = "Second card/";
/// The prefix shown for files in the program's own folder when another one is picked.
const OWN: &str = "MD Companion's own folder/";
const MOST_DEEP: usize = 8;
const MOST_FILES: usize = 50_000;
/// How often the list is updated while files are read.
const OFTEN: Duration = Duration::from_millis(700);
/// How long to wait for pending writes of the game before.
const PATIENCE: Duration = Duration::from_secs(10);

pub enum News {
    /// The library may have changed. Holds the line under the list.
    Games(String),
    Files(Vec<File>),
    /// While files are added: how many are done, of how many, and the name of this one.
    Adding(Option<(usize, usize, String)>),
    /// The result of adding files, line by line, with false for a problem.
    Report(Vec<(String, bool)>),
    /// The answer to a request, with its ticket.
    Found(u32, Result<Found, String>),
    /// An export or import is done, and how it went.
    Carried(String, Option<Taken>),
    /// An import waits for the player's answer, because some saves here are newer. Holds the names of their games.
    Newer(Waiting, String),
    /// An export waits for the player's answer: it would be incomplete and replace a file. Holds its place and what is
    /// missing.
    Incomplete(String, String),
    /// The result of a sync with the saves folder.
    Synced(Result<Synced, String>),
    /// A line for the player.
    Said(String),
}

#[derive(Default)]
struct Known {
    library: Library,
    /// Where the picked folder's files lie, by their paths, as far as they were listed.
    places: HashMap<String, String>,
    /// All files last seen, by their paths in the library.
    files: Vec<RomFile>,
    /// The copies of each game when the list was last made. The player's choice is an index into these, whatever the
    /// library has learnt since.
    listed: HashMap<String, Vec<(String, library::Held)>>,
}

/// The files that other apps hand over.
#[derive(Default)]
struct Opening {
    asked: Option<(u32, Wanted)>,
    /// Since when a thread reads one, and which thread that is.
    since: Option<Instant>,
    turn: u32,
}

/// How long one of these files may take before another thread reads the next.
const OPENING: Duration = Duration::from_secs(30);

impl Opening {
    fn next(&mut self, turn: u32) -> Option<(u32, Wanted)> {
        if self.turn != turn {
            return None;
        }
        self.since = self.asked.is_some().then(Instant::now);
        self.asked.take()
    }
}

pub struct Roms {
    /// One folder, or two where the device has a second card.
    own: Vec<PathBuf>,
    /// Where an export is prepared.
    prepared: PathBuf,
    shell: Arc<dyn Shell>,
    keeper: Arc<Keeper>,
    version: String,
    tell: Sender<News>,
    picked: Mutex<Option<String>>,
    held: Mutex<Known>,
    /// Held by the one thread that changes the library.
    scanning: Mutex<()>,
    opening: Mutex<Opening>,
    /// The ticket of the last file asked for.
    newest: AtomicU32,
    stop: AtomicBool,
    /// The saves folder, and whether it was chosen since the last sync.
    shared: Mutex<(Option<String>, bool)>,
    /// Held by the one thread that syncs the saves folder or imports saves.
    syncing: Mutex<()>,
    /// Games that wait to start until their own saves are synced. A sync of all saves makes way for them.
    waiting: AtomicU32,
    /// The time played for the sync of all saves that is to be done: asked for, or one that made way.
    owed: Mutex<Option<Option<String>>>,
    playing: Running,
}

/// A file of the picked folder as the library names it.
pub fn in_picked(path: &str) -> String {
    format!("{PICKED}{path}")
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|e| e.into_inner())
}

impl Roms {
    pub fn new(own: Vec<PathBuf>, prepared: PathBuf, picked: Option<String>, shell: Arc<dyn Shell>, keeper: Arc<Keeper>, version: String, tell: Sender<News>) -> Arc<Roms> {
        // Made at once, so that the player finds the place for them.
        let _ = std::fs::create_dir_all(&own[0]);
        let library = Library::load(&keeper.store());
        Arc::new(Roms {
            own,
            prepared,
            shell,
            keeper,
            version,
            tell,
            picked: Mutex::new(picked),
            held: Mutex::new(Known { library, ..Default::default() }),
            scanning: Mutex::new(()),
            opening: Mutex::default(),
            newest: AtomicU32::new(0),
            stop: AtomicBool::new(false),
            shared: Mutex::default(),
            syncing: Mutex::default(),
            waiting: AtomicU32::new(0),
            owed: Mutex::default(),
            playing: Running::default(),
        })
    }

    fn tell(&self, news: News) {
        let _ = self.tell.send(news);
        self.shell.wake();
    }

    /// Runs `work` on a background thread that gives way to the one that draws, and then the sync that is owed.
    fn in_background(self: &Arc<Self>, work: impl FnOnce(&Roms) + Send + 'static) {
        let me = self.clone();
        std::thread::spawn(move || {
            me.shell.give_way();
            work(&me);
            me.sync_the_rest();
        });
    }

    pub fn pick(&self, place: String) {
        *lock(&self.picked) = Some(place);
        lock(&self.held).places.clear();
    }

    /// Every file of the picked folder that may hold a game, and the folders in it that could not be read.
    fn list_picked(&self) -> io::Result<(Vec<RomFile>, Vec<String>)> {
        let Some(root) = lock(&self.picked).clone() else { return Ok(Default::default()) };
        let (mut files, mut places, mut unread) = (Vec::new(), HashMap::new(), Vec::new());
        let (mut folders, mut seen) = (vec![(root, String::new(), 0)], 0);
        while let Some((place, prefix, deep)) = folders.pop().filter(|_| files.len() < MOST_FILES) {
            let entries = match self.shell.list(&place) {
                // One folder that cannot be read does not hide the others.
                Err(_) if deep > 0 => {
                    unread.push(in_picked(&prefix));
                    continue;
                }
                entries => entries?,
            };
            for entry in entries {
                let path = format!("{prefix}{}", entry.name);
                let size = entry.size.unwrap_or(1);
                if entry.folder && deep < MOST_DEEP && seen < library::MOST_FOLDERS {
                    seen += 1;
                    folders.push((entry.place, format!("{path}/"), deep + 1));
                } else if !entry.folder && files.len() < MOST_FILES && library::may_hold_game(&path, size) {
                    files.push(RomFile { path: in_picked(&path), size });
                    places.insert(path, entry.place);
                }
            }
        }
        lock(&self.held).places = places;
        Ok((files, unread))
    }

    fn read(&self, path: &str) -> io::Result<Vec<u8>> {
        let Some(path) = path.strip_prefix(PICKED) else {
            let second = path.strip_prefix(SECOND).and_then(|path| Some((self.own.get(1)?, path)));
            let (folder, path) = second.unwrap_or((&self.own[0], path));
            return library::Folder(folder.clone()).read(path);
        };
        let known = lock(&self.held).places.get(path).cloned();
        let place = match known {
            Some(place) => place,
            None => self.walk(path)?,
        };
        read_most(self.shell.open(&place, How::Read)?, MOST_ROM)
    }

    /// Finds a file that was not listed yet, from the picked folder down.
    fn walk(&self, path: &str) -> io::Result<String> {
        let mut place = lock(&self.picked).clone().ok_or(io::ErrorKind::NotFound)?;
        for name in path.split('/') {
            let entries = self.shell.list(&place)?;
            place = entries.into_iter().find(|e| e.name == name).ok_or(io::ErrorKind::NotFound)?.place;
        }
        Ok(place)
    }

    /// The files as the page that adds games shows them, those of the picked folder first.
    fn shown_files(&self) -> Vec<File> {
        let picked = lock(&self.picked).is_some();
        let held = lock(&self.held);
        let known: BTreeSet<&str> = held.library.paths().collect();
        let shown = |file: &RomFile| {
            let path = match file.path.strip_prefix(PICKED) {
                Some(path) => path.to_string(),
                None if picked => format!("{OWN}{}", file.path),
                None => file.path.clone(),
            };
            File { likely: likely(&path), fresh: !known.contains(file.path.as_str()), path, size: file.size }
        };
        let mut files: Vec<File> = held.files.iter().map(shown).collect();
        files.sort_by_key(|file| file.path.starts_with(OWN));
        files
    }

    /// The path in the library of a file, from its path as `shown_files` gives it.
    fn path_of(&self, shown: &str) -> String {
        match shown.strip_prefix(OWN) {
            Some(own) => own.into(),
            None if lock(&self.picked).is_some() => in_picked(shown),
            None => shown.into(),
        }
    }

    /// Lists the folders again, and reads the files that are new in the program's own one.
    pub fn scan(self: &Arc<Self>) {
        self.in_background(|me| {
            let _one = lock(&me.scanning);
            let line = me.scan_now();
            me.tell(News::Files(me.shown_files()));
            me.tell(News::Games(line));
        });
    }

    fn scan_now(&self) -> String {
        let mut own = match library::Folder(self.own[0].clone()).list() {
            Ok(files) => files,
            Err(e) => return format!("The folder {} could not be read: {e}", self.own[0].display()),
        };
        // The second card may be out.
        let second = self.own.get(1).and_then(|folder| library::Folder(folder.clone()).list().ok()).unwrap_or_default();
        own.extend(second.into_iter().map(|file| RomFile { path: format!("{SECOND}{}", file.path), ..file }));
        let Ok((picked, unread)) = self.list_picked() else {
            // Its games stay in the list: a card may only be out for now.
            return "Your ROM folder could not be read. Choose it again in Add games.".into();
        };
        let mut held = lock(&self.held);
        let known: BTreeSet<String> = held.library.paths().map(String::from).collect();
        let mut listing = own;
        listing.extend(picked);
        // The games of a folder that does not answer now stay in the list.
        listing.extend(unread.iter().flat_map(|folder| held.library.under(folder)));
        listing.sort_by(|a, b| a.path.cmp(&b.path));
        held.files.clone_from(&listing);
        // Of the picked folder only what the player added.
        listing.retain(|file| !file.path.starts_with(PICKED) || known.contains(&file.path));
        let new = held.library.refresh(&listing, &self.version);
        let gone = known.iter().any(|path| listing.binary_search_by(|f| f.path.as_str().cmp(path)).is_err());
        drop(held);
        let mut reported = Instant::now();
        for (n, file) in new.iter().enumerate() {
            // One that cannot be read now is looked at again the next time.
            if let Ok(bytes) = self.read(&file.path) {
                lock(&self.held).library.look(file, &bytes, &FACTS);
            }
            if reported.elapsed() > OFTEN {
                reported = Instant::now();
                self.tell(News::Games(format!("Looking at your games: {} of {}", n + 1, new.len())));
            }
        }
        if gone || !new.is_empty() {
            self.keep();
        }
        String::new()
    }

    fn keep(&self) {
        let bytes = lock(&self.held).library.to_write();
        self.keeper.keep(library::FILE, bytes, None);
    }

    /// Reads the files the player ticked, and puts their games in the list.
    pub fn add(self: &Arc<Self>, shown: Vec<String>) {
        self.stop.store(false, Ordering::Relaxed);
        self.in_background(move |me| {
            let _one = lock(&me.scanning);
            let (mut games, mut report) = (0, Vec::new());
            for (n, file) in shown.iter().enumerate() {
                if me.stop.load(Ordering::Relaxed) {
                    break;
                }
                me.tell(News::Adding(Some((n, shown.len(), file.clone()))));
                match me.add_one(&me.path_of(file)) {
                    Ok(count) => games += count,
                    Err(why) => report.push((format!("{file}: {why}"), false)),
                }
            }
            me.keep();
            let words = match games {
                0 => "No game was added.".into(),
                1 => "1 game added.".into(),
                n => format!("{n} games added."),
            };
            report.insert(0, (words, games > 0));
            me.tell(News::Report(report));
            me.tell(News::Adding(None));
            me.tell(News::Files(me.shown_files()));
            me.tell(News::Games(String::new()));
        });
    }

    /// How many games the file holds.
    fn add_one(&self, path: &str) -> Result<usize, String> {
        let bytes = self.read(path).map_err(|e| format!("could not be read: {e}"))?;
        let mut held = lock(&self.held);
        let size = held.files.iter().find(|f| f.path == path).map_or(bytes.len() as u64, |f| f.size);
        held.library.look(&RomFile { path: path.into(), size }, &bytes, &FACTS);
        let refused = held.library.refused().find(|(file, _)| *file == path).map(|(_, why)| why.to_string());
        if let Some(why) = refused {
            return Err(why);
        }
        let games = held.library.games_of(path);
        // A game that was taken out of the list comes back, with its saves, those in the shared folder too.
        for game in &games {
            self.returned(game);
            held.library.leave_out(game, false);
        }
        // 0 when it is one more copy of a cartridge that is there already.
        Ok(games.len())
    }

    pub fn stop_adding(&self) {
        self.stop.store(true, Ordering::Relaxed);
    }

    /// Takes a game out of the list. Its files stay in any case, its saves unless the player said otherwise.
    pub fn remove(self: &Arc<Self>, game: String, saves_too: bool) {
        lock(&self.held).library.leave_out(&game, true);
        self.in_background(move |me| {
            let _one = lock(&me.scanning);
            me.keep();
            let failed = saves_too && me.remove_saves(&game).is_err();
            me.tell(News::Games(if failed { "Not all of its saves could be removed.".into() } else { String::new() }));
        });
    }

    fn returned(&self, game: &str) {
        // If this fails, the record cannot be read, and the sync that follows says so.
        let _ = shared_folder::returned(&self.keeper, game);
    }

    fn remove_saves(&self, game: &str) -> Result<(), Trouble> {
        // A sync that runs now could take them again.
        let _one = lock(&self.syncing);
        let old = library::old_names(&self.keeper.store(), game);
        for name in old.iter().map(String::as_str).chain([game]) {
            shared_folder::removed(&self.keeper, name)?;
        }
        let mut store = self.keeper.store();
        library::put_old_names_by(&mut store, game)?;
        for part in ["save", "companion"] {
            for key in store.keys(&format!("{part}/{game}/"))? {
                store.delete(&key)?;
            }
        }
        Ok(())
    }

    /// The games as the list shows them.
    pub fn list(&self, settings: &Settings) -> facts::List {
        let played = settings.time_played();
        let mut held = lock(&self.held);
        let games = held.library.games();
        held.listed = games.iter().map(|game| (game.id.clone(), game.copies.clone())).collect();
        drop(held);
        let mut list = facts::List::default();
        for game in games.iter().filter(|game| !game.left_out) {
            let (path, best) = &game.copies[0];
            let known = FACTS.iter().find(|f| f.game.id == game.id);
            // For a game without a module this note says nothing.
            let idle = best.plain && best.note == PLAIN_NOTE && !likely(&game.title) && !likely(path);
            // With what was played before the program knew the game.
            let ids: BTreeSet<&str> = game.copies.iter().map(|(_, copy)| copy.unknown.as_str()).chain([game.id.as_str()]).collect();
            list.games.push(Entry {
                id: game.id.clone(),
                title: game.title.clone(),
                tag: known.map_or(String::new(), |f| gamelist::tag(&f.features(best.extras))),
                note: if idle { String::new() } else { best.note.clone() },
                level: known.filter(|_| best.extras).map_or("", |f| f.level()).into(),
                time: gamelist::time_text(ids.iter().filter_map(|id| played.get(*id)).sum()),
                left_out: false,
            });
            if game.copies.len() > 1 {
                let words = |(path, copy): &(String, library::Held)| {
                    let file = file_name(path);
                    if copy.version.is_empty() { file.into() } else { format!("{}: {file}", copy.version) }
                };
                list.copies.push((game.id.clone(), game.copies.iter().map(words).collect()));
            }
        }
        list
    }

    /// Opens the copy with this index in the list as last shown, and never another one in its place. The answer carries
    /// `ticket`.
    pub fn open(self: &Arc<Self>, ticket: u32, game: &str, copy: usize) {
        let chosen = lock(&self.held).listed.get(game).and_then(|copies| copies.get(copy)).cloned();
        self.in_background(move |me| {
            let opened = chosen.ok_or_else(|| "That game is no longer in the list. Choose again.".into());
            me.opened(ticket, opened.and_then(|(path, held)| me.open_chosen(&path, &held)));
        });
    }

    /// Returns a game that is about to start, with the newest saves of the saves folder.
    fn opened(&self, ticket: u32, found: Result<Found, String>) {
        let mut wrong = None;
        if let Ok(found) = &found {
            self.returned(&found.copy.id);
            // It may have been played before the program knew it, on this device or another one.
            wrong = self.sync_game(&[&found.copy.id, &rom::unknown_id(&found.rom)]);
        }
        self.tell(News::Found(ticket, found));
        // After it, so that the player reads it in the game: it may have started without a newer save.
        wrong.into_iter().for_each(|news| self.tell(news));
    }

    /// Waits until no saves are synced, exported or imported. A sync of all makes way for this.
    fn ahead(&self) -> MutexGuard<'_, ()> {
        self.waiting.fetch_add(1, Ordering::SeqCst);
        let one = lock(&self.syncing);
        self.waiting.fetch_sub(1, Ordering::SeqCst);
        one
    }

    /// Syncs the saves of one game. Returns what the player must know.
    fn sync_game(&self, ids: &[&str]) -> Option<News> {
        if lock(&self.shared).0.is_none() {
            // Nothing to wait for, for example while a backup is written.
            return None;
        }
        let _one = self.ahead();
        let (folder, new) = lock(&self.shared).clone();
        match self.sync_with(&folder?, new, Reach::Game(ids), None) {
            Err(why) => Some(News::Said(why)),
            Ok(done) => (done.failed > 0).then_some(News::Synced(Ok(done))),
        }
    }

    fn open_chosen(&self, path: &str, held: &library::Held) -> Result<Found, String> {
        let why = match self.open_now(path, held) {
            Err(why) => why,
            opened => return opened,
        };
        // The file may be gone, hold something else, or have another name now: the folders are read again, and the same
        // cartridge is opened wherever it lies.
        let _one = lock(&self.scanning);
        lock(&self.held).library.doubt(&held.mark);
        let line = self.scan_now();
        self.tell(News::Files(self.shown_files()));
        self.tell(News::Games(line));
        let places = lock(&self.held).library.with_mark(&held.mark);
        let again = places.iter().find_map(|(path, held)| self.open_now(path, held).ok());
        again.ok_or_else(|| {
            let version = if held.version.is_empty() { String::new() } else { format!(" ({})", held.version) };
            format!("{}{version} was not started. {}: {why}. Choose again.", held.title, file_name(path))
        })
    }

    fn open_now(&self, path: &str, held: &library::Held) -> Result<Found, String> {
        let bytes = self.read(path).map_err(|e| match e.kind() {
            io::ErrorKind::NotFound => "the file is gone from your ROM folder".into(),
            _ => format!("the file could not be read ({e})"),
        })?;
        find::open(held, &bytes)
    }

    /// A file that is not in the list.
    pub fn open_file(self: &Arc<Self>, ticket: u32, wanted: Wanted) {
        self.newest.store(ticket, Ordering::Relaxed);
        let turn = {
            let mut opening = lock(&self.opening);
            opening.asked = Some((ticket, wanted));
            // One at a time, and only the last one asked for waits: another app may send any number of files. One that never
            // ends its file is waited for no longer than this.
            if opening.since.is_some_and(|since| since.elapsed() < OPENING) {
                return;
            }
            opening.since = Some(Instant::now());
            opening.turn += 1;
            opening.turn
        };
        self.in_background(move |me| {
            loop {
                // Not in the head of the loop, where the lock would be held while the file is read.
                let next = lock(&me.opening).next(turn);
                let Some((ticket, wanted)) = next else { return };
                if me.newest.load(Ordering::Relaxed) == ticket {
                    me.opened(ticket, find::find(wanted, me.own[0].clone()));
                }
            }
        });
    }

    /// Opens a file chosen in the system's picker.
    pub fn open_place(self: &Arc<Self>, ticket: u32, place: String) {
        self.in_background(move |me| {
            let name = place_name(&place);
            let found = match me.shell.open(&place, How::Read) {
                Ok(file) => find::find(Wanted::File { name, file }, me.own[0].clone()),
                Err(e) => Err(format!("{name} could not be read: {e}")),
            };
            me.opened(ticket, found);
        });
    }

    fn title(&self, id: &str) -> String {
        let games = lock(&self.held).library.games();
        games.into_iter().find(|game| game.id == id).map_or_else(|| title(id).into(), |game| game.title)
    }

    /// `anyway`: also when the backup is incomplete and replaces another file.
    pub fn export(self: &Arc<Self>, place: String, settings: &Settings, anyway: bool) {
        let mut all = Settings::default();
        // `take_in` leaves out the settings that belong to this device alone.
        all.take_in(settings.all());
        self.in_background(move |me| {
            let ready = {
                // Without a sync or an import in between. Neither waits for the copying.
                let _one = me.ahead();
                carrying::prepare(&me.keeper, &all, me.prepared.clone(), &|id| me.title(id))
            };
            let done = match ready {
                Ok(ready) => carrying::export(&*me.shell, &ready, &place, anyway),
                Err(why) => Exported::Done(carrying::export_unprepared(&*me.shell, &me.keeper, &all, &place, &|id| me.title(id), why)),
            };
            me.tell(match done {
                Exported::Done(said) => News::Carried(said, None),
                Exported::Ask(missing) => News::Incomplete(place, missing),
            });
        });
    }

    /// The test report, in the file the player chose.
    pub fn write_text(self: &Arc<Self>, place: String, text: String) {
        self.in_background(move |me| {
            let written = me.shell.open(&place, How::Write).and_then(|mut file| file.write_all(text.as_bytes()));
            me.tell(News::Said(match written {
                Ok(()) => "Report saved.".into(),
                Err(why) => format!("Could not save the report: {why}"),
            }));
        });
    }

    pub fn import(self: &Arc<Self>, place: String) {
        self.in_background(move |me| {
            let _one = me.ahead();
            match carrying::read(&*me.shell, &me.keeper, &place) {
                Ok(waiting) => match waiting.newer(&|id| me.title(id)) {
                    Some(games) => me.tell(News::Newer(waiting, games)),
                    None => me.take_in_now(waiting, false),
                },
                Err(why) => me.tell(News::Carried(why, None)),
            }
        });
    }

    /// The player answered the question with no: what was read of the file is removed.
    pub fn drop_import(self: &Arc<Self>) {
        self.in_background(|me| {
            let _one = me.ahead();
            // Else it is removed at the next start.
            let _ = carry::recover(&mut me.keeper.store());
        });
    }

    /// Goes on with an import after the question. `replace`: also over the newer saves here.
    pub fn take_in(self: &Arc<Self>, waiting: Waiting, replace: bool) {
        self.in_background(move |me| {
            let _one = me.ahead();
            me.take_in_now(waiting, replace);
        });
    }

    fn take_in_now(&self, waiting: Waiting, replace: bool) {
        self.tell(match carrying::take_in(&self.keeper, waiting, &|id| self.title(id), replace) {
            Ok(taken) => News::Carried(taken.said(), Some(taken)),
            Err(why) => News::Carried(why, None),
        });
    }

    pub fn undo_import(self: &Arc<Self>) {
        self.in_background(|me| {
            let _one = me.ahead();
            me.tell(News::Carried(carrying::undo(&me.keeper, &|id| me.title(id)), None));
        });
    }
}

impl Roms {
    /// `new`: the folder was just chosen, so nothing is known of its files yet.
    pub fn share(&self, folder: Option<String>, new: bool) {
        *lock(&self.shared) = (folder, new);
    }

    /// Sets the running game. None of its saves is taken from the folder meanwhile.
    pub fn plays(&self, game: Option<&str>) {
        *lock(&self.playing) = game.map(String::from);
    }

    /// Syncs the saves with the saves folder. `played` is the time played as the settings keep it.
    pub fn sync(self: &Arc<Self>, played: Option<String>) {
        if lock(&self.shared).0.is_some() {
            *lock(&self.owed) = Some(played);
            self.in_background(|_| ());
        }
    }

    /// Does the sync of all saves that is owed, once however often it was asked for.
    fn sync_the_rest(&self) {
        if lock(&self.owed).is_none() {
            return;
        }
        let _one = lock(&self.syncing);
        let Some(played) = lock(&self.owed).take() else { return };
        let (folder, new) = lock(&self.shared).clone();
        let Some(folder) = folder else { return };
        let make_way = || self.waiting.load(Ordering::SeqCst) > 0;
        let done = self.sync_with(&folder, new, Reach::All(&make_way), played.as_deref());
        if done.as_ref().is_ok_and(|done| done.cut) {
            lock(&self.owed).get_or_insert(played);
            return;
        }
        self.tell(News::Synced(done));
    }

    /// An error is a message for the player. Whatever was put off is done by the next sync.
    fn sync_with(&self, folder: &str, new: bool, reach: Reach, played: Option<&str>) -> Result<Synced, String> {
        // A save that waits to be written is in neither side's list of files.
        if !self.keeper.flush(PATIENCE) {
            return Err("Your saves folder is not in step: a save could not be written on this device yet. Check free space.".into());
        }
        let told = |why| format!("Your saves folder is not in step: what is known of it {why}.");
        shared_folder::at(&self.keeper, folder).map_err(told)?;
        if new {
            shared_folder::change_folder(&self.keeper).map_err(told)?;
            let mut shared = lock(&self.shared);
            shared.1 &= shared.0.as_deref() != Some(folder);
        }
        let gone = "Your saves folder could not be read. Your saves are kept here meanwhile. If it stays so, choose the folder again.";
        let stop = || matches!(reach, Reach::All(stop) if stop());
        let tree = Tree::open(&*self.shell, folder, &stop).map_err(|_| gone)?;
        match shared_folder::sync(&self.keeper, &tree, reach, played, &self.playing) {
            // Without a game that waits this comes from the folder itself.
            Err(Trouble::Unreadable(why)) if why.kind() == io::ErrorKind::Interrupted && stop() => Ok(Synced { cut: true, ..Synced::default() }),
            Err(Trouble::Unreadable(_)) => Err(gone.into()),
            done => done.map_err(|why| format!("Your saves folder is not in step: {why}")),
        }
    }
}

/// The last part of a file's path in the library.
fn file_name(path: &str) -> &str {
    path.rsplit('/').next().unwrap_or(path).trim_start_matches(PICKED)
}

/// The name of a picked folder or file, from the URI the system has for it.
pub fn place_name(place: &str) -> String {
    let last = place.rsplit('/').next().unwrap_or(place);
    let mut bytes = Vec::new();
    let mut rest = last.as_bytes();
    while let [first, after @ ..] = rest {
        let coded = after.get(..2).filter(|_| *first == b'%').and_then(|two| std::str::from_utf8(two).ok());
        let coded = coded.and_then(|two| u8::from_str_radix(two, 16).ok());
        bytes.push(coded.unwrap_or(*first));
        rest = if coded.is_some() { &after[2..] } else { after };
    }
    let name = String::from_utf8_lossy(&bytes).into_owned();
    // "primary:Games/ROMs": the part before is the device's word for a card.
    let name = name.rsplit_once(':').map_or(name.as_str(), |(_, name)| name).trim_matches('/');
    if name.is_empty() { "The whole card".into() } else { name.into() }
}

/// A name as players write it, down to its letters and digits: "Addams Family, The" and "The Addams Family" are one.
fn plain_name(name: &str) -> String {
    let name = name.to_lowercase().replace('&', " and ").replace(", the", "");
    let name = name.strip_prefix("the ").unwrap_or(&name);
    name.chars().filter(char::is_ascii_alphanumeric).collect()
}

/// Whether a file is named like a game that has a module. Only a hint in a long list of files: what a file is, its
/// contents tell.
fn likely(path: &str) -> bool {
    let file = path.rsplit('/').next().unwrap_or(path);
    let file = file.rsplit_once('.').filter(|(_, end)| (1..=4).contains(&end.len())).map_or(file, |(stem, _)| stem);
    let title = file.split(['(', '[']).next().unwrap_or(file).trim();
    let (whole, first) = (plain_name(title), plain_name(title.split(" - ").next().unwrap_or(title)));
    FACTS.iter().flat_map(|f| f.game.title.split(" / ")).any(|known| {
        let full = plain_name(known);
        whole == full || first == full || whole == plain_name(known.split(':').next().unwrap_or(known))
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use mdhost::Ask;
    use mdprogram::{disk::Folder, store::Store};
    use std::fs;
    use std::sync::mpsc::{channel, Receiver};

    struct Host;

    impl Shell for Host {
        fn ask(&self, _: Ask) {}
        fn wake(&self) {}
        fn give_way(&self) {}
    }

    /// A made-up copy with the number and the size of a game known here, filled with `fill`.
    fn copy(fill: u8) -> Vec<u8> {
        let of = FACTS.iter().flat_map(|facts| facts.cartridges).find(|c| c.runs != "no" && c.layout_samples.is_empty() && !c.codes.is_empty()).unwrap();
        let mut rom = vec![fill; of.size as usize];
        rom[0x100..0x200].fill(b' ');
        rom[0x100..0x110].copy_from_slice(b"SEGA MEGA DRIVE ");
        rom[0x180..0x180 + of.codes[0].len()].copy_from_slice(of.codes[0].as_bytes());
        let sum = rom[0x200..].chunks(2).fold(0u16, |sum, w| sum.wrapping_add(u16::from_be_bytes([w[0], w[1]])));
        rom[0x18e..0x190].copy_from_slice(&sum.to_be_bytes());
        rom
    }

    fn found(news: &Receiver<News>) -> Result<Found, String> {
        loop {
            if let News::Found(_, found) = news.recv_timeout(Duration::from_secs(30)).expect("no answer") {
                return found;
            }
        }
    }

    fn roms(folder: &std::path::Path, own: Vec<PathBuf>) -> (Arc<Roms>, Receiver<News>) {
        let disk = |name: &str| Box::new(Folder::new(folder.join(name)));
        let keeper = Arc::new(Keeper::new(Store::new(disk("saves"), disk("own")), || {}));
        let (tell, news) = channel();
        (Roms::new(own, folder.join("export"), None, Arc::new(Host), keeper, "0".into(), tell), news)
    }

    #[test]
    fn a_second_card_is_read_and_may_be_out() {
        let folder = std::env::temp_dir().join(format!("mdcompanion-cards-{}", std::process::id()));
        let second = folder.join("second");
        fs::create_dir_all(&second).unwrap();
        fs::write(second.join("a.md"), copy(1)).unwrap();
        let (roms, news) = roms(&folder, vec![folder.join("roms"), second.clone()]);
        assert_eq!(roms.scan_now(), "");
        let game = &roms.list(&Settings::default()).games[0].id;
        roms.open(1, game, 0);
        assert!(*found(&news).ok().unwrap().rom == copy(1));

        fs::rename(second, folder.join("away")).unwrap();
        assert_eq!(roms.scan_now(), "");
        assert!(roms.list(&Settings::default()).games.is_empty());
    }

    #[test]
    fn the_time_played_before_the_game_was_known() {
        let folder = std::env::temp_dir().join(format!("mdcompanion-time-{}", std::process::id()));
        fs::create_dir_all(folder.join("roms")).unwrap();
        fs::write(folder.join("roms/a.md"), copy(1)).unwrap();
        let (roms, _news) = roms(&folder, vec![folder.join("roms")]);
        roms.scan_now();
        let mut settings = Settings::default();
        let game = roms.list(&settings).games[0].id.clone();
        settings.add_played(&rom::unknown_id(&copy(1)), 3600.0);
        settings.add_played(&game, 1800.0);
        assert_eq!(roms.list(&settings).games[0].time, gamelist::time_text(5400.0));
    }

    #[test]
    fn the_copy_chosen_opens_and_no_other() {
        let folder = std::env::temp_dir().join(format!("mdcompanion-chosen-{}", std::process::id()));
        let own = folder.join("roms");
        fs::create_dir_all(&own).unwrap();
        let (first, second, third) = (copy(1), copy(2), copy(3));
        fs::write(own.join("a.md"), &first).unwrap();
        fs::write(own.join("b.md"), &second).unwrap();
        let (roms, news) = roms(&folder, vec![own.clone()]);
        roms.scan_now();

        let list = roms.list(&Settings::default());
        let (game, lines) = &list.copies[0];
        assert_eq!((list.games.len(), lines.len()), (1, 2));
        let at = |name: &str| lines.iter().position(|line| line.ends_with(name)).unwrap();
        let open = |copy: usize| {
            roms.open(1, game, copy);
            found(&news)
        };
        assert!(*open(at("a.md")).ok().unwrap().rom == first && *open(at("b.md")).ok().unwrap().rom == second);

        // Under another name it is still the same cartridge.
        fs::rename(own.join("b.md"), own.join("c.md")).unwrap();
        assert!(*open(at("b.md")).ok().unwrap().rom == second);

        // Another cartridge of the same size in its place is noticed and reported, and is in the list from then on.
        fs::write(own.join("c.md"), &third).unwrap();
        let told = open(at("b.md")).err().expect("another copy was opened");
        assert!(told.contains("was not started") && told.ends_with("Choose again."), "{told}");
        roms.list(&Settings::default());
        assert!([0, 1].iter().any(|n| *open(*n).ok().unwrap().rom == third));

        // One that is gone is not replaced by the one that is left.
        fs::rename(own.join("c.md"), folder.join("c.md")).unwrap();
        let gone = [0, 1].into_iter().filter_map(|n| open(n).err()).collect::<Vec<_>>();
        assert!(matches!(&gone[..], [told] if told.contains("gone from your ROM folder")), "{gone:?}");
    }

    #[test]
    fn a_sync_waits_for_a_save_that_is_not_written_yet() {
        let at = std::env::temp_dir().join(format!("mdcompanion-waits-{}", std::process::id()));
        let full = Arc::new(AtomicBool::new(false));
        let keeper = Arc::new(crate::carrying::tests::keeper(&at, &full));
        let (tell, news) = channel();
        let roms = Roms::new(vec![at.join("roms")], at.join("export"), None, Arc::new(Host), keeper.clone(), "0".into(), tell);
        roms.share(Some("folder".into()), true);
        let synced = || {
            *lock(&roms.owed) = Some(None);
            roms.sync_the_rest();
            let Ok(News::Synced(Err(why))) = news.try_recv() else { panic!("not told") };
            (why, lock(&roms.shared).1)
        };
        keeper.store().set(shared_folder::SEEN, b"{}").unwrap();
        full.store(true, Ordering::SeqCst);
        // Without room the folder's record cannot be changed, so it stays to be done.
        let (why, new) = synced();
        assert!(why.contains("what is known of it") && new, "{why}");
        keeper.keep("save/dune/state0.bin", vec![1; 64], None);
        let (why, new) = synced();
        assert!(why.contains("a save could not be written") && new, "{why}");
        full.store(false, Ordering::SeqCst);
        // Now it gets as far as the folder, which this host does not have.
        let (why, new) = synced();
        assert!(why.contains("folder could not be read") && !new, "{why}");
    }

    #[test]
    fn names_of_folders_and_games() {
        assert_eq!(place_name("content://x/tree/primary%3AGames%2FMega%20Drive"), "Games/Mega Drive");
        assert_eq!(place_name("content://x/tree/1234-5678%3A"), "The whole card");
        assert!(likely("RPG/Phantasy Star IV (USA).md") && !likely("Read me first.md"));
    }
}
