// SPDX-License-Identifier: GPL-3.0-only
//! Shader source that scales the console's picture and draws an effect over it. A dot is an index into its row's
//! palette, so the GPU cannot filter the texture: the shaders look up and blend every colour themselves.

use core::fmt::Write;

#[derive(Clone, Copy, PartialEq, Eq, Debug, Default)]
pub enum Filter {
    /// Nearest neighbour.
    #[default]
    Sharp,
    /// Nearest neighbour up to the largest whole multiple, then bilinear for the rest. The same as `Sharp` where a dot
    /// covers a whole number of pixels.
    SharpBilinear,
    Bilinear,
    /// Andrea Mazzoleni's Scale2x: a quarter of a dot takes the colour of its two outer neighbours if they are alike.
    Scale2x,
    /// Hyllian's xBR: slopes are smoothed where the colours change less along them than across.
    Xbr,
}

/// The effect drawn over the enlarged picture.
#[derive(Clone, Copy, PartialEq, Eq, Debug, Default)]
pub enum Effect {
    #[default]
    None,
    /// Dark lines between the rows.
    Scanlines,
    /// Scanlines, an aperture grille, and a faint glow.
    Crt,
    /// Greg Hogan's zfast_crt: scanlines and a fine mask that both fade in bright colours. Reads no dot of its own.
    FastCrt,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug, Default)]
pub struct Look {
    pub filter: Filter,
    pub effect: Effect,
    /// The effect is darker between the lines.
    pub strong: bool,
}

impl Look {
    /// The strength as the shaders take it.
    pub fn strength(&self) -> f32 {
        if self.strong { 1.0 } else { 0.55 }
    }
}

pub const VERTEX: &str = "#version 300 es
uniform highp vec2 size;
out highp vec2 at;
void main() {
    vec2 p = vec2(gl_VertexID & 1, gl_VertexID >> 1);
    at = vec2(p.x, 1.0 - p.y) * size;
    gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}";

/// The start of every fragment shader. `size` is the picture's size in dots, `shown` its size on the screen in pixels.
/// Reading beyond the edges gives the outermost dots.
const HEAD: &str = "#version 300 es
precision highp float;
precision highp int;
uniform highp usampler2D dots, rows, second;
uniform highp sampler2D palettes;
uniform bool both;
uniform highp vec2 size, shown;
uniform float strength;
in highp vec2 at;
out vec4 colour;
vec3 px(vec2 cell) {
    ivec2 p = clamp(ivec2(cell), ivec2(0), ivec2(size) - 1);
    int row = int(texelFetch(rows, ivec2(0, p.y), 0).r);
    vec3 c = texelFetch(palettes, ivec2(int(texelFetch(dots, p, 0).r), row), 0).rgb;
    if (both) c = (c + texelFetch(palettes, ivec2(int(texelFetch(second, p, 0).r), row), 0).rgb) * 0.5;
    return c;
}
";

const SOFT: &str = "vec3 soft(vec2 t) {
    vec2 q = t - 0.5;
    vec2 cell = floor(q);
    vec2 f = q - cell;
    vec3 top = mix(px(cell), px(cell + vec2(1.0, 0.0)), f.x);
    vec3 bottom = mix(px(cell + vec2(0.0, 1.0)), px(cell + vec2(1.0, 1.0)), f.x);
    return mix(top, bottom, f.y);
}
";

/// The difference of two colours, weighted towards brightness, for finding edges. A difference below the console's
/// smallest colour step counts as none.
const ALIKE: &str = "float dist(vec3 a, vec3 b) {
    vec3 d = a - b;
    float y = dot(d, vec3(0.299, 0.587, 0.114));
    float u = dot(d, vec3(-0.169, -0.331, 0.5));
    float v = dot(d, vec3(0.5, -0.419, -0.081));
    return 4.0 * abs(y) + abs(u) + abs(v);
}
bool same(vec3 a, vec3 b) { return dist(a, b) < 0.05; }
";

const SHARP: &str = "vec3 picture(vec2 t) { return px(floor(t)); }
";

const BILINEAR: &str = "vec3 picture(vec2 t) { return soft(t); }
";

/// Each dot keeps its own colour, except for an outer strip one pixel wide that blends with the neighbour.
const SHARP_BILINEAR: &str = "vec3 picture(vec2 t) {
    vec2 n = max(vec2(1.0), floor(shown / size + 0.001));
    vec2 cell = floor(t);
    vec2 off = t - cell - 0.5;
    vec2 keep = 0.5 - 0.5 / n;
    vec2 slide = (off - clamp(off, -keep, keep)) * n;
    return soft(cell + 0.5 + slide);
}
";

