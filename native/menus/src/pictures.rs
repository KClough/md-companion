// SPDX-License-Identifier: GPL-3.0-only
//! Thumbnails of the saved states. Each has its own place in the atlas, which is repainted when the state changes.

use crate::facts::{Facts, State};
use mdprogram::saves::Place;
use mdui::{Album, Colour, PictureId};

/// Size in pixels of the picture kept with a state.
const MOST: (usize, usize) = (192, 144);

struct Shot {
    place: Place,
    time: u64,
    picture: PictureId,
}

/// The thumbnails of one screen.
pub struct Pictures {
    shots: Vec<Shot>,
    /// Size of each in pixels, with the black bars.
    size: (usize, usize),
}

impl Pictures {
    /// Each has this size in pixels, limited to that of the picture kept with a state.
    pub fn new(width: f32, height: f32) -> Pictures {
        Pictures { shots: Vec::new(), size: ((width as usize).clamp(1, MOST.0), (height as usize).clamp(1, MOST.1)) }
    }

    /// Forgets all pictures, for an atlas that was emptied.
    pub fn clear(&mut self) {
        self.shots.clear();
    }

    /// The thumbnail of a state, if the state exists and `ready` was called for it.
    pub fn of(&self, place: Place) -> Option<PictureId> {
        self.shots.iter().find(|s| s.place == place && s.time > 0).map(|s| s.picture)
    }

    /// Makes or updates the thumbnail of a state that is about to be shown.
    pub fn ready(&mut self, place: Place, facts: &Facts, album: &mut dyn Album) {
        let states = &facts.states;
        let state = match place {
            Place::Slot(n) => states.slots.get(usize::from(n)).and_then(Option::as_ref),
            Place::Auto(n) => states.autos.iter().find(|(auto, _)| *auto == n).map(|(_, s)| s),
            Place::Exit => states.exit.as_ref(),
        };
        let time = state.map_or(0, |s| s.time.max(1));
        let known = self.shots.iter().position(|s| s.place == place);
        if known.is_some_and(|n| self.shots[n].time == time) {
            return;
        }
        let Some(state) = state else {
            // The state is gone; its place in the atlas is kept for the next one.
            return known.into_iter().for_each(|n| self.shots[n].time = 0);
        };
        let (width, height) = self.size;
        let pixels = fitted(state, width, height);
        let pixel = |x: usize, y: usize| pixels[y * width + x];
        match known {
            Some(n) => {
                album.repaint(self.shots[n].picture, &pixel);
                self.shots[n].time = time;
            }
            None => {
                let picture = album.add(width, height, &pixel);
                self.shots.push(Shot { place, time, picture });
            }
        }
    }
}

/// The picture scaled to fit, centred on black; all black for a state without one.
fn fitted(state: &State, width: usize, height: usize) -> Vec<Colour> {
    let mut out = vec![[0, 0, 0, 255]; width * height];
    let Some((from, w, h)) = decoded(&state.picture) else { return out };
    let scale = (width as f32 / w as f32).min(height as f32 / h as f32);
    let (wide, high) = ((w as f32 * scale) as usize, (h as f32 * scale) as usize);
    let (left, top) = ((width - wide.min(width)) / 2, (height - high.min(height)) / 2);
    // Each pixel is the mean of those it covers.
    let span = |n: usize, from: usize, to: usize| {
        let start = n * from / to;
        start..((n + 1) * from).div_ceil(to).clamp(start + 1, from)
    };
    for y in 0..high.min(height) {
        for x in 0..wide.min(width) {
            let (rows, columns) = (span(y, h, high), span(x, w, wide));
            let count = (rows.len() * columns.len()) as u32;
            let mut sum = [0u32; 3];
            for at in rows.flat_map(|row| columns.clone().map(move |column| (row * w + column) * 3)) {
                sum.iter_mut().zip(&from[at..at + 3]).for_each(|(sum, &part)| *sum += u32::from(part));
            }
            let [r, g, b] = sum.map(|s| (s / count) as u8);
            out[(top + y) * width + left + x] = [r, g, b, 255];
        }
    }
    out
}

/// The pixels of a PNG as red, green and blue, with its width and height; none for a damaged file.
fn decoded(file: &[u8]) -> Option<(Vec<u8>, usize, usize)> {
    let mut decoder = png::Decoder::new(std::io::Cursor::new(file));
    decoder.set_transformations(png::Transformations::normalize_to_color8());
    let mut reader = decoder.read_info().ok()?;
    let (w, h) = reader.info().size();
    // Anything above 4 megapixels is refused: the pictures kept with states are 192 pixels wide.
    if w == 0 || h == 0 || u64::from(w) * u64::from(h) > 4 << 20 {
        return None;
    }
    let (w, h) = (w as usize, h as usize);
    let mut bytes = vec![0; reader.output_buffer_size()?];
    let each = reader.next_frame(&mut bytes).ok()?.color_type.samples();
    let rgb = bytes.chunks_exact(each).take(w * h).flat_map(|p| if each < 3 { [p[0]; 3] } else { [p[0], p[1], p[2]] }).collect();
    Some((rgb, w, h))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_picture_that_claims_to_be_huge_takes_no_memory() {
        let mut file = Vec::new();
        let encoder = png::Encoder::new(&mut file, 1 << 30, 1 << 30);
        encoder.write_header().unwrap().write_chunk(png::chunk::IDAT, &[0]).unwrap();
        assert_eq!(decoded(&file), None);
    }
}
