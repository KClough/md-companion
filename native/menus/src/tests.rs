// SPDX-License-Identifier: GPL-3.0-only
//! Compares the rows with SETTINGS.txt and walks through the menu. All games here are made up.

#[path = "../tests/standin/mod.rs"]
mod standin;

use crate::licences::WORKS;
use crate::pages::View;
use crate::rows::{Block, Kind, PageId, Row};
use crate::{Chosen, ScreenSize, Menus, Program, Seen};
use mdprogram::keys::Pad;
use mdprogram::settings::{GameTraits, Settings, ALL};
use standin::{desk, handheld, program, StandIn};

const WORDS: &str = include_str!("../../program/SETTINGS.txt");
const FLIP: ScreenSize = ScreenSize { width: 1920.0, height: 1080.0, ratio: 2.25 };

fn rows(program: &StandIn, id: PageId) -> Vec<Row> {
    View { program, facts: program.facts(), asking: None, waiting: None, screen: (3840, 2160) }.page(id).rows
}

/// The rows the document lists for a page: the text from its bold heading to the next one.
fn named(heading: &str) -> Vec<String> {
    let words = WORDS.replace("\r\n", "\n").replace("one row for each place (Top place, Bottom place)", "Top place · Bottom place");
    let menu = &words[words.find("## The menu").unwrap()..words.find("## Every setting").unwrap()];
    let from = menu.find(&format!("**{heading}**")).unwrap_or_else(|| panic!("no {heading}")) + heading.len() + 4;
    let rest = &menu[from..];
    let text = &rest[..rest.find("\n**").unwrap_or(rest.len())];
    // The tabs begin with a description in brackets.
    let text = if text.starts_with(" (") { &text[text.find(')').unwrap() + 1..] } else { text };
    let mut out = Vec::new();
    for line in text.replace("\n   ", " ").replace("\n1.", " ·").replace(['\n'], " ").split(" · ") {
        for line in line.split(['2', '3', '4', '5']).flat_map(|part| part.split(". ")).flat_map(|part| part.split(" · ")) {
            let mut line = line.trim_matches([' ', ':', '.', '·']);
            // A group's name in italics, or "under the game's name".
            if let Some(after) = line.strip_prefix('*') {
                line = after.split_once('*').map_or(after, |(_, rest)| rest).trim();
            }
            line = line.strip_prefix("under the game's name").unwrap_or(line).trim_start_matches([':', ' ']);
            let line = line.split([':', '(', ',']).next().unwrap().trim();
            let line = line.strip_prefix("under the game's name ").unwrap_or(line);
            if !line.is_empty() {
                out.push(line.to_string());
            }
        }
    }
    out
}

#[test]
fn rows_and_their_order_are_those_of_the_document() {
    let android = program(handheld());
    let mut pc = program(desk());
    pc.settings.set_raw("psc.layout.made-up.monitor", Some("beside"));
    // What the document describes in words, and what the made-up game calls it.
    let same = |said: &str| match said {
        "its slow down on danger" => "Slow down on danger".into(),
        "Undo load state or Undo save state" => "Undo load state".into(),
        "its own rows" => "Guidance".into(),
        "tapping its menus" => "Tap the game's menus".into(),
        said => said.to_string(),
    };
    let pages = [
        ("Game", PageId::Game, &android),
        ("Game > Speed and rewind", PageId::Speed, &android),
        ("Display", PageId::Display, &android),
        ("Display > Second screen", PageId::SecondScreen, &android),
        ("Display > Single screen", PageId::SingleScreen, &android),
        ("Display > Layout", PageId::Layout, &pc),
        ("Controls", PageId::Controls, &android),
        ("Advanced", PageId::Advanced, &android),
    ];
    for (heading, id, program) in pages {
        let ours: Vec<String> = rows(program, id).iter().map(|r| r.label.clone()).collect();
        let theirs: Vec<String> = named(heading).iter().map(|said| same(said)).collect();
        // Our rows must follow the document's order; the document may have other text in between.
        let mut left = theirs.iter();
        for label in &ours {
            assert!(left.any(|said| said == label), "{heading}: {label} is not next in {theirs:?}\nours: {ours:?}");
        }
        // Every row the document names must exist, except what only other devices have.
        for said in &theirs {
            let elsewhere = ["Folders", "PC", "Layout", "ROMs", "Saves", "Settings"];
            assert!(ours.contains(said) || elsewhere.contains(&said.as_str()) || !WORDS.contains(&format!("| {said} |")), "{heading}: {said} is missing");
        }
    }
    let states: Vec<String> = rows(&android, PageId::States).iter().map(|r| r.label.clone()).collect();
    let last = ["Exit state", "Autosave", "Auto save state on exit", "Auto load state on start", "Export or import saves"];
    assert_eq!(states[..4], ["Slot 0", "Slot 1", "Slot 3", "Slot 2"]);
    assert_eq!(states[4..], last);
}

