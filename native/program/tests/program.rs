// SPDX-License-Identifier: GPL-3.0-only
//! Tests of the settings, the controls, the library and the game list. All games here are made up.

mod common;

use common::Card;
use mdprogram::gamelist::{self, Effect, Entry, GameList, Mode, PlayClock, Press};
use mdprogram::keys::{Bound, Keymap, Nav, Navigator, Pad, PanelButtons, Places, System, SystemButtons};
use mdprogram::library::{self, Folder, Library, RomFile, RomFolder};
use mdprogram::rewind::Rewind;
use facts::{Build, Cartridge, Choice, File, Game, Listed, Patch, Sample, Table};
use mdprogram::rom::{self, Console, Facts};
use mdprogram::settings::{self, Device, GameTraits, Page, Settings, Shape};
use mdprogram::speed::Fast;
use mdprogram::tweaks::{self, Choosing, Suggest, Tweak};
use mdprogram::{packed, portable, store::Trouble};

fn traits(id: &str) -> GameTraits {
    GameTraits { id: id.into(), wide: true, ..Default::default() }
}

const PC: Device = Device { handheld: false, touch_first: false, second_display: false, a_right: false };
const DUO: Device = Device { handheld: true, touch_first: true, second_display: true, a_right: false };

#[test]
fn settings_of_an_older_version_stay() {
    let card = Card::default();
    let kept = r#"{"sfp.volume":"0.25","sfp.zoom":"4","sfp.dune.zoom":"2","sfp.effect":"later-one","sfp.unheard":"x","psc.lastGame":"dune"}"#;
    card.put("settings.json", kept.as_bytes(), 1);
    card.put("records.json", br#"{"psc.timePlayed":"{\"dune\":60}"}"#, 1);
    let mut store = card.store();
    let (mut s, troubles) = Settings::load(&store);
    assert!(troubles.is_empty());
    let (dune, other) = (traits("dune"), traits("other"));
    assert_eq!((s.get("volume", &dune, PC), s.get("zoom", &dune, PC), s.get("zoom", &other, PC)), ("0.25".into(), "2".into(), "4".into()));
    assert_eq!(s.get("effect", &dune, PC), "none");
    assert!(s.set("view", "original", &dune) && !s.set("view", "sideways", &dune));
    assert_eq!(s.get("view", &other, PC), "fill");
    s.add_played("dune", 30.0);
    for (file, bytes) in s.to_write() {
        store.set(file, &bytes).unwrap();
    }
    assert!(s.to_write().is_empty());
    let (s, _) = Settings::load(&card.store());
    assert_eq!((s.raw("sfp.dune.view"), s.raw("sfp.unheard"), s.raw("sfp.effect")), (Some("original"), Some("x"), Some("later-one")));
    assert_eq!(s.time_played()["dune"], 90.0);

    // A damaged file is reported, and not overwritten with default values.
    card.put("settings.json", b"{", 1);
    let (mut s, troubles) = Settings::load(&card.copy().store());
    assert!(matches!(troubles[..], [("settings.json", Trouble::Damaged)]));
    s.set("volume", "1", &dune);
    assert!(s.to_write().is_empty());
}

#[test]
fn starting_values_by_game_and_device() {
    let s = Settings::default();
    let plain = GameTraits { id: "rom-1".into(), ..Default::default() };
    assert_eq!((s.get("view", &plain, PC), s.get("shape", &plain, PC), s.get("filter", &plain, PC)), ("original".into(), "tv".into(), "sharp-bilinear".into()));
    assert_eq!((s.get("shape", &plain, DUO), s.get("filter", &plain, DUO)), ("square".into(), "sharp".into()));
    let game = GameTraits { speed_steps: true, taps_with_touch: true, squares: true, defaults: vec![("zoom".into(), "4".into())], ..traits("g") };
    let get = |key, device| s.get(key, &game, device);
    assert_eq!((get("fastButton", PC), get("menuinput", PC), get("menuinput", DUO), get("zoom", PC)), ("steps".into(), "off".into(), "on".into(), "4".into()));
    assert_eq!((get("overTabs", PC), get("overTabs", DUO), get("secondScreen", DUO), get("secondScreen", PC)), ("on".into(), "off".into(), "auto".into(), "off".into()));

    let mut s = Settings::default();
    s.first_start(DUO, true);
    assert_eq!(s.get("secondScreen", &game, PC), "auto", "it does not change when a screen goes");
    s.set_panels_place("beside", &game, Shape::Handheld, true);
    assert_eq!((s.panels_place(&game, Shape::Handheld, DUO, true), s.layout("g", Shape::Monitor)), ("beside".into(), "hidden"));
}

#[test]
fn the_list_of_settings_in_words_is_whole() {
    let words = include_str!("../SETTINGS.txt").replace("\r\n", "\n");
    for s in settings::ALL {
        let choices: Vec<_> = s.choices.iter().map(|(value, label)| format!("{label} `{value}`")).collect();
        let choices = match s.key {
            "slot" => "0 `0` to 11 `11`".into(),
            "zoom" | "hudZoom" => "Auto `0`, 1x `1` to 12x `12`".into(),
            "worldZoomLevel" => "1x `1` to 12x `12`".into(),
            "tallGap" => "None `0`, 4 lines `4` to 64 lines `64`, by fours".into(),
            _ => choices.join(", "),
        };
        let label = if s.label.is_empty() { "(the game's own words)" } else { s.label };
        let row = format!("| {} | {label} | `{}` | {choices} |", s.page.path(), Settings::kept_as(s, &traits("<game>")));
        assert!(words.contains(&row), "missing: {row}");
    }
    assert_eq!(settings::setting("console").page, Page::Advanced);
}

#[test]
fn the_text_beside_the_program() {
    let beside = std::path::Path::new("place");
    let first = portable::first_text();
    let read = portable::read(&first, beside);
    assert_eq!((read.folders[1].clone(), read.starting.len(), read.skipped.len()), (beside.join("Saves"), 9, 0));
    let text = "# mine\r\n[Folders]\r\nSaves = other place\r\nx y\r\n[defaults]\r\nvolume=1\r\neffect = no\r\n[later]\r\nz = 1\r\n";
    let read = portable::read(text, beside);
    assert_eq!(read.folders[1], beside.join("other place"));
    assert_eq!(read.skipped, ["line 4: x y", "line 7: effect = no"]);
    let changed = portable::with_line(text, "folders", "roms", "D");
    assert_eq!(portable::with_line(&changed, "defaults", "volume", "0"), "# mine\n[Folders]\nSaves = other place\nroms = D\nx y\n[defaults]\nvolume = 0\neffect = no\n[later]\nz = 1\n");
    let mut s = Settings::default();
    s.start_with(read.starting);
    assert_eq!(s.get("volume", &traits("g"), PC), "1");
    s.set("volume", "0.25", &traits("g"));
    assert_eq!(s.get("volume", &traits("g"), PC), "0.25");
}

const fn choice(value: &'static str, label: &'static str, suggest: Option<Suggest>) -> Choice {
    Choice { value, label, suggest, patch: Patch { id: "", edits: &[] }, moves: false }
}
const fn tweak(id: &'static str, label: &'static str, choices: &'static [Choice]) -> Tweak {
    Tweak { id, label, normal: "Normal", hint: "", six_button: false, pad: Table(&[]), keys: Table(&[]), choices }
}
const TWO: Option<Suggest> = Some(Suggest { rule: "pay", value: "on" });
static TWEAKS: [Tweak; 2] = [
    tweak("fights", "Fights", &[choice("on", "Off", None), choice("half", "Half", TWO)]),
    tweak("pay", "Pay", &[choice("on", "x2", None)]),
];
static GAME: Game = Game {
    id: "made-up", title: "Made Up", six_button: false, speed_steps: false, tall_table: false,
    button_names: Table(&[]), touch_names: Table(&[]), right_stick: Table(&[]), title_buttons: &[], buttons_help: None,
    pad: Table(&[]), keys: Table(&[]), settings: Table(&[]), save: None, no_save: false, eeprom: None,
};
static LISTED: Listed = Listed { id: "made-up", level: Some("Supported"), wide: true, taps: false, typing: false, pages: true, squares: false };

#[test]
fn tweaks_are_off_until_chosen() {
    let (mut s, game) = (Settings::default(), traits("g"));
    s.set_raw("sfp.g.house.pay", Some("x9"));
    assert!(tweaks::on(&TWEAKS, &s, &game, &[]).is_empty());
    TWEAKS[0].set("half", &mut s, &game);
    let on: Vec<_> = tweaks::on(&TWEAKS, &s, &game, &[]).iter().map(|(t, c)| (t.id, c.value)).collect();
    assert_eq!(on, [("fights", "half")]);
    assert!(tweaks::on(&TWEAKS, &s, &game, &["fights"]).is_empty());
    let (title, other, value) = tweaks::question(&TWEAKS, &TWEAKS[0], "off", &s, &game).unwrap();
    assert_eq!(title, "Also set Pay to x2? (recommended)");
    other.set(value, &mut s, &game);
    assert!(tweaks::question(&TWEAKS, &TWEAKS[0], "off", &s, &game).is_none());
}

#[test]
fn keys_and_buttons() {
    let none = Places::new();
    let mut keys = Keymap::keys(false, &none);
    assert_eq!(keys.action("Space"), Some("A"));
    assert_eq!(keys.bind("A", 0, "KeyX"), Bound::Done(Some(("B".into(), "KeyZ".into()))));
    assert!(matches!(keys.bind("A", 0, "Escape"), Bound::Refused(_)));
    let kept = keys.to_keep().unwrap();
    assert_eq!(kept, r#"{"A":["KeyX","KeyA","Space"],"B":["KeyZ","KeyS"]}"#);
    // In a six-button game the player's choices win over its default layout.
    let six = keys.over(Keymap::keys(true, &none));
    assert_eq!((six.action("KeyA"), six.action("KeyS"), six.action("KeyD")), (Some("A"), Some("B"), Some("Z")));
    assert_eq!(six.over(Keymap::keys(false, &none)).to_keep().unwrap(), kept);
    keys.reset();
    assert!(keys.is_normal());

    let mut pad = Keymap::pad(true, &none);
    assert_eq!((pad.action("1"), pad.action("0"), pad.action("3")), (Some("B"), Some("C"), Some("A")));
    // Select stays with the menu, even when another button takes its place there.
    assert_eq!(pad.bind("menu", 0, "5"), Bound::Done(Some(("fast".into(), String::new()))));
    pad.load(Some(r#"{"fast":["99"],"rewind":[7],"save":["10"],"nothing":["1"]}"#));
    assert_eq!((pad.action("5"), pad.action("4"), pad.action("10")), (Some("fast"), Some("rewind"), Some("save")));

    let held = |buttons: &[u32]| buttons.iter().map(|b| 1 << b).sum::<u32>();
    let mut system = SystemButtons::default();
    assert_eq!(system.update(held(&[8]), false), (None, true));
    assert_eq!(system.update(held(&[8, 5]), false).0, Some(System::SaveState));
    assert_eq!(system.update(held(&[8, 5]), false).0, None);
    assert_eq!(system.update(0, false), (None, false));
    system.update(held(&[8]), false);
    assert_eq!(system.update(0, false).0, Some(System::Select));
    system.update(held(&[8]), false);
    assert_eq!(system.update(held(&[8, 9]), false), (Some(System::Menu), true));
    assert_eq!(system.update(held(&[9]), false), (None, true));

    let mut panels = PanelButtons::default();
    let steps: Vec<i32> = [(true, false), (true, true), (false, true), (false, false), (false, true), (false, false)].map(|(l, r)| panels.update(l, r)).into();
    assert_eq!(steps, [0, 0, 0, 0, 0, 1]);

    let mut nav = Navigator::default();
    let down = Pad { left: (0.0, 1.0), buttons: held(&[0]), ..Default::default() };
    nav.reset(&down);
    assert!(nav.update(&down, 0).is_empty());
    nav.update(&Pad::default(), 10);
    assert_eq!(nav.update(&down, 20), [Nav::Down, Nav::Choose]);
    assert!(nav.update(&down, 399).is_empty());
    assert_eq!(nav.update(&down, 400), [Nav::Down]);
}

const SIZE: usize = 0x8000;

fn rom(serial: &str, title: &str, region: &str) -> Vec<u8> {
    let mut rom: Vec<u8> = (0..SIZE).map(|i| (i * 7 % 251) as u8).collect();
    rom[0x100..0x200].fill(b' ');
    for (at, text) in [(0x100, "SEGA GENESIS"), (0x150, title), (0x180, serial), (0x1f0, region)] {
        rom[at..at + text.len()].copy_from_slice(text.as_bytes());
    }
    let sum = rom[0x200..].chunks(2).fold(0u16, |s, w| s.wrapping_add(u16::from_be_bytes([w[0], w[1]])));
    rom[0x18e..0x190].copy_from_slice(&sum.to_be_bytes());
    rom
}

fn facts(verified: &[u8], europe: &[u8]) -> Vec<Facts> {
    let leak = |s: String| -> &'static str { s.leak() };
    let core = leak(rom::core_fingerprint(europe, SIZE).unwrap());
    let build = Build { core, size: SIZE as u32, name: "Europe, revision 01", layout: "other", extras: None };
    let file = File { sha1: leak(rom::sha1(verified)), version: Some("US"), crc32: None, region: None, refused: None };
    let code = verified[0x400..0x408].iter().map(|b| format!("{b:02x}")).collect();
    let cartridge = Cartridge {
        title: "Made Up",
        codes: &["MK-9999"],
        other_codes: &["1303"],
        size: SIZE as u32,
        files: vec![file].leak(),
        builds: vec![build].leak(),
        layout_of: Some("US"),
        layout_samples: vec![Sample { at: 0x400, hex: leak(code) }].leak(),
        runs: "runs",
        needs: None,
    };
    let game = Facts { game: &GAME, cartridges: vec![cartridge].leak(), tweaks: &TWEAKS, listed: &LISTED };
    assert_eq!(game.features(true), ["Widescreen", "Tweaks", "Second screen"]);
    vec![game]
}

#[test]
fn which_game_a_file_is() {
    let us = rom("GM MK-9999 -00", "MADE  UP", "U");
    let mut europe = rom("GM 1303 -01", "MADE UP", "E");
    europe[0x400] ^= 1;
    let games = facts(&us, &europe);
    let look = |rom: &[u8]| rom::classify(&games, rom).unwrap();
    let copy = look(&us);
    assert_eq!((copy.id.as_str(), copy.note.as_str(), copy.extras, copy.rank), ("made-up", "", true, 2.0));
    let mut overdump = europe.clone();
    overdump.extend([0xff; 64]);
    let copy = look(&overdump);
    assert_eq!((copy.id.as_str(), copy.note.as_str(), copy.extras), ("made-up", "Europe, revision 01, no widescreen or Tweaks", false));
    // A translation leaves the sampled code where it was.
    let mut translated = us.clone();
    translated[0x2000] ^= 1;
    assert_eq!((look(&translated).id.as_str(), look(&translated).note.as_str(), look(&translated).extras), ("made-up", "US version", true));
    translated[0x400] ^= 1;
    let copy = look(&translated);
    assert_eq!((copy.game, copy.title.as_str(), copy.note.as_str()), (None, "MADE UP", "Made Up, a changed copy: plays without widescreen or Tweaks"));
    assert_eq!(look(&rom("GM 13034 -01", "OTHER", "J")).game, None);
    assert!(rom::classify(&games, &[0; 0x400]).is_err());
    assert_eq!((Console::choose(None, &europe, "auto"), Console::choose(None, &europe, "60")), (Console::Europe, Console::Overseas));
    // The mark ignores the header and the padding.
    assert_eq!(rom::copy_mark(&europe), rom::copy_mark(&overdump));
    assert_ne!(rom::copy_mark(&us), rom::copy_mark(&translated));

    let mut smd = vec![0; 0x200];
    (smd[8], smd[9]) = (0xaa, 0xbb);
    for block in us.chunks(0x4000) {
        smd.extend(block.iter().skip(1).step_by(2).chain(block.iter().step_by(2)));
    }
    assert!(rom::cartridge(&smd) == us);
}

fn zip(files: &[(&str, &[u8], bool)]) -> Vec<u8> {
    let (mut out, mut table) = (Vec::new(), Vec::new());
    for (name, bytes, packed) in files {
        let data = if *packed { miniz_oxide::deflate::compress_to_vec(bytes, 6) } else { bytes.to_vec() };
        let at = out.len() as u32;
        let mut fields = vec![20, 0, 0, 0, if *packed { 8 } else { 0 }, 0, 0, 0, 0, 0];
        for n in [crc32fast::hash(bytes), data.len() as u32, bytes.len() as u32] {
            fields.extend(n.to_le_bytes());
        }
        fields.extend((name.len() as u16).to_le_bytes());
        fields.extend([0, 0]);
        out.extend(b"PK\x03\x04".iter().chain(&fields).chain(name.as_bytes()).chain(&data));
        table.extend(b"PK\x01\x02\x14\x00".iter().chain(&fields).chain(&[0; 10]));
        table.extend(at.to_le_bytes().iter().chain(name.as_bytes()));
    }
    let at = out.len() as u32;
    out.extend(&table);
    out.extend(b"PK\x05\x06\0\0\0\0");
    out.extend([files.len() as u16; 2].iter().flat_map(|n| n.to_le_bytes()));
    out.extend([table.len() as u32, at].iter().flat_map(|n| n.to_le_bytes()));
    out.extend([0, 0]);
    out
}

fn seven(files: &[(&str, &[u8])]) -> Vec<u8> {
    let mut writer = sevenz_rust2::ArchiveWriter::new(std::io::Cursor::new(Vec::new())).unwrap();
    for (name, bytes) in files {
        writer.push_archive_entry(sevenz_rust2::ArchiveEntry::new_file(name), Some(*bytes)).unwrap();
    }
    writer.finish().unwrap().into_inner()
}

#[test]
fn archives() {
    let (a, b) = (rom("X-1", "ONE", "U"), vec![7; 3000]);
    for archive in [zip(&[("in/a.md", &a, true), ("b.txt", &b, false)]), seven(&[("in/a.md", &a), ("b.txt", &b)])] {
        let names: Vec<_> = packed::list(&archive).unwrap().into_iter().map(|e| (e.name, e.size)).collect();
        assert_eq!(names, [("in/a.md".to_string(), SIZE as u64), ("b.txt".into(), 3000)]);
        assert!(packed::read(&archive, "in/a.md").unwrap() == a && packed::read(&archive, "b.txt").unwrap() == b);
        assert!(packed::read(&archive, "c").is_err());
        let mut all = Vec::new();
        packed::read_each(&archive, &packed::list(&archive).unwrap(), &mut |entry, data| all.push((entry.name.clone(), data.unwrap())));
        assert!(all == [("in/a.md".to_string(), a.clone()), ("b.txt".into(), b.clone())]);
        // An archive cut short or changed gives an error or the right bytes, and never a panic.
        for at in (0..archive.len()).step_by(archive.len() / 60 + 1) {
            let mut changed = archive.clone();
            changed[at] ^= 0x41;
            for bytes in [&changed[..], &archive[..at]] {
                assert!(packed::read(bytes, "in/a.md").is_ok_and(|found| found == a) || packed::read(bytes, "in/a.md").is_err());
            }
        }
    }
}

/// Many small entries with the name of a large one before them must not each unpack the large one.
#[test]
fn a_name_that_comes_twice_in_an_archive_is_listed_once() {
    let bytes = zip(&[("a.md", b"the first", true), ("a.md", b"", false), ("b.md", b"another", false), ("a.md", b"third", false)]);
    let listed: Vec<_> = packed::list(&bytes).unwrap().into_iter().map(|e| (e.name, e.size)).collect();
    assert_eq!(listed, [("a.md".to_string(), 9), ("b.md".to_string(), 7)]);
    assert_eq!(packed::read(&bytes, "a.md").unwrap(), b"the first");
}

/// Their saves lie under these ids since 0.70.
#[test]
fn games_known_by_name_alone() {
    for (id, code, size) in [
        ("alien-storm", "GM 00001121-00", 0x80000),
        ("another-world", "GM T-70106 -00", 0x100000),
        ("columns", "GM 00054035-01", 0x20000),
        ("dr-robotniks-mean-bean-machine", "GM MK-1706 -00", 0x100000),
        ("prince-of-persia", "GM T-048286-00", 0x100000),
    ] {
        let mut copy = rom(code, "", "U");
        copy.resize(size, 0);
        assert_eq!(rom::classify(&[], &copy).unwrap().id, id);
        // A changed copy lay under its checksum in 0.70 too.
        copy[0x300] ^= 1;
        assert_eq!(rom::classify(&[], &copy).unwrap().id, rom::unknown_id(&copy));
    }
}

#[test]
fn a_folder_of_games() {
    let us = rom("GM MK-9999 -00", "MADE UP", "U");
    let europe = rom("GM 1303 -01", "MADE UP", "E");
    let games = facts(&us, &europe);
    let (plain, hack) = (rom("T-1", "THE ZOO OF III", "U"), rom("T-1", "HACKED", "U"));
    let folder = Folder(std::path::Path::new(env!("CARGO_TARGET_TMPDIR")).join(format!("roms-{}", std::process::id())));
    std::fs::create_dir_all(folder.0.join("more")).unwrap();
    let archive = zip(&[("The Zoo (U) [b1].bin", &hack, true), ("The Zoo (U) [!].bin", &plain, true), ("Other (Hack).bin", &europe[..0x300], true)]);
    for (name, bytes) in [("more/us.md", &us[..]), ("europe.gen", &europe), ("The Zoo.zip", &archive), ("notes.md", b"text"), ("photo.jpg", b"x")] {
        std::fs::write(folder.0.join(name), bytes).unwrap();
    }
    let listing = folder.list().unwrap();
    let mut library = Library::default();
    let open = library.refresh(&listing, "1");
    assert_eq!(open.len(), 4);
    for file in &open {
        library.look(file, &folder.read(&file.path).unwrap(), &games);
    }
    let found = library.games();
    assert_eq!(found.iter().map(|g| (g.id.starts_with("rom-"), g.title.as_str(), g.copies.len())).collect::<Vec<_>>(), [(false, "Made Up", 2), (true, "The Zoo of III", 1)]);
    assert_eq!(found[0].copies[0].0, "more/us.md");
    let (path, held) = &found[1].copies[0];
    assert!(library::open(held, &folder.read(path).unwrap()).unwrap() == plain);
    assert_eq!(library.refused().collect::<Vec<_>>(), [("notes.md", "not a Mega Drive ROM")]);
    // Stored and loaded again, the library opens nothing until a file or the app's version changes.
    library.leave_out("made-up", true);
    let mut library: Library = serde_json::from_slice(&library.to_write()).unwrap();
    assert!(library.games()[0].left_out);
    assert!(library.refresh(&listing, "1").is_empty());
    assert_eq!(library.refresh(&listing[..1], "2").len(), 1);
    assert_eq!(library.refresh(&listing[..1], "2").len(), 1, "it could not be read the first time");
    assert_eq!(library.games().len(), 1);
    assert!(!library::may_hold_game("x.md", 0) && library::may_hold_game("X.7Z", 9));
    assert!(folder.read("../x").is_err());
    let _ = RomFile { path: String::new(), size: 0 };
}

#[test]
fn the_game_list() {
    let entry = |id: &str, title: &str, level: &str| Entry { id: id.into(), title: title.into(), level: level.into(), ..Default::default() };
    let entries = vec![entry("a", "Aladdin", "Enhanced"), entry("b", "Bubsy II", "Supported"), entry("g", "The Great Dune", ""), entry("d", "Dune", "Enhanced"), entry("x", "X-Men 2", "")];
    let played = [("d".to_string(), 5.0), ("b".into(), 9.0)].into();
    let mut list = GameList::new(entries, Some("d"), played, Some("Supported"), None);
    assert_eq!((list.category(), list.selected().unwrap().id.as_str()), ("All", "d"));
    assert_eq!(list.categories(), [("All", 5), ("Enhanced", 2), ("Supported", 1)]);
    assert_eq!(list.letters(), ['A', 'B', 'G', 'D', 'X']);
    list.press(Press::PreviousLetter, false);
    assert_eq!(list.selected().unwrap().id, "g");
    list.press(Press::Search, false);
    list.press(Press::Choose, false);
    assert_eq!((list.mode, list.query()), (Mode::Letters, "A"));
    list.find("dune", true);
    assert_eq!(list.rows().map(|e| e.id.as_str()).collect::<Vec<_>>(), ["d", "g"]);
    assert_eq!(list.press(Press::Choose, false), Some(Effect::Play("d".into())));
    list.press(Press::Back, false);
    assert_eq!(list.selected().unwrap().id, "g");
    list.set_sort("recent");
    assert_eq!(list.rows().map(|e| e.id.as_str()).collect::<Vec<_>>(), ["b", "d", "a", "g", "x"]);
    list.press(Press::Up, true);
    assert_eq!(list.at, 0);
    list.press(Press::Up, false);
    assert_eq!(list.at, 4);
    list.press(Press::NextTab, false);
    assert_eq!((list.category(), list.rows().len()), ("Enhanced", 2));
    assert_eq!((gamelist::time_text(24_000.0), gamelist::time_text(0.0)), ("6:40".into(), String::new()));
    let mut clock = PlayClock::default();
    let counted = [(0, true), (20_000, true), (40_000, true), (900_000, true), (901_000, false)].map(|(at, on)| clock.tick(at, on));
    assert_eq!(counted, [0.0, 0.0, 40.0, 60.0, 1.0]);
}

#[test]
fn running_back() {
    let console = |n: u32| -> Vec<u8> { (0..4099u32).map(|i| if i % 97 == n % 97 || i < 8 { n as u8 } else { i as u8 }).collect() };
    let mut rewind = Rewind::default();
    rewind.push(&console(0), 0, "a");
    assert!(rewind.is_empty());
    rewind.set_length(0.5);
    for n in 0..1200 {
        let mut bytes = console(n);
        // The size of a state can change.
        bytes.truncate(if n < 1000 { 4098 } else { 4099 });
        rewind.push(&bytes, n * 2, if n < 1100 { "a" } else { "b" });
    }
    let mut n = 1199;
    loop {
        let (bytes, frame, tag) = rewind.newest().unwrap();
        assert!(bytes == console(n)[..if n < 1000 { 4098 } else { 4099 }] && frame == n * 2 && tag == if n < 1100 { "a" } else { "b" });
        if !rewind.step_back() {
            break;
        }
        n -= 1;
    }
    assert_eq!(n, 1200 - 899, "half a minute of every second frame");
    assert_eq!((mdprogram::rewind::label(2517), mdprogram::rewind::speed(3000.0), mdprogram::rewind::speed(60_000.0)), ("-0:42".into(), 4.0, 16.0));
}

#[test]
fn speed() {
    let mut fast = Fast::default();
    for (down, at) in [(true, 0), (false, 100), (true, 200), (false, 300)] {
        fast.button(down, true, at);
    }
    assert_eq!(fast.speed(true, 8.0, 1.0), 4.0);
    fast.button(true, true, 1000);
    fast.button(true, true, 1700);
    assert_eq!(fast.speed(true, 8.0, 1.0), 1.0);
    let mut fast = Fast::default();
    fast.button(true, false, 0);
    assert_eq!(fast.speed(false, 8.0, 1.0), 8.0);
    fast.stop();
    fast.button(true, false, 1);
    assert_eq!(fast.speed(false, 8.0, 1.0), 1.0);
}

#[test]
fn the_picture_of_a_state() {
    let (width, height) = (640, 448);
    let pixels: Vec<u8> = (0..width * height).flat_map(|i| if i % width < 320 { [200, 10, 0, 9] } else { [0, 0, 90, 9] }).collect();
    let bytes = mdprogram::picture::small_png(&pixels, width, height).unwrap();
    let mut reader = png::Decoder::new(std::io::Cursor::new(bytes)).read_info().unwrap();
    let mut out = vec![0; reader.output_buffer_size().unwrap()];
    let info = reader.next_frame(&mut out).unwrap();
    assert_eq!((info.width, info.height), (192, 134));
    assert_eq!((&out[..3], &out[out.len() - 3..]), (&[200, 10, 0][..], &[0, 0, 90][..]));
    assert!(mdprogram::picture::small_png(&pixels, 640, 449).is_err());
}
