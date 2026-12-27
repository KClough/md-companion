// SPDX-License-Identifier: GPL-3.0-only
//! A text box with an on-screen keyboard of its own, for touch and for a controller. It is shown in place of the page.
//! Hardware keyboards and the system's on-screen keyboard write into it too.

use crate::surface::Act;
use mdui::Page;

/// What the player is asked to write.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Question {
    pub title: String,
    pub hint: String,
    /// What the box begins with.
    pub text: String,
    pub longest: usize,
    /// The characters it takes; empty: all.
    pub letters: String,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Key {
    Letter(char),
    /// A key of the text box, named by its capital, so that the focus stays on it when the case changes.
    Shown(char),
    /// Between capitals and small letters.
    Case,
    Delete,
    Done,
    Cancel,
    /// To the system's on-screen keyboard.
    System,
}

const LINES: [&str; 5] = ["ABCDEFGHIJ", "KLMNOPQRST", "UVWXYZ", "1234567890", ".,!?'-:/()"];

pub(crate) struct TextBox {
    pub question: Question,
    pub text: String,
    /// The program asked, not the game's pages.
    pub program: bool,
    /// The player has begun to write. From then on a hardware keyboard writes here instead of playing.
    pub begun: bool,
    capitals: bool,
}

impl TextBox {
    pub fn new(question: Question, program: bool) -> TextBox {
        let mut new = TextBox { text: String::new(), program, begun: !program, capitals: true, question };
        let text = new.question.text.clone();
        new.set(&text);
        new
    }

    /// The character as the box takes it: a capital where there are no small letters, a point for a comma in a number.
    fn fit(&self, letter: char) -> Option<char> {
        let all = &self.question.letters;
        let takes = |c: &char| !c.is_control() && (all.is_empty() || all.contains(*c));
        [Some(letter), letter.to_uppercase().next(), (letter == ',').then_some('.')].into_iter().flatten().find(takes)
    }

    fn write(&mut self, letter: char) {
        if self.text.chars().count() < self.question.longest {
            self.text.extend(self.fit(letter));
        }
    }

    pub fn set(&mut self, text: &str) {
        self.text.clear();
        text.chars().for_each(|c| self.write(c));
    }

    fn shown(&self, letter: char) -> char {
        if self.capitals { letter } else { letter.to_ascii_lowercase() }
    }

    pub fn key(&mut self, key: Key) {
        self.begun = true;
        match key {
            Key::Letter(letter) => self.write(letter),
            Key::Shown(letter) => {
                self.write(self.shown(letter));
                // A sentence goes on in small letters.
                self.capitals &= !letter.is_alphabetic() || self.fit('a') != Some('a');
            }
            Key::Case => self.capitals = !self.capitals,
            Key::Delete => drop(self.text.pop()),
            Key::Done | Key::Cancel | Key::System => {}
        }
    }

    pub fn page<A: Clone>(&self, p: &mut Page<Act<A>>, system: bool) {
        let press = |p: &mut Page<Act<A>>, class: &str, words: &str, key: Key| {
            p.button(&["tb-key", class], Act::Write(key), |p| p.text(words));
        };
        p.el("div", &["tb"], |p| {
            p.say("div", &["tb-title"], &self.question.title);
            let shown = |p: &mut Page<Act<A>>| p.text(&format!("{}_", self.text));
            if system {
                p.button(&["tb-text"], Act::Write(Key::System), shown);
            } else {
                p.el("div", &["tb-text"], shown);
            }
            if !self.question.hint.is_empty() {
                p.say("div", &["tb-hint"], &self.question.hint);
            }
            for line in LINES {
                let keys: Vec<char> = line.chars().filter(|c| self.fit(self.shown(*c)).is_some_and(|own| own != '.' || *c == '.')).collect();
                if !keys.is_empty() {
                    p.el("div", &["tb-line"], |p| keys.iter().for_each(|c| press(p, "", &self.shown(*c).to_string(), Key::Shown(*c))));
                }
            }
            p.el("div", &["tb-line"], |p| {
                if self.fit('a') == Some('a') {
                    press(p, "", if self.capitals { "abc" } else { "ABC" }, Key::Case);
                }
                if self.fit(' ').is_some() {
                    press(p, "wide", "Space", Key::Letter(' '));
                }
                press(p, "", "Delete", Key::Delete);
                press(p, "", "Cancel", Key::Cancel);
                press(p, "tb-done", "Done", Key::Done);
            });
        });
    }
}