const SCALE2X: &str = "vec3 picture(vec2 t) {
    vec2 cell = floor(t);
    vec2 f = t - cell;
    vec3 E = px(cell);
    float sx = f.x < 0.5 ? -1.0 : 1.0;
    float sy = f.y < 0.5 ? -1.0 : 1.0;
    vec3 side = px(cell + vec2(sx, 0.0));
    vec3 across = px(cell + vec2(-sx, 0.0));
    vec3 vert = px(cell + vec2(0.0, sy));
    vec3 opposite = px(cell + vec2(0.0, -sy));
    if (same(side, vert) && !same(side, across) && !same(vert, opposite)) return side;
    return E;
}
";

/// The rule for the lower right corner of the dot E. The neighbours are named as in descriptions of xBR. `p` is the
/// position in the dot, `w` the width of a pixel in dots.
const XBR_CORNER: &str = "float corner(vec3 E, vec3 B, vec3 C, vec3 D, vec3 F, vec3 G, vec3 H, vec3 I, vec3 F4, vec3 I4, vec3 H5, vec3 I5, vec2 p, float w, out vec3 taken) {
    taken = E;
    if (same(E, F) || same(E, H)) return 0.0;
    float slash = dist(E, C) + dist(E, G) + dist(I, F4) + dist(I, H5) + 4.0 * dist(H, F);
    float back = dist(D, H) + dist(B, F) + dist(H, I5) + dist(F, I4) + 4.0 * dist(E, I);
    if (slash >= back) return 0.0;
    // The corner of a solid shape stays square unless the slope clearly goes on.
    bool square = same(F, B) && same(H, D);
    if (square && !(same(E, I) && !same(F, I4) && !same(H, I5)) && !same(E, G) && !same(E, C)) return 0.0;
    taken = dist(E, F) <= dist(E, H) ? F : H;
    bool shallow = 2.0 * dist(F, G) <= dist(H, C) && !same(E, G) && !same(D, G);
    bool steep = 2.0 * dist(H, C) <= dist(F, G) && !same(E, C) && !same(B, C);
    float a = (p.x + p.y - 1.5) / (1.41421 * w);
    if (shallow) a = max(a, (p.x + 2.0 * p.y - 2.0) / (2.23607 * w));
    if (steep) a = max(a, (2.0 * p.x + p.y - 2.0) / (2.23607 * w));
    return clamp(a + 0.5, 0.0, 1.0);
}
";

/// The positions of those neighbours, relative to E.
const XBR_PLACES: [(i32, i32); 12] =
    [(0, 0), (0, -1), (1, -1), (-1, 0), (1, 0), (-1, 1), (0, 1), (1, 1), (2, 0), (2, 1), (0, 2), (1, 2)];

/// Rotates by quarter turns: the lower right corner becomes the lower left, the upper left, then the upper right.
fn rotated((mut x, mut y): (i32, i32), quarters: usize) -> (i32, i32) {
    for _ in 0..quarters {
        (x, y) = (-y, x);
    }
    (x, y)
}

fn xbr(out: &mut String) {
    let name = |(x, y): (i32, i32)| format!("p{}{}", x + 2, y + 2);
    let mut cells: Vec<(i32, i32)> = (0..4).flat_map(|q| XBR_PLACES.map(|place| rotated(place, q))).collect();
    cells.sort_unstable();
    cells.dedup();
    *out += XBR_CORNER;
    *out += "vec3 picture(vec2 t) {
    vec2 cell = floor(t);
    vec2 c = t - cell - 0.5;
    float w = max(size.x / shown.x, size.y / shown.y);
";
    for cell in cells {
        let _ = writeln!(out, "    vec3 {} = px(cell + vec2({:?}, {:?}));", name(cell), cell.0 as f32, cell.1 as f32);
    }
    let _ = writeln!(out, "    vec3 result = {}, taken;\n    float a;", name((0, 0)));
    for q in 0..4 {
        let given = XBR_PLACES.map(|place| name(rotated(place, q))).join(", ");
        // The position in the dot is rotated back.
        let (right, down) = (rotated((1, 0), (4 - q) % 4), rotated((0, 1), (4 - q) % 4));
        let [a, b, c, d] = [right.0, down.0, right.1, down.1].map(|n| n as f32);
        let place = format!("vec2({a:?} * c.x + {b:?} * c.y, {c:?} * c.x + {d:?} * c.y) + 0.5");
        let _ = writeln!(out, "    a = corner({given}, {place}, w, taken);\n    result = mix(result, taken, a);");
    }
    *out += "    return result;\n}\n";
}

