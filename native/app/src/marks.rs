// SPDX-License-Identifier: GPL-3.0-only
//! Draws the markers of a Tweak into the program's copy of the picture: a diamond at a target inside the picture, or an
//! arrow at the edge that points to one outside it.

use mdengine::renderer::Palette;
use widescreen::{Mark, MarkKind};

/// The palette entries for the markers' colours, which no picture uses, with the colours.
const COLOURS: [(u8, u32); 3] = [(253, 0xff00_0000), (254, 0xff4a_e1ff), (255, 0xffff_e15c)];
/// The distance of an arrow from the edge.
const INSET: f32 = 8.0;

/// Where a marker is drawn, and the direction of its arrow; None for a target inside the picture.
fn place(width: f32, height: f32, mark: &Mark) -> ([f32; 2], Option<[f32; 2]>) {
    let at = [mark.x as f32, mark.y as f32];
    if (0.0..width).contains(&at[0]) && (0.0..height).contains(&at[1]) {
        return (at, None);
    }
    let middle = [width / 2.0, height / 2.0];
    let far = [at[0] - middle[0], at[1] - middle[1]];
    // On the line from the middle to the target.
    let part = |n: usize| if far[n] == 0.0 { 1.0 } else { (middle[n] - INSET - f32::from(far[n] > 0.0)) / far[n].abs() };
    let part = part(0).min(part(1)).clamp(0.0, 1.0);
    let length = far[0].hypot(far[1]);
    ([middle[0] + far[0] * part, middle[1] + far[1] * part], Some([far[0] / length, far[1] / length]))
}

pub fn draw(marks: &[Mark], width: usize, dots: &mut [u8], palettes: &mut [Palette]) {
    if marks.is_empty() || width == 0 {
        return;
    }
    for palette in palettes {
        COLOURS.iter().for_each(|(n, colour)| palette[*n as usize] = *colour);
    }
    let height = dots.len() / width;
    for kind in [MarkKind::Exit, MarkKind::Key] {
        let Some(mark) = marks.iter().find(|m| m.kind == kind) else { continue };
        let ([x, y], way) = place(width as f32, height as f32, mark);
        let corners: Vec<[f32; 2]> = match way {
            None => vec![[0.0, -4.0], [4.0, 0.0], [0.0, 4.0], [-4.0, 0.0]],
            Some([u, v]) => vec![[u * 6.0, v * 6.0], [-v * 3.0 - u * 3.0, u * 3.0 - v * 3.0], [v * 3.0 - u * 3.0, -u * 3.0 - v * 3.0]],
        };
        // How far a pixel is inside the shape; less than 0 outside.
        let inside = |dx: f32, dy: f32| {
            let sides = corners.iter().zip(corners.iter().cycle().skip(1));
            let depth = |(a, b): (&[f32; 2], &[f32; 2])| {
                let (sx, sy) = (b[0] - a[0], b[1] - a[1]);
                (sx * (dy - a[1]) - sy * (dx - a[0])) / sx.hypot(sy)
            };
            sides.map(depth).fold(f32::MAX, f32::min)
        };
        let colour = COLOURS[1 + kind as usize].0;
        for row in (y as i32 - 8).max(0)..(y as i32 + 9).min(height as i32) {
            for column in (x as i32 - 8).max(0)..(x as i32 + 9).min(width as i32) {
                let depth = inside(column as f32 - x, row as f32 - y);
                if depth > -1.0 {
                    dots[row as usize * width + column as usize] = if depth > 0.0 { colour } else { COLOURS[0].0 };
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_diamond_inside_and_an_arrow_at_the_edge() {
        let picture = |x, y| {
            let (mut dots, mut palettes) = (vec![0; 400 * 240], vec![[0; 256]]);
            draw(&[Mark { x, y, kind: MarkKind::Exit }], 400, &mut dots, &mut palettes);
            assert_eq!(palettes[0][254], 0xff4a_e1ff);
            move |x: usize, y: usize| dots[y * 400 + x]
        };
        let dot = picture(100, 50);
        assert_eq!([dot(100, 50), dot(103, 50), dot(105, 50), dot(107, 50)], [254, 254, 253, 0]);
        let dot = picture(2000, 120);
        // Its point is to the right.
        assert_eq!([dot(391, 120), dot(395, 120), dot(395, 116), dot(380, 120)], [254, 254, 0, 0]);
    }
}
