// SPDX-License-Identifier: GPL-3.0-only
//! The thumbnail of a saved state.

use std::io;

const WIDTH: usize = 192;

/// Encodes the console's own picture, without filter or effect, as a PNG 192 pixels wide. `pixels` are red, green, blue
/// and one unused byte.
pub fn small_png(pixels: &[u8], width: usize, height: usize) -> io::Result<Vec<u8>> {
    if width == 0 || height == 0 || pixels.len() < width * height * 4 {
        return Err(io::ErrorKind::InvalidInput.into());
    }
    let small_height = ((WIDTH * height + width / 2) / width).max(1);
    let mut small = Vec::with_capacity(WIDTH * small_height * 3);
    // Each thumbnail pixel is the average of the pixels it covers.
    let span = |n: usize, from: usize, to: usize| {
        let start = n * from / to;
        start..((n + 1) * from).div_ceil(to).max(start + 1).min(from)
    };
    for y in 0..small_height {
        for x in 0..WIDTH {
            let (rows, columns) = (span(y, height, small_height), span(x, width, WIDTH));
            let count = (rows.len() * columns.len()) as u32;
            let mut sum = [0u32; 3];
            for row in rows {
                for at in columns.clone().map(|column| (row * width + column) * 4) {
                    for (sum, &part) in sum.iter_mut().zip(&pixels[at..at + 3]) {
                        *sum += part as u32;
                    }
                }
            }
            small.extend(sum.map(|s| ((s + count / 2) / count) as u8));
        }
    }
    let mut out = Vec::new();
    let mut encoder = png::Encoder::new(&mut out, WIDTH as u32, small_height as u32);
    encoder.set_color(png::ColorType::Rgb);
    encoder.set_depth(png::BitDepth::Eight);
    encoder.write_header()?.write_image_data(&small)?;
    Ok(out)
}