/// Darkens each row towards its edges, bright colours less. Fades out where a row has fewer than two pixels. Shifted by
/// half a pixel, so that the darkest place falls on a row of the screen.
const SCAN: &str = "float scan(vec3 c, vec2 t) {
    float high = shown.y / size.y;
    float s = strength * 0.6 * smoothstep(1.3, 2.0, high);
    float edge = abs(fract(t.y + 0.5 / high) - 0.5) * 2.0;
    float dark = edge * edge * (1.0 - 0.45 * dot(c, vec3(0.299, 0.587, 0.114)));
    return (1.0 - s * dark) * (1.0 + s * 0.3);
}
";

const SCANLINES: &str = "vec3 effect(vec3 c, vec2 t) { return clamp(c * scan(c, t), 0.0, 1.0); }
";

const CRT: &str = "vec3 effect(vec3 c, vec2 t) {
    float m = strength * 0.28 * smoothstep(1.3, 2.0, shown.x / size.x);
    float stripe = mod(floor(gl_FragCoord.x), 3.0);
    vec3 grille = stripe < 0.5 ? vec3(1.0, 1.0 - m, 1.0 - m) : stripe < 1.5 ? vec3(1.0 - m, 1.0, 1.0 - m) : vec3(1.0 - m, 1.0 - m, 1.0);
    vec3 glow = (soft(t + vec2(1.5, 0.0)) + soft(t - vec2(1.5, 0.0)) + soft(t + vec2(0.0, 1.5)) + soft(t - vec2(0.0, 1.5))) * 0.25;
    vec3 lit = c * scan(c, t) * grille * (1.0 + m * 0.6);
    return clamp(lit + glow * glow * strength * 0.22, 0.0, 1.0);
}
";

/// The scanlines and the fine mask of zfast_crt_finemask, Copyright (C) 2017 Greg Hogan (SoltanGris42), GPL-2.0-or-later,
/// with its standard settings at full strength. Its own blur is left out, because the filter scales the picture here.
/// Fades out where a row has fewer than two pixels.
const FAST_CRT: &str = "vec3 effect(vec3 c, vec2 t) {
    float f = fract(t.y) - 0.5;
    float y = f * f;
    float yy = y * y;
    float mask = 0.75 + 0.25 * mod(floor(gl_FragCoord.x), 2.0);
    float dim = (1.25 - 6.0 * (y - 2.05 * yy)) * mask;
    float bright = 1.0 - 8.0 * (yy - 2.8 * yy * y);
    float weight = mix(dim, bright, dot(c, vec3(0.26664)));
    return clamp(c * mix(1.0, weight, strength * smoothstep(1.3, 2.0, shown.y / size.y)), 0.0, 1.0);
}
";

/// The source of a fragment shader.
pub fn fragment(filter: Filter, effect: Effect) -> String {
    let mut out = String::from(HEAD);
    if matches!(filter, Filter::SharpBilinear | Filter::Bilinear) || effect == Effect::Crt {
        out += SOFT;
    }
    if matches!(filter, Filter::Scale2x | Filter::Xbr) {
        out += ALIKE;
    }
    match filter {
        Filter::Sharp => out += SHARP,
        Filter::SharpBilinear => out += SHARP_BILINEAR,
        Filter::Bilinear => out += BILINEAR,
        Filter::Scale2x => out += SCALE2X,
        Filter::Xbr => xbr(&mut out),
    }
    let laid = match effect {
        Effect::None => "picture(at)",
        Effect::Scanlines | Effect::Crt => {
            out += SCAN;
            out += if effect == Effect::Crt { CRT } else { SCANLINES };
            "effect(picture(at), at)"
        }
        Effect::FastCrt => {
            out += FAST_CRT;
            "effect(picture(at), at)"
        }
    };
    let _ = write!(out, "void main() {{ colour = vec4({laid}, 1.0); }}");
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_rotation_goes_round_the_corners() {
        assert_eq!([0, 1, 2, 3].map(|q| rotated((1, 1), q)), [(1, 1), (-1, 1), (-1, -1), (1, -1)]);
        // Every neighbour is fetched once.
        let text = fragment(Filter::Xbr, Effect::None);
        assert_eq!(text.matches("= px(cell").count(), 21);
    }

    /// Writes the shaders to files, for a shader compiler: `LOOKS=<folder>`.
    #[test]
    fn write_the_programs() {
        let Some(folder) = std::env::var_os("LOOKS").map(std::path::PathBuf::from) else { return };
        std::fs::write(folder.join("picture.vert"), VERTEX).unwrap();
        for filter in [Filter::Sharp, Filter::SharpBilinear, Filter::Bilinear, Filter::Scale2x, Filter::Xbr] {
            for effect in [Effect::None, Effect::Scanlines, Effect::Crt, Effect::FastCrt] {
                std::fs::write(folder.join(format!("{filter:?}-{effect:?}.frag")), fragment(filter, effect)).unwrap();
            }
        }
    }
}
