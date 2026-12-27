// SPDX-License-Identifier: GPL-3.0-only
//! Page layout.
//!
//! The boxes are kept from one frame to the next. While a page keeps its structure, it is laid out again only when a
//! paragraph's words change size; a number that changes to one of the same width moves nothing.

use crate::letters::GlyphCache;
use crate::page::{Node, Own, What, NOTHING};
use crate::style::{Computed, Flow, Sheet};
use crate::text::Paragraph;
use taffy::prelude::*;

pub(crate) const NO_PARAGRAPH: u32 = u32::MAX;

/// One box: an element's own, or one around text that stands beside other boxes.
#[derive(Debug)]
pub(crate) struct Placed {
    id: NodeId,
    /// The element, or the first one of a run of text.
    pub node: u32,
    /// Index of the element after the last one whose text is here.
    until: u32,
    pub paragraph: u32,
    /// Index of the box after the last one inside this.
    pub end: u32,
    /// It only holds text: the style's border and colours belong to the box around it.
    pub bare: bool,
}

pub(crate) struct Places {
    tree: TaffyTree<u32>,
    pub boxes: Vec<Placed>,
    pub paragraphs: Vec<Paragraph>,
    nodes: Vec<Node>,
    text: String,
    root: Option<NodeId>,
    room: Size<f32>,
}

fn words_of<'t>(node: &Node, text: &'t str) -> Option<&'t str> {
    match &node.what {
        What::Words(at) => Some(&text[at.start as usize..at.end as usize]),
        _ => None,
    }
}

impl Places {
    pub fn new() -> Self {
        Places {
            tree: TaffyTree::new(),
            boxes: Vec::new(),
            paragraphs: Vec::new(),
            nodes: Vec::new(),
            text: String::new(),
            root: None,
            room: Size::ZERO,
        }
    }

    /// Whether a page has the structure of the last one laid out here: the same elements in the same styles.
    pub fn fits(&self, nodes: &[Node]) -> bool {
        self.root.is_some()
            && self.nodes.len() == nodes.len()
            && self.nodes.iter().zip(nodes).all(|(a, b)| {
                a.style == b.style && a.end == b.end && std::mem::discriminant(&a.what) == std::mem::discriminant(&b.what)
            })
    }

    pub fn nodes(&self) -> &[Node] {
        &self.nodes
    }

    pub fn text(&self) -> &str {
        &self.text
    }

    pub fn layout(&self, at: usize) -> &Layout {
        self.tree.layout(self.boxes[at].id).expect("every box is in the tree")
    }

    /// Lays out a page and swaps its description for the previous one, so that the memory of that is reused.
    pub fn update(&mut self, nodes: &mut Vec<Node>, text: &mut String, sheet: &Sheet, cache: &mut GlyphCache, room: Size<f32>) {
        let same_shape = self.fits(nodes);
        std::mem::swap(&mut self.nodes, nodes);
        std::mem::swap(&mut self.text, text);
        let mut stale = !same_shape || self.room != room;
        self.room = room;
        if same_shape {
            stale |= self.renew(nodes, text, sheet, cache);
        } else {
            self.build(sheet, cache);
        }
        if let (true, Some(root)) = (stale, self.root) {
            let paragraphs = &self.paragraphs;
            let space = Size { width: AvailableSpace::Definite(room.width), height: AvailableSpace::Definite(room.height) };
            self.tree
                .compute_layout_with_measure(root, space, |inputs, _, paragraph, style| {
                    taffy::compute_leaf_layout(inputs, style, |_, _| 0.0, |known, space| {
                        // A known size counts the padding, the space does not.
                        let known = Size { width: known.width.and(space.width.into_option()), height: known.height.and(space.height.into_option()) };
                        match paragraph {
                            Some(at) => paragraphs[*at as usize].measure(known, space),
                            None => Size { width: known.width.unwrap_or(0.0), height: known.height.unwrap_or(0.0) },
                        }
                    })
                })
                .expect("every box is in the tree");
        }
    }

