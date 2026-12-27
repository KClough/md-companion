// SPDX-License-Identifier: GPL-3.0-only
//! The licence of the app and those of what it is built with, for Advanced > About > Licences. They are compiled in, so
//! that every device can show them without a separate file.

use crate::rows::Block;
use crate::words::strong;
use std::sync::LazyLock;

const OWN: &str = include_str!("../../licences/GPL-3.0.txt");
const NOTICES: &str = include_str!("../../NOTICES.txt");
/// Written by `tools/licences.mjs`: each work after `#work`, then the texts they share, each after `#text`.
const OTHERS: &str = include_str!("../../licences/others.txt");

pub struct Work {
    pub name: &'static str,
    /// Its licence in a few words.
    pub licence: &'static str,
    /// Who made it, and where it is from.
    about: Vec<&'static str>,
    texts: Vec<&'static str>,
}

pub static WORKS: LazyLock<Vec<Work>> = LazyLock::new(|| {
    let own = Work { name: "MD Companion", licence: "GPL-3.0-only", about: Vec::new(), texts: vec![OWN] };
    let notices = Work { name: "Notices", licence: "Code, letters and knowledge of others", about: Vec::new(), texts: vec![NOTICES] };
    [own, notices].into_iter().chain(others()).collect()
});

fn others() -> impl Iterator<Item = Work> {
    let (works, texts) = OTHERS.split_once("\n#text ").unwrap_or((OTHERS, ""));
    // Each text begins with its number, and they are in order.
    let texts: Vec<&str> = texts.split("\n#text ").map(|text| text.split_once('\n').map_or("", |(_, text)| text)).collect();
    works.split("\n#work ").skip(1).map(move |work| {
        let mut lines = work.lines().filter(|line| !line.is_empty());
        let name = lines.next().unwrap_or("");
        let (numbers, about): (Vec<&str>, Vec<&str>) = lines.partition(|line| line.starts_with("#texts "));
        let numbers = numbers.iter().flat_map(|line| line.split(' ').skip(1)).filter_map(|n| n.parse::<usize>().ok());
        let licence = about.first().and_then(|line| line.strip_prefix("Licence: ")).unwrap_or("");
        Work { name, licence, about, texts: numbers.filter_map(|n| texts.get(n - 1).copied()).collect() }
    })
}

impl Work {
    /// The whole text, a block for each paragraph.
    pub fn words(&self) -> Vec<Block> {
        let mut out: Vec<Block> = self.about.iter().map(|line| Block::Words(line.to_string())).collect();
        for (n, text) in self.texts.iter().enumerate() {
            if self.texts.len() > 1 {
                out.push(Block::Words(strong(&format!("Text {} of {}", n + 1, self.texts.len()))));
            }
            out.extend(paragraphs(text).into_iter().map(Block::Words));
        }
        out
    }
}

/// Joins the lines of each paragraph, which were wrapped for a narrow page. Copyright lines and list items stay apart.
fn paragraphs(text: &str) -> Vec<String> {
    let mut out = vec![String::new()];
    for line in text.lines().map(str::trim) {
        let alone = line.is_empty() || line.starts_with("Copyright") || line.starts_with('-');
        if alone && !out.last().is_some_and(String::is_empty) {
            out.push(String::new());
        }
        let last = out.last_mut().expect("there is always one");
        if !last.is_empty() {
            last.push(' ');
        }
        last.push_str(line);
    }
    out.retain(|words| words.contains(char::is_alphanumeric));
    out
}