#[test]
fn names_choices_and_starting_values_are_those_of_the_document() {
    let program = program(desk());
    let plain = GameTraits { id: "<game>".into(), wide: true, ..Default::default() };
    let table = |line: &str| line.trim_matches('|').split('|').map(|cell| cell.trim().to_string()).collect::<Vec<_>>();
    let settings = Settings::default();
    let mut seen = 0;
    for setting in ALL {
        let kept = format!("`{}`", Settings::kept_as(setting, &plain));
        let line = WORDS.lines().map(table).find(|cells| cells.len() >= 6 && cells[2] == kept).unwrap_or_else(|| panic!("{kept}"));
        let value = settings.get(setting.key, &plain, Default::default());
        let words = setting.choices.iter().find(|(v, _)| *v == value).unwrap().1;
        assert!(line[4].starts_with(words) || line[4].contains(&format!("else {words}")), "{kept}: starts as {words}, not {}", line[4]);
        // The row on its page must have the same label, the same choices in the same order, and the same current value.
        let all: Vec<Row> = [PageId::Game, PageId::States, PageId::Autosave, PageId::Speed, PageId::Display, PageId::SecondScreen]
            .into_iter()
            .chain([PageId::SingleScreen, PageId::Controls, PageId::Advanced, PageId::TestReport])
            .flat_map(|id| rows(&program, id))
            .collect();
        let row = all.iter().find(|row| row.id == crate::rows::RowId::Setting(setting.key));
        let Some(Row { label, kind: Kind::Choice(choices, at), .. }) = row else { continue };
        assert!(setting.label.is_empty() || label == setting.label, "{label}");
        assert!(choices.iter().map(|(v, _)| v.as_str()).eq(setting.choices.iter().map(|(v, _)| *v)), "{kept}");
        assert!(setting.key == "slot" || choices.iter().map(|(_, w)| w.as_str()).eq(setting.choices.iter().map(|(_, w)| *w)), "{kept}");
        assert!(choices[*at].0 == value || setting.key == "overTabs", "{kept}");
        seen += 1;
    }
    assert!(seen >= 36, "only {seen} rows were looked at");
}

struct Player {
    program: StandIn,
    menus: Menus,
    now: u64,
}

impl Player {
    fn new() -> Player {
        let program = program(handheld());
        let menus = Menus::new(FLIP, &program).unwrap();
        Player { program, menus, now: 0 }
    }

    fn press(&mut self, buttons: &[u32]) -> &mut Player {
        for &button in buttons {
            for buttons in [0, 1 << button, 0] {
                self.now += 20;
                self.menus.pad(&Pad { buttons, ..Pad::default() }, self.now, &mut self.program);
                self.menus.show(&self.program);
            }
        }
        self
    }

    fn told(&mut self) -> Vec<Chosen> {
        std::mem::take(&mut self.program.told)
    }
}

const UP: u32 = 12;
const DOWN: u32 = 13;
const RIGHT: u32 = 15;
const A: u32 = 0;
const B: u32 = 1;
const X: u32 = 2;
const R1: u32 = 5;
const SELECT: u32 = 8;

#[test]
fn a_controller_alone_works_the_menu() {
    let mut p = Player::new();
    p.menus.open_menu();
    p.menus.show(&p.program);
    // The focus starts on Resume; leaving asks, with the focus on Cancel.
    p.press(&[A]);
    assert_eq!((p.menus.seen(), p.told()), (Seen::Nothing, vec![Chosen::Resume]));
    p.menus.open_menu();
    p.press(&[UP, UP, RIGHT, A, A]);
    assert_eq!((p.menus.seen(), p.told()), (Seen::Menu, vec![]));
    p.press(&[A, DOWN, A]);
    assert_eq!(p.told(), [Chosen::Resume, Chosen::Quit]);
    // Zoom is the second row of Display, and steps.
    p.menus.open_menu();
    p.press(&[R1, DOWN, RIGHT, RIGHT]);
    assert_eq!(p.program.settings.raw("sfp.made-up.zoom"), Some("2"));
    assert_eq!(p.told(), [Chosen::Setting("zoom"), Chosen::Setting("zoom")]);
    // Back goes one step at a time.
    p.press(&[DOWN, DOWN, A, B]);
    assert_eq!(p.menus.seen(), Seen::Menu);
    p.press(&[B]);
    assert_eq!((p.menus.seen(), p.told()), (Seen::Nothing, vec![Chosen::Resume]));
    assert_eq!(p.menus.faults(), []);
}