    /// Updates the boxes to a description of the same structure; true when the layout must be computed again.
    fn renew(&mut self, old: &[Node], old_text: &str, sheet: &Sheet, cache: &mut GlyphCache) -> bool {
        let mut stale = false;
        for at in 0..self.boxes.len() {
            let Placed { id, node, until, paragraph, bare, .. } = self.boxes[at];
            let own = self.nodes[node as usize].own;
            if !bare && own != old[node as usize].own {
                let style = with_own(&sheet.style(self.nodes[node as usize].style).place, own);
                self.tree.set_style(id, style).expect("every box is in the tree");
                stale = true;
            }
            if paragraph == NO_PARAGRAPH {
                continue;
            }
            let range = node as usize..until as usize;
            let changed = self.nodes[range.clone()].iter().zip(&old[range]).any(|(a, b)| {
                let same = if matches!(a.what, What::Words(_)) { words_of(a, &self.text) == words_of(b, old_text) } else { a.what == b.what && a.own == b.own };
                a.action != b.action || !same
            });
            if changed {
                let new = self.paragraph_of(node, until, bare, sheet, cache);
                let was = std::mem::replace(&mut self.paragraphs[paragraph as usize], new);
                if !was.same_places(&self.paragraphs[paragraph as usize]) {
                    self.tree.mark_dirty(id).expect("every box is in the tree");
                    stale = true;
                }
            }
        }
        stale
    }

    fn build(&mut self, sheet: &Sheet, cache: &mut GlyphCache) {
        self.tree.clear();
        self.boxes.clear();
        self.paragraphs.clear();
        self.root = None;
        if !self.nodes.is_empty() {
            let mut root = Vec::new();
            self.element(0, sheet, cache, &mut root);
            self.root = root.first().copied();
        }
    }

    /// Makes the boxes of one element and adds the outermost to `into`.
    fn element(&mut self, at: u32, sheet: &Sheet, cache: &mut GlyphCache, into: &mut Vec<NodeId>) {
        let node = &self.nodes[at as usize];
        let (end, style) = (node.end, sheet.style(node.style));
        match style.flow {
            Flow::None => return,
            Flow::Contents => return self.children(at, true, sheet, cache, into),
            _ => {}
        }
        let place = with_own(&style.place, node.own);
        let in_lines = place.display == Display::Block;
        if in_lines && end > at + 1 && self.next_box(at + 1, end, sheet) == end {
            let words = self.paragraph_of(at, end, false, sheet, cache);
            self.leaf(at, end, words, place, false, into);
            return;
        }
        let own = self.boxes.len();
        let id = self.tree.new_leaf(place).expect("the tree has room");
        self.boxes.push(Placed { id, node: at, until: end, paragraph: NO_PARAGRAPH, end: 0, bare: false });
        let mut inside = Vec::new();
        self.children(at, !in_lines, sheet, cache, &mut inside);
        self.tree.set_children(id, &inside).expect("the tree has room");
        self.boxes[own].end = self.boxes.len() as u32;
        into.push(id);
    }

    /// The elements inside one: boxes of their own, or gathered into paragraphs where they are only text.
    fn children(&mut self, of: u32, each_alone: bool, sheet: &Sheet, cache: &mut GlyphCache, into: &mut Vec<NodeId>) {
        let (mut at, end) = (of + 1, self.nodes[of as usize].end);
        while at < end {
            let node = &self.nodes[at as usize];
            let is_text = matches!(node.what, What::Words(_));
            let until = if each_alone { at + u32::from(is_text) } else { self.next_box(at, end, sheet) };
            if until > at {
                let words = self.paragraph_of(at, until, true, sheet, cache);
                self.leaf(at, until, words, Style { display: Display::Block, ..Style::DEFAULT }, true, into);
                at = until;
            } else {
                let after = node.end;
                self.element(at, sheet, cache, into);
                at = after;
            }
        }
    }

