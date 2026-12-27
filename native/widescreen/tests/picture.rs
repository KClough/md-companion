// SPDX-License-Identifier: GPL-3.0-only
//! Draws an invented scene with everything the games use so far, and compares checksums of the picture's colours. The
//! checksums record what this code drew when they were taken: look at a picture of a game before replacing them.

use mdengine::game::Game;
use mdengine::genesis::{Genesis, Settings};
use widescreen::{Asked, Corners, Layer, Line, Machine, Panel, Picture, Place, Round, Scene, Sprite, To, Wide, BLACK};

fn random(state: &mut u32) -> u32 {
    *state ^= *state << 13;
    *state ^= *state >> 17;
    *state ^= *state << 5;
    *state
}

#[derive(Default)]
struct Invented<const CORNERS: bool>;

impl<const CORNERS: bool> Scene for Invented<CORNERS> {
    fn before_frame(&mut self, _m: &Machine, round: &mut Round) -> Option<widescreen::Margins> {
        round.layers = [Layer::at(400, 80), Layer::at(-8, 16)];
        let sprite = |x, y, size, attr, bank| Sprite { x, y, size, attr, bank };
        round.sprites[1] = Place::Round(sprite(-40, 60, 5, 0x2010, false));
        round.sprites[2] = Place::Moved(sprite(-70, -20, 4, 0x8020, false));
        round.extras = vec![sprite(330, 100, 15, 0x4900, true), sprite(-50, 230, 10, 0x1123, false)];
        if round.bank.place(7, || None).is_none() {
            let mut state = 77;
            round.bank.place(7, || Some((0..0x2000).map(|_| random(&mut state) as u8).collect()));
        }
        if CORNERS {
            let corners = Corners { split: 120, below: 8, ..Corners::default() };
            round.panel = Some(Panel { lines: 24, bottom: false, to: To::Corners(corners) });
        }
        Some(round.asked.centred(320, 224))
    }

    fn ready(&mut self, _m: &Machine, _round: &mut Round) -> bool {
        true
    }

    /// Entries with every palette, priority and flip; some of their tiles lie in the bank.
    fn cells(&mut self, _m: &Machine, _round: &Round, layer: usize, x: i32, y: i32, row: &mut [i32]) {
        for (x, cell) in (x..).zip(row) {
            let mut state = (x * 977 + y * 131 + layer as i32 * 7919) as u32 | 1;
            random(&mut state);
            let n = random(&mut state) as i32;
            *cell = if n & 7 == 0 { 0x10000 | n >> 8 & 0xf8ff } else { n >> 8 & 0xffff };
        }
    }

    fn cover(&mut self, _m: &Machine, _round: &Round, x: i32, _y: i32, row: &mut [u8]) {
        for (_, cover) in (x..).zip(row).filter(|(x, _)| *x > 97) {
            *cover = BLACK;
        }
    }

    fn lines(&self, _m: &Machine) -> Option<u64> {
        Some(1)
    }

    fn line(&mut self, _m: &Machine, _round: &Round, y: i32, line: &mut Line) {
        let at = 30 + y as usize;
        line.dots[at] = widescreen::front(line.sprites[at], line.plane_a[at], line.plane_b[at]).unwrap_or(line.backdrop);
        line.dots[at + 1] = line.backdrop;
    }
}

/// Checksums of two pictures, the second scrolled a little further. `scroll` is the VDP's register 11.
fn drawn<const CORNERS: bool>(scroll: u8) -> [u64; 2] {
    let mut rom = vec![0; 0x1000];
    rom[..8].copy_from_slice(&[0x00, 0xff, 0xe0, 0x00, 0, 0, 0x02, 0]);
    // bra to itself
    rom[0x200..0x202].copy_from_slice(&[0x60, 0xfe]);
    let mut m = Genesis::new(rom, Settings::default(), Wide::<Invented<CORNERS>>::default());
    m.game.ask(Asked { width: 480, height: 270, seen_width: 460, seen_height: 260, ..Asked::default() });
    let vdp = &mut m.board.vdp;
    // Planes at $C000 and $E000, 64 by 32 cells; sprites at $F000, horizontal scroll at $FC00.
    for (n, value) in [(0, 4), (1, 0x44), (2, 0x30), (4, 7), (5, 0x78), (7, 0x12), (11, scroll), (12, 0x81), (13, 0x3f), (16, 1)] {
        vdp.reg[n] = value;
    }
    let mut state = 5;
    vdp.vram.iter_mut().for_each(|byte| *byte = random(&mut state) as u8);
    vdp.cram.iter_mut().for_each(|colour| *colour = random(&mut state) as u16 & 0x0eee);
    for n in 0..20u32 {
        let words = [128 + n * 11, (n * 5 & 15) << 8 | (n + 1) % 20, random(&mut state) & 0xffff, 100 + n * 20];
        for (i, word) in words.into_iter().enumerate() {
            vdp.put(0xf000 + n * 8 + i as u32 * 2, word as u16);
        }
    }
    let table = vdp.vram[0xf000..0xf400].to_vec();
    vdp.sat.copy_from_slice(&table);
    [0, 3].map(|further| {
        let vdp = &mut m.board.vdp;
        for line in 0..224 {
            let sway = if scroll & 3 == 0 { 0 } else { line >> 5 };
            vdp.put(0xfc00 + line * 4, (sway + further) as u16);
            vdp.put(0xfc02 + line * 4, (sway * 2) as u16);
        }
        m.run_frame();
        let image = m.game.image();
        assert_eq!((image.width, image.height), (480, 270));
        image.colours().iter().fold(0xcbf2_9ce4_8422_2325, |sum, &colour| (sum ^ colour as u64).wrapping_mul(0x100_0000_01b3))
    })
}

#[test]
fn an_invented_scene_keeps_its_picture() {
    assert_eq!([drawn::<false>(0), drawn::<false>(3), drawn::<true>(0)], [
        [17131126338654016919, 9780982357867983453],
        [14351797536194485759, 8724880834722586999],
        [11152608268095203013, 1055155867891530713],
    ]);
}