#[test]
fn a_tweak_left_on_a_value_that_recommends_another_asks_once() {
    let mut p = Player::new();
    p.menus.open_menu();
    let tweaks = rows(&p.program, PageId::Game).iter().position(|r| r.label == "Tweaks").unwrap();
    p.press(&vec![DOWN; tweaks]).press(&[A, DOWN, RIGHT, RIGHT]);
    assert_eq!(p.program.settings.raw("sfp.made-up.house.encounters"), Some("half"));
    assert_eq!(p.program.settings.raw("sfp.made-up.house.rewards"), None);
    // Leaving the row asks, with the focus on Yes; then the focus moves on.
    p.press(&[DOWN, A]);
    assert_eq!(p.program.settings.raw("sfp.made-up.house.rewards"), Some("on"));
    p.press(&[B, B]);
    assert_eq!(p.menus.seen(), Seen::Nothing);
}

#[test]
fn a_new_button_changes_places_with_the_old_one() {
    let mut p = Player::new();
    p.menus.open_menu();
    // Controls > Game buttons begins with A on a handheld.
    let row = rows(&p.program, PageId::Controls).iter().position(|r| r.label == "Game buttons").unwrap();
    p.press(&[R1, R1]).press(&vec![DOWN; row]).press(&[A, A, B]);
    assert_eq!(p.program.pad.codes("A").collect::<Vec<_>>(), ["1"]);
    assert_eq!(p.program.pad.codes("C").collect::<Vec<_>>(), ["2"]);
    assert!(p.program.settings.raw("sfp.pad").is_some());
    // Select cancels, and B is Back again.
    p.press(&[A, SELECT, B]);
    assert_eq!(p.program.pad.codes("A").collect::<Vec<_>>(), ["1"]);
}

#[test]
fn the_list_plays_and_removes_only_after_asking() {
    let mut p = Player::new();
    p.menus.open_list(&p.program);
    p.menus.show(&p.program);
    p.press(&[A]);
    assert_eq!(p.told(), [Chosen::Play("cinder-road".into(), 0)]);
    // A game with two copies asks which.
    p.press(&[UP, UP, A, DOWN, A]);
    assert_eq!(p.told(), [Chosen::Play("amber-coast".into(), 1)]);
    // Remove, then the second question, which starts on Cancel.
    p.press(&[X, A, A]);
    assert_eq!(p.told(), []);
    p.press(&[X, A, UP, UP, A, DOWN, A]);
    assert_eq!(p.told(), [Chosen::Remove { game: "amber-coast".into(), saves_too: true }]);
    // The files of the ROM folder: tick one below the open folder and add it.
    p.press(&[SELECT, A, A, A, DOWN, A, 9]);
    assert!(matches!(&p.told()[..], [Chosen::Add(files)] if files.len() == 1 && files[0].starts_with("Europe/")));
    assert_eq!(p.menus.faults(), []);
}

#[test]
fn a_full_atlas_is_emptied_for_the_page_shown() {
    let mut p = Player::new();
    p.menus.open_menu();
    // The saved states, with their pictures.
    p.press(&[DOWN, DOWN, DOWN, DOWN, A]);
    let whole = p.menus.drawn().0.shapes.len();
    while !p.menus.ui.is_full() {
        p.menus.ui.add_picture(1024, 8, |_, _| [0; 4]);
    }
    p.menus.show(&p.program);
    assert!(!p.menus.ui.is_full());
    assert_eq!(p.menus.drawn().0.shapes.len(), whole);
}

#[test]
fn a_message_is_seen_without_any_games() {
    let mut p = Player::new();
    p.program.facts.list.games.clear();
    p.menus.open_list(&p.program);
    p.program.facts.list.line = "quest.bin could not be opened.".into();
    p.menus.facts_changed(&p.program);
    p.menus.show(&p.program);
    let said = p.menus.ui.said();
    assert!(said.contains("Add games") && said.contains("quest.bin could not be opened."));
}