    fn leaf(&mut self, at: u32, until: u32, words: Paragraph, place: Style, bare: bool, into: &mut Vec<NodeId>) {
        let paragraph = self.paragraphs.len() as u32;
        self.paragraphs.push(words);
        let id = self.tree.new_leaf_with_context(place, paragraph).expect("the tree has room");
        self.boxes.push(Placed { id, node: at, until, paragraph, end: self.boxes.len() as u32 + 1, bare });
        into.push(id);
    }

    /// The first element from `at` that is not inline.
    fn next_box(&self, mut at: u32, end: u32, sheet: &Sheet) -> u32 {
        while at < end {
            let node = &self.nodes[at as usize];
            let style = sheet.style(node.style);
            let in_line = match node.what {
                What::Words(_) => true,
                What::Box => matches!(style.flow, Flow::Inline | Flow::Piece) && style.place.position != Position::Absolute,
                What::Picture(_) => style.flow == Flow::Inline,
                What::Drawing(_) => false,
            };
            if !in_line {
                break;
            }
            at = node.end;
        }
        at
    }

    /// Builds the paragraph of the elements `at` to `until`: the contents of one element, or a run of them when `bare`.
    fn paragraph_of(&self, at: u32, until: u32, bare: bool, sheet: &Sheet, cache: &mut GlyphCache) -> Paragraph {
        let around = if bare { self.around(at) } else { at };
        let mut words = Paragraph::new(sheet.style(self.nodes[around as usize].style), cache);
        let mut space = false;
        let mut i = if bare { at } else { at + 1 };
        let mut pressed: Vec<(u32, u32)> = Vec::new();
        while i < until {
            let node = &self.nodes[i as usize];
            pressed.retain(|&(_, end)| i < end);
            if node.action != NOTHING {
                pressed.push((node.action, node.end));
            }
            let action = pressed.last().map_or(NOTHING, |p| p.0);
            let style = sheet.style(node.style);
            match &node.what {
                What::Words(_) => {
                    space = words.add(words_of(node, &self.text).unwrap_or(""), node.style, style, action, cache, space);
                }
                What::Picture(picture) => {
                    let size = [node.own.width.unwrap_or(0.0), node.own.height.unwrap_or(0.0)];
                    words.add_picture(*picture, size, node.style, style, action, cache, space);
                    space = false;
                }
                _ if style.flow == Flow::Piece => {
                    let inside: String = self.nodes[i as usize..node.end as usize].iter().filter_map(|n| words_of(n, &self.text)).collect();
                    let p = &style.place.padding;
                    let pad = [p.left, p.right, p.top, p.bottom].map(|side| pixels(side));
                    words.add_piece(&inside, node.style, style, action, cache, space, pad);
                    space = false;
                    i = node.end;
                    continue;
                }
                _ => {}
            }
            i += 1;
        }
        words.finish();
        words
    }

    /// The parent of an element.
    fn around(&self, at: u32) -> u32 {
        (0..at).rev().find(|&i| self.nodes[i as usize].end > at).unwrap_or(0)
    }
}

fn pixels(length: LengthPercentage) -> f32 {
    match length.expand() {
        taffy::style::ExpandedLengthPercentage::Length(p) => p,
        _ => 0.0,
    }
}

fn with_own(place: &Style, own: Own) -> Style {
    let mut place = place.clone();
    if let Some(p) = own.width_percent {
        place.size.width = percent(p / 100.0);
    }
    if let Some(p) = own.left_percent {
        place.inset.left = percent(p / 100.0);
    }
    if let Some(w) = own.width {
        place.size.width = length(w);
    }
    if let Some(h) = own.height {
        place.size.height = length(h);
    }
    place
}

/// The style whose background and border a box draws; none for a box that only holds text.
pub(crate) fn shown<'s>(placed: &Placed, nodes: &[Node], sheet: &'s Sheet) -> Option<&'s Computed> {
    (!placed.bare).then(|| sheet.style(nodes[placed.node as usize].style))
}
