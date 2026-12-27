// SPDX-License-Identifier: GPL-3.0-only
//! The size and position of the picture, from the settings View, Zoom, Pixel shape and Scaling. At zoom n a pixel of the
//! console is n screen pixels high.

use mdhost::{Area, Size};
use mdmenus::layouts::auto_zoom;

/// The largest widescreen picture.
const MOST: (i32, i32) = (1920, 1080);

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct PictureSettings {
    /// View on Fill, in a game with widescreen.
    pub fill: bool,
    /// 0 is Auto.
    pub zoom: i32,
    /// Pixel shape as on a TV.
    pub tv: bool,
    /// Scaling on Whole pixels.
    pub whole: bool,
}

/// The size of the console's own picture.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct ConsoleSize {
    pub width: i32,
    pub height: i32,
}

impl PictureSettings {
    /// The pixel aspect ratio: the pixel clocks of the console's two widths against that of square pixels on an NTSC
    /// television.
    pub fn aspect(&self, own: ConsoleSize) -> f64 {
        match (self.tv, own.width <= 256) {
            (false, _) => 1.0,
            (true, true) => 8.0 / 7.0,
            (true, false) => 32.0 / 35.0,
        }
    }

    fn fill_zoom(&self, screen: Size, own: ConsoleSize) -> i32 {
        if self.zoom > 0 { self.zoom } else { self.auto_zoom(screen, own) }
    }

    /// The zoom that Auto gives on this screen.
    pub fn auto_zoom(&self, screen: Size, own: ConsoleSize) -> i32 {
        auto_zoom((screen.width, screen.height), (own.width, own.height), self.aspect(own))
    }

    /// The size of the widescreen picture that fills the screen, or none.
    pub fn widescreen(&self, screen: Size, own: ConsoleSize) -> Option<(i32, i32)> {
        let zoom = self.fill_zoom(screen, own);
        let width = (screen.width as f64 / (zoom as f64 * self.aspect(own)) + 1e-6) as i32;
        let height = screen.height / zoom;
        self.fill.then(|| (width.max(own.width).min(MOST.0), height.max(own.height).min(MOST.1)))
    }

    /// The area of a picture of `width` by `height` pixels; it may reach beyond the screen.
    pub fn area(&self, screen: Size, own: ConsoleSize, width: usize, height: usize) -> Area {
        let (wide, high) = (width as f64 * self.aspect(own), height as f64);
        let fits = (screen.width as f64 / wide).min(screen.height as f64 / high);
        let larger = width as i32 > own.width || height as i32 > own.height;
        let zoom = match (self.fill, self.zoom) {
            (true, _) if larger => self.fill_zoom(screen, own) as f64,
            (false, zoom) if zoom > 0 => zoom as f64,
            _ if self.whole => (fits + 1e-6).floor().max(1.0),
            _ => fits,
        };
        let (across, down) = ((wide * zoom).round() as i32, (high * zoom).round() as i32);
        Area { x: (screen.width - across) / 2, y: (screen.height - down) / 2, width: across, height: down }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const OWN: ConsoleSize = ConsoleSize { width: 320, height: 224 };
    const FILL: PictureSettings = PictureSettings { fill: true, zoom: 0, tv: false, whole: false };

    fn screen(width: i32, height: i32) -> Size {
        Size { width, height, per_mm: 10.0 }
    }

    #[test]
    fn auto_fills_the_screens_there_are() {
        let size = |w, h, tv| PictureSettings { tv, ..FILL }.widescreen(screen(w, h), OWN).unwrap();
        assert_eq!(size(1920, 1080, false), (480, 270));
        assert_eq!(size(3840, 2160, false), (480, 270));
        assert_eq!(size(3440, 1440, false), (688, 288));
        assert_eq!(size(1920, 1080, true), (525, 270));
        assert_eq!(size(1280, 960, false), (320, 240));
        assert_eq!(FILL.area(screen(1920, 1080), OWN, 480, 270), Area { x: 0, y: 0, width: 1920, height: 1080 });
    }

    #[test]
    fn a_chosen_zoom_counts() {
        let three = PictureSettings { zoom: 3, ..FILL };
        assert_eq!(three.widescreen(screen(1920, 1080), OWN), Some((640, 360)));
        // Too large for the screen: its middle is shown.
        let five = PictureSettings { zoom: 5, ..FILL };
        assert_eq!(five.widescreen(screen(1920, 1080), OWN), Some((384, 224)));
        assert_eq!(five.area(screen(1920, 1080), OWN, 384, 224), Area { x: 0, y: -20, width: 1920, height: 1120 });
        let original = PictureSettings { fill: false, ..three };
        assert_eq!(original.widescreen(screen(1920, 1080), OWN), None);
        assert_eq!(original.area(screen(1920, 1080), OWN, 320, 224), Area { x: 480, y: 204, width: 960, height: 672 });
    }

    #[test]
    fn without_a_zoom_it_fits() {
        let plain = PictureSettings { fill: false, ..FILL };
        assert_eq!(plain.area(screen(1920, 1080), OWN, 320, 224), Area { x: 188, y: 0, width: 1543, height: 1080 });
        let whole = PictureSettings { whole: true, ..plain };
        assert_eq!(whole.area(screen(1920, 1080), OWN, 320, 224), Area { x: 320, y: 92, width: 1280, height: 896 });
    }
}