#[test]
fn a_scrolled_list_of_files_follows_the_news() {
    let mut p = Player::new();
    p.menus.open_list(&p.program);
    p.press(&[SELECT, A, A]);
    let (x, y) = (FLIP.width / 2.0, FLIP.height / 2.0);
    p.menus.down(x, y, 0.0, false, &mut p.program);
    p.menus.moves(x, y - 200.0, 0.02);
    assert!(p.menus.stale());
    p.menus.show(&p.program);
    assert!(p.menus.ui.said().contains("Made-up Quest") && !p.menus.ui.said().contains("No game file"));
    p.program.facts.folder.files.clear();
    p.menus.facts_changed(&p.program);
    p.menus.show(&p.program);
    assert!(p.menus.ui.said().contains("No game file"));
}

#[test]
fn a_mouse_that_stays_on_a_row_asks_for_no_drawing() {
    let mut p = Player::new();
    p.menus.open_menu();
    p.menus.show(&p.program);
    let [x, y, ..] = p.menus.ui.rect(&crate::draw::Act::Row(1)).unwrap();
    p.menus.hover(x + 5.0, y + 5.0, &mut p.program);
    assert!(p.menus.stale());
    p.menus.show(&p.program);
    p.menus.hover(x + 9.0, y + 5.0, &mut p.program);
    assert!(!p.menus.stale());
}

/// Every crate in the app must be under Licences with a text, and About must not name a file.
#[test]
fn the_licences_of_all_that_is_in_the_app_can_be_read() {
    let tree = |target: &str| {
        let words = ["tree", "--offline", "--locked", "-p", "mdcompanion", "--target", target, "-e", "normal,no-proc-macro", "--prefix", "none", "--format", "{p}"];
        let out = std::process::Command::new(env!("CARGO")).args(words).current_dir(env!("CARGO_MANIFEST_DIR")).output().unwrap();
        assert!(out.status.success(), "{}", String::from_utf8_lossy(&out.stderr));
        String::from_utf8(out.stdout).unwrap()
    };
    let mut crates = 0;
    for line in ["aarch64-linux-android", "x86_64-pc-windows-msvc", "x86_64-unknown-linux-gnu"].map(tree).concat().lines() {
        let mut parts = line.split(' ');
        let (Some(name), Some(version), rest) = (parts.next(), parts.next(), parts.next()) else { continue };
        // Our own crates have a path here.
        if rest.is_some_and(|rest| rest != "(*)") {
            continue;
        }
        let known = format!("{name} {}", version.trim_start_matches('v'));
        assert!(WORKS.iter().any(|work| work.name == known), "{known} is missing: run tools/licences.mjs");
        crates += 1;
    }
    assert!(crates > 60, "{crates}");
    for work in WORKS.iter() {
        let words = |block: &Block| if let Block::Words(words) = block { words.len() } else { 0 };
        assert!(!work.licence.is_empty() && work.words().iter().map(words).sum::<usize>() > 500, "{}", work.name);
    }
    let program = program(handheld());
    let about = View { program: &program, facts: program.facts(), asking: None, waiting: None, screen: (1920, 1080) }.page(PageId::About);
    assert!(!format!("{:?}", about.text).contains(".txt") && !format!("{:?}", about.text).contains(".md"));
}

/// Reads the longest text to its end with the controller alone, in the menu and beside the list.
#[test]
fn a_licence_is_read_to_its_end_with_a_controller() {
    let mut p = Player::new();
    p.menus.open_menu();
    let row = rows(&p.program, PageId::Advanced).iter().position(|r| r.label == "About").unwrap();
    p.press(&[R1, R1, R1]).press(&vec![DOWN; row]).press(&[A, A, A]);
    let end = |p: &mut Player| {
        let mut presses = 0;
        let mut before = p.menus.text_seen();
        assert_eq!(before.0, 0.0, "it does not begin at its top");
        loop {
            p.press(&[DOWN]);
            let now = p.menus.text_seen();
            if now.0 == before.0 {
                break;
            }
            (before, presses) = (now, presses + 1);
            assert!(presses < 1000, "it has no end");
        }
        assert!(before.1 > 3000.0 && before.1 - before.0 < 1.0, "{before:?}");
        presses
    };
    println!("{} presses in the menu", end(&mut p));
    p.press(&[B]);
    let begun = std::time::Instant::now();
    p.press(&[A]);
    println!("opened again in {:?}, laid out six times", begun.elapsed());
    p.menus.close();
    p.menus.open_list(&p.program);
    // Menu, About, Licences, the first.
    p.press(&[SELECT, DOWN, DOWN, DOWN, A, A, A]);
    println!("{} presses beside the list", end(&mut p));
    // Back to the licences, to About, and to the games.
    p.press(&[B, B, B, A]);
    assert!(matches!(&p.told()[..], [Chosen::Play(..)]));
    assert_eq!(p.menus.faults(), []);
}
