// SPDX-License-Identifier: GPL-3.0-only
//! A stereo sample: two `f64` in one NEON register on 64-bit ARM, an array elsewhere. The results are bit-identical.

pub use side_by_side::Pair;

#[cfg(target_arch = "aarch64")]
mod side_by_side {
    use core::arch::aarch64::*;

    #[derive(Clone, Copy)]
    pub struct Pair(float64x2_t);

    // SAFETY, throughout: NEON is part of the aarch64 baseline.
    impl Pair {
        #[inline(always)]
        pub fn new(left: f64, right: f64) -> Pair {
            Pair(unsafe { vsetq_lane_f64::<1>(right, vdupq_n_f64(left)) })
        }

        #[inline(always)]
        pub fn sides(self) -> [f64; 2] {
            unsafe { [vgetq_lane_f64::<0>(self.0), vgetq_lane_f64::<1>(self.0)] }
        }

        /// An FM sample (see `ym2612::sides`).
        #[inline(always)]
        pub fn sample(sample: i32) -> Pair {
            // Undoes the borrow that a negative left half takes from the right half.
            let apart = sample.wrapping_add(0x8000) ^ 0x8000;
            unsafe {
                let whole = vshll_n_s16::<5>(vreinterpret_s16_s32(vdup_n_s32(apart)));
                Pair(vcvtq_f64_s64(vmovl_s32(vget_low_s32(whole))))
            }
        }

        #[inline(always)]
        pub fn plus(self, other: Pair) -> Pair {
            Pair(unsafe { vaddq_f64(self.0, other.0) })
        }

        #[inline(always)]
        pub fn minus(self, other: Pair) -> Pair {
            Pair(unsafe { vsubq_f64(self.0, other.0) })
        }

        #[inline(always)]
        pub fn times(self, factor: f64) -> Pair {
            Pair(unsafe { vmulq_n_f64(self.0, factor) })
        }

        /// Limited to -1 to 1.
        #[inline(always)]
        pub fn limited(self) -> [f32; 2] {
            unsafe {
                let within = vminnmq_f64(vmaxnmq_f64(self.0, vdupq_n_f64(-1.0)), vdupq_n_f64(1.0));
                let single = vcvt_f32_f64(within);
                [vget_lane_f32::<0>(single), vget_lane_f32::<1>(single)]
            }
        }
    }
}

#[cfg(not(target_arch = "aarch64"))]
mod side_by_side {
    #[derive(Clone, Copy)]
    pub struct Pair([f64; 2]);

    impl Pair {
        #[inline(always)]
        pub fn new(left: f64, right: f64) -> Pair {
            Pair([left, right])
        }

        #[inline(always)]
        pub fn sides(self) -> [f64; 2] {
            self.0
        }

        /// An FM sample (see `ym2612::sides`).
        #[inline(always)]
        pub fn sample(sample: i32) -> Pair {
            let (left, right) = crate::ym2612::sides(sample);
            Pair([left as f64, right as f64])
        }

        #[inline(always)]
        pub fn plus(self, other: Pair) -> Pair {
            Pair([self.0[0] + other.0[0], self.0[1] + other.0[1]])
        }

        #[inline(always)]
        pub fn minus(self, other: Pair) -> Pair {
            Pair([self.0[0] - other.0[0], self.0[1] - other.0[1]])
        }

        #[inline(always)]
        pub fn times(self, factor: f64) -> Pair {
            Pair(self.0.map(|side| side * factor))
        }

        /// Limited to -1 to 1.
        #[inline(always)]
        pub fn limited(self) -> [f32; 2] {
            self.0.map(|side| side.clamp(-1.0, 1.0) as f32)
        }
    }
}