pub(crate) const STYLE: &str = "
.tb { height: 100%; display: flex; flex-direction: column; gap: calc(var(--mm) * 1.2); }
.tb-title { flex: none; font-size: calc(var(--mm) * 5); }
.tb-hint { flex: none; font-size: calc(var(--mm) * 4); }
.tb-text { flex: none; box-sizing: border-box; height: calc(var(--mm) * 12); display: flex; align-items: center; justify-content: flex-start; padding: 0 calc(var(--mm) * 2); border: 1px solid #5a74b8; border-radius: calc(var(--mm) * 1.4); background: #12151c; color: #fff; font-size: calc(var(--mm) * 6); }
.tb-line { flex: 1 1 0; min-height: 0; display: flex; gap: calc(var(--mm) * 1.2); }
.tb-key { flex: 1 1 0; min-width: 0; display: flex; align-items: center; justify-content: center; border: 1px solid #2b3242; border-radius: calc(var(--mm) * 1.4); background: #171c26; color: #dfe4ec; font-size: calc(var(--mm) * 5); padding: 0; }
.tb-key.wide { flex: 2 1 0; }
.tb-key.tb-done { border-color: #e8c170; }
";

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{Console, Entry, Game, Kept, Room, Shown, Style, Surface};
    use mdui::{memory::Canvas, Screen, Way};

    /// A page with one button, which asks for a note.
    #[derive(Default)]
    struct Note {
        asks: bool,
        note: String,
    }

    impl Game for Note {
        type Ask = ();
        const STYLE: Style = Style { sheets: &[], letters: [4.5, 4.5], look: &[] };
        fn after_frame(&mut self, _: &Console, _: &mut Kept) {}
        fn entries(&self) -> Vec<Entry> {
            vec![Entry::new("note", "Note")]
        }
        fn page<'a>(&'a self, _: &str, _: Room<'a>, p: &mut Page<'a, Act<()>>) {
            p.button(&[], Act::Do(()), |p| p.text(&self.note));
        }
        fn ask(&mut self, _: (), _: &mut Kept) -> Option<&'static str> {
            self.asks = true;
            None
        }
        fn question(&mut self) -> Option<Question> {
            let question = Question { title: "Pin at 12, 7".into(), text: "Tra".into(), longest: 40, ..Question::default() };
            std::mem::take(&mut self.asks).then_some(question)
        }
        fn answered(&mut self, text: &str, _: &mut Kept) {
            self.note = text.into();
        }
    }

    /// The box is used with a controller alone. With MDC_OUT=<folder> its picture is written there.
    #[test]
    fn a_note_is_written_with_a_controller() {
        let screen = Screen { width: 1240.0, height: 1080.0, unit: 8.13, ratio: 2.23 };
        let mut pages = Surface::new(Note::default(), screen, Kept::default()).unwrap();
        pages.show(0.0);
        pages.did(mdui::Did::Pressed(Act::Do(())), 0.0);
        assert_eq!(pages.writes(), Some(("Tra", false, true)));
        pages.show(0.0);
        pages.way(Way::Down, 0.0);
        // Along the lines, to and fro, to the letter P.
        let line = [[Way::Right; 10], [Way::Left; 10]].concat().into_iter().chain([Way::Down]);
        for way in std::iter::repeat_n(line, 8).flatten() {
            pages.show(0.0);
            if matches!(pages.ui().focused(), Some(Act::Write(Key::Shown('P')))) {
                break;
            }
            pages.way(way, 0.0);
        }
        Shown::write(&mut pages, Key::Case);
        pages.show(0.0);
        pages.choose(0.0);
        assert_eq!(pages.writes().map(|(text, ..)| text), Some("Trap"));
        pages.show(0.0);
        if let Some(folder) = std::env::var_os("MDC_OUT") {
            let mut canvas = Canvas::new(1240, 1080);
            let (list, atlas) = pages.drawn();
            canvas.draw(list, atlas);
            let pixels: Vec<u8> = canvas.pixels.chunks(4).flat_map(|p| [p[0], p[1], p[2]]).collect();
            std::fs::write(std::path::Path::new(&folder).join("box.ppm"), [b"P6 1240 1080 255\n", &pixels[..]].concat()).unwrap();
        }
        Shown::write(&mut pages, Key::Done);
        assert_eq!((pages.writes(), pages.game.note.as_str()), (None, "Trap"));
    }

    #[test]
    fn the_box_takes_only_the_letters_there_are() {
        let name = Question { text: "Max".into(), longest: 6, letters: "ABCDEFGHIJKLMNOPQRSTUVWXYZ".into(), ..Question::default() };
        let mut text = TextBox::new(name, true);
        assert_eq!((text.text.as_str(), text.begun), ("MAX", false));
        [Key::Letter('i'), Key::Letter('!'), Key::Letter('b'), Key::Delete].into_iter().for_each(|key| text.key(key));
        assert_eq!((text.text.as_str(), text.begun), ("MAXI", true));
        text.set("much too long");
        assert_eq!(text.text, "MUCHTO");
        let mut note = TextBox::new(Question { longest: 40, ..Question::default() }, false);
        "Trap, é".chars().for_each(|c| note.key(Key::Letter(c)));
        assert_eq!(note.text, "Trap, é");
        let mut amount = TextBox::new(Question { longest: 5, letters: "0123456789.".into(), ..Question::default() }, true);
        amount.set("7,5");
        assert_eq!(amount.text, "7.5");
    }
}
