// SPDX-License-Identifier: GPL-3.0-only
//! The Yamaha YM2612 FM synthesiser: six channels of four operators, the LFO, the DAC, both timers and the busy flag.
//! From the Yamaha OPN family application manual and published measurements of the chip.
//!
//! `advance` moves only the timers. Channels are rendered later, one at a time: up to a write that changes the channel,
//! or all of them when the samples are needed. A channel is rendered in one run between two changes of its envelopes or
//! of the LFO.
//!
//! Approximate: the LFO's pitch steps, the one-sample delays between operators in some algorithms, and the attack with
//! SSG-EG. The DAC's crossover distortion is not modelled.

use alloc::vec;
use alloc::vec::Vec;

use crate::sound::tables::{
    AM_SHIFT, DETUNE, EG_SHIFT, EG_STEP, LFO_PERIOD, PM_SCALE, SILENT, SINE, WAVE, WAVE_SPAN,
};

/// Master clocks per sample: 7 per chip input clock, 144 input clocks per sample.
pub const YM_MCLK_PER_SAMPLE: i64 = 7 * 144;
/// Capacity of `Ym2612::mix` in samples.
pub const YM_BUFFER: usize = 1280;

const ENV_MAX: i32 = 1023;
/// `Op::eg_mask` of an envelope that stands still: it shares a bit with every value of the envelope counter (1 to
/// 4095).
const EG_NEVER: i32 = 4095;
/// Samples per envelope clock.
const EG_PERIOD: usize = 3;
/// The time of an event that never comes.
const NEVER: usize = usize::MAX;
/// One bit per channel.
const ALL_CHANNELS: u8 = 0x3f;
/// The attenuation at which an SSG-EG cycle ends: half the envelope's range (about 48 dB).
const SSG_END: i32 = 0x200;
/// The operator registers of a channel are in the order 1, 3, 2, 4.
const SLOT_TO_OP: [usize; 4] = [0, 2, 1, 3];
/// Channel 3's special mode: operators 1, 2 and 3 take their frequencies from registers $A9, $AA and $A8.
const CH3_INDEX: [usize; 3] = [1, 2, 0];

#[derive(Clone, Copy, PartialEq)]
enum State {
    Attack,
    Decay,
    Sustain,
    Release,
}

#[derive(Clone, Copy)]
struct Op {
    dt: i32,
    mul: i32,
    /// Total level, already shifted to envelope units.
    tl: i32,
    ks: i32,
    ar: i32,
    am: bool,
    dr: i32,
    sr: i32,
    /// Sustain level, as an envelope level.
    sl: i32,
    /// Already 2 * RR + 1.
    rr: i32,
    phase: i32,
    inc: i32,
    env: i32,
    state: State,
    /// Key state as the operator sees it: the key register's bit, or channel 3's CSM key.
    keyed: bool,
    /// The operator's bit in the key register ($28).
    key_reg: bool,
    ssg: i32,
    /// SSG-EG: the envelope is output mirrored about the level at which the cycle ends.
    ssg_inv: bool,
    /// SSG-EG: a shape with hold has finished its one cycle and stays at its last level.
    ssg_held: bool,
    /// Key code shifted by the operator's key-scale setting: added to twice the rate.
    ksv: i32,
    /// Derived: the attenuation of the envelope as heard, plus the total level.
    att: i32,
    /// Derived: the envelope can change only when the envelope counter has none of these bits.
    eg_mask: i32,
}

impl Op {
    const RESET: Op = Op {
        dt: 0,
        mul: 0,
        tl: 0,
        ks: 0,
        ar: 0,
        am: false,
        dr: 0,
        sr: 0,
        sl: 0,
        rr: 1,
        phase: 0,
        inc: 0,
        env: ENV_MAX,
        state: State::Release,
        keyed: false,
        key_reg: false,
        ssg: 0,
        ssg_inv: false,
        ssg_held: false,
        ksv: 0,
        att: 0,
        eg_mask: 0,
    };

    fn key(&mut self, on: bool) {
        if on == self.keyed {
            return;
        }
        self.keyed = on;
        if on {
            self.phase = 0;
            // SSG-EG: the shapes with the invert bit start mirrored, rising from quiet.
            self.ssg_held = false;
            self.ssg_inv = self.ssg & 12 == 12;
            self.attack();
        } else {
            // The release starts from the level that was heard, mirrored or not.
            if self.ssg_inv {
                self.env = (SSG_END - self.env) & 0x3ff;
            }
            self.ssg_inv = false;
            self.state = State::Release;
        }
    }

    /// Starts an attack (at a key-on, and at each repeat of an SSG-EG shape).
    fn attack(&mut self) {
        if self.rate(self.ar) >= 62 {
            // The two fastest attacks are immediate. With no first decay to come, the second
            // starts at the peak.
            self.env = 0;
            self.state = if self.sl == 0 && self.dr == 0 { State::Sustain } else { State::Decay };
        } else {
            self.state = State::Attack;
        }
    }

    /// SSG-EG: called on an envelope clock when the cycle has ended while the key is on.
    fn ssg_cycle_end(&mut self) {
        let mode = self.ssg;
        if mode & 1 != 0 {
            // Hold: the first time, alternate flips the mirror once; then the output stays at
            // full level (mirrored) or silent.
            if !self.ssg_held {
                self.ssg_held = true;
                if mode & 2 != 0 {
                    self.ssg_inv = !self.ssg_inv;
                }
                self.env = if self.ssg_inv { SSG_END } else { ENV_MAX };
            }
            return;
        }
        // Repeat, flipping the mirror each time if alternate is set.
        if mode & 2 != 0 {
            self.ssg_inv = !self.ssg_inv;
        }
        self.attack();
    }

    /// Effective rate (0-63) of a 5-bit rate setting, with key scaling.
    fn rate(&self, setting: i32) -> i32 {
        if setting == 0 { 0 } else { (setting * 2 + self.ksv).min(63) }
    }

    /// Effective rate of the envelope's current phase.
    fn envelope_rate(&self) -> i32 {
        self.rate(match self.state {
            State::Attack => self.ar,
            State::Decay => self.dr,
            State::Sustain => self.sr,
            State::Release => self.rr,
        })
    }

    fn silent(&self) -> bool {
        self.env == ENV_MAX && !self.ssg_inv
    }

    /// The attenuation the envelope gives now, SSG-EG mirror included: 0 is full level, 1023 silence.
    fn envelope(&self) -> i32 {
        if self.ssg_inv { (SSG_END - self.env) & 0x3ff } else { self.env }
    }

    /// Recomputes `att` and `eg_mask`.
    fn refresh(&mut self) {
        self.att = self.envelope() + self.tl;
        let ssg_on = self.ssg & 8 != 0;
        self.eg_mask = if self.env >= ENV_MAX
            && (self.state == State::Release || (self.state == State::Sustain && !ssg_on))
        {
            EG_NEVER
        } else if ssg_on || (self.state == State::Attack && self.env == 0) {
            0 // these can change state on any envelope clock
        } else {
            let rate = self.envelope_rate();
            // Rates 0 and 1 have no steps.
            if rate < 2 { EG_NEVER } else { (1 << EG_SHIFT[(rate & 63) as usize]) - 1 }
        };
    }

    fn envelope_step(&mut self, counter: i32) {
        let st = self.state;
        let mut level = self.env;
        if st == State::Release && level >= ENV_MAX {
            return;
        }
        if st == State::Attack && level == 0 {
            self.state = if self.sl == 0 { State::Sustain } else { State::Decay };
            return;
        }
        let ssg_on = self.ssg & 8 != 0;
        if ssg_on && st != State::Attack && level >= SSG_END {
            if st == State::Release {
                self.env = ENV_MAX;
            } else {
                self.ssg_cycle_end();
            }
            return;
        }
        let rate = self.envelope_rate() & 63;
        let shift = EG_SHIFT[rate as usize];
        if counter & ((1 << shift) - 1) != 0 {
            return;
        }
        let step = EG_STEP[(rate * 8 + ((counter >> shift) & 7)) as usize];
        if step == 0 {
            return;
        }
        if st == State::Attack {
            level = if rate < 62 { (level + ((!level * step) >> 4)).max(0) } else { 0 };
        } else {
            level = if ssg_on { (level + (step << 2)).min(SSG_END) } else { (level + step).min(ENV_MAX) };
            if st == State::Decay && level >= self.sl {
                self.state = State::Sustain;
            }
        }
        self.env = level;
    }
}

#[derive(Clone, Copy)]
struct Channel {
    op: [Op; 4],
    fnum: i32,
    block: i32,
    alg: i32,
    fb: i32,
    pan_l: bool,
    pan_r: bool,
    ams: i32,
    fms: i32,
    /// Operator 1's last two outputs, for the feedback.
    fb0: i32,
    fb1: i32,
    /// The position in `Ym2612::mix` up to which the channel is rendered. `next_eg` and `next_lfo` are positions too.
    at: usize,
    /// Derived: some operator is not fully attenuated.
    sounding: bool,
    /// Derived: the attenuation the LFO adds now.
    am: i32,
    /// Derived: the next samples at whose start an envelope, and the LFO, may change.
    next_eg: usize,
    next_lfo: usize,
}

/// An operator's output (-8168..8168) at a phase.
#[inline(always)]
fn operate(wave: &[i16; WAVE_SPAN], phase: u32, modulation: i32) -> i32 {
    let at = SINE[((phase >> 10).wrapping_add(modulation as u32) & 0x3ff) as usize] as usize;
    // SAFETY: every entry of SINE is below WAVE_SPAN; `tables` does not compile otherwise.
    unsafe { *wave.get_unchecked(at) as i32 }
}

/// Splits a packed sample into left and right: 16 bits a side, in units of 32.
#[inline(always)]
pub fn sides(sample: i32) -> (i32, i32) {
    (sample as i16 as i32 * 32, (sample.wrapping_add(0x8000) >> 16) * 32)
}

impl Channel {
    const RESET: Channel = Channel {
        op: [Op::RESET; 4],
        fnum: 0,
        block: 0,
        alg: 0,
        fb: 0,
        pan_l: true,
        pan_r: true,
        ams: 0,
        fms: 0,
        fb0: 0,
        fb1: 0,
        at: 0,
        sounding: false,
        am: 0,
        next_eg: NEVER,
        next_lfo: NEVER,
    };

    /// 1 for each side the channel is switched to, laid out as for `sides`.
    fn pan(&self) -> i32 {
        self.pan_l as i32 | (self.pan_r as i32) << 16
    }

    /// Adds the channel's next samples to `mix`. Envelopes and frequencies are constant during them.
    fn render(&mut self, mix: &mut [i32]) {
        if !self.sounding {
            // All four operators are fully attenuated. Their phases stand still meanwhile, which cannot be heard: a
            // key-on restarts the phase anyway.
            self.fb0 = 0;
            self.fb1 = 0;
            return;
        }
        match self.alg {
            0 => self.play::<0>(mix),
            1 => self.play::<1>(mix),
            2 => self.play::<2>(mix),
            3 => self.play::<3>(mix),
            4 => self.play::<4>(mix),
            5 => self.play::<5>(mix),
            6 => self.play::<6>(mix),
            _ => self.play::<7>(mix),
        }
    }

    fn play<const ALG: i32>(&mut self, mix: &mut [i32]) {
        let am = self.am;
        let [w1, w2, w3, w4] = self.op.each_ref().map(|op| {
            let att = (if op.am { op.att + am } else { op.att }).clamp(0, SILENT) as usize;
            WAVE[att * 8..].first_chunk::<WAVE_SPAN>().unwrap()
        });
        let [mut p1, mut p2, mut p3, mut p4] = self.op.each_ref().map(|op| op.phase as u32);
        let [i1, i2, i3, i4] = self.op.each_ref().map(|op| op.inc as u32);
        let pan = self.pan();
        let (feedback, shift) = if self.fb != 0 { (!0, 10 - self.fb) } else { (0, 0) };
        let (mut fb0, mut fb1) = (self.fb0, self.fb1);
        for sample in mix {
            let s1 = operate(w1, p1, ((fb0 + fb1) & feedback) >> shift);
            fb1 = fb0;
            fb0 = s1;
            let m = s1 >> 1;
            let out = match ALG {
                0 => operate(w4, p4, operate(w3, p3, operate(w2, p2, m) >> 1) >> 1),
                1 => operate(w4, p4, operate(w3, p3, (s1 + operate(w2, p2, 0)) >> 1) >> 1),
                2 => operate(w4, p4, (s1 + operate(w3, p3, operate(w2, p2, 0) >> 1)) >> 1),
                3 => operate(w4, p4, (operate(w2, p2, m) + operate(w3, p3, 0)) >> 1),
                4 => operate(w2, p2, m) + operate(w4, p4, operate(w3, p3, 0) >> 1),
                5 => operate(w2, p2, m) + operate(w3, p3, m) + operate(w4, p4, m),
                6 => operate(w2, p2, m) + operate(w3, p3, 0) + operate(w4, p4, 0),
                _ => s1 + operate(w2, p2, 0) + operate(w3, p3, 0) + operate(w4, p4, 0),
            };
            // One operator alone stays within the channel's 14 bits. The DAC takes the top 9.
            let out = if ALG < 4 { out } else { out.clamp(-8192, 8191) } >> 5;
            *sample = sample.wrapping_add(out * pan);
            p1 = p1.wrapping_add(i1);
            p2 = p2.wrapping_add(i2);
            p3 = p3.wrapping_add(i3);
            p4 = p4.wrapping_add(i4);
        }
        (self.fb0, self.fb1) = (fb0, fb1);
        for (op, phase) in self.op.iter_mut().zip([p1, p2, p3, p4]) {
            op.phase = (phase & 0xfffff) as i32;
        }
    }
}

pub struct Ym2612 {
    /// The sample now at the output: the sum of the channels panned to each side, each channel -8192..8191.
    pub out_l: i32,
    pub out_r: i32,
    /// The buffered samples, with the channels rendered so far added (see `sides`).
    pub mix: Vec<i32>,
    /// The number of buffered samples.
    time: usize,
    ch: [Channel; 6],
    /// Channel 3's separate frequencies, indexed as registers $A8, $A9, $AA.
    fnum3: [i32; 3],
    block3: [i32; 3],
    /// A bit for each channel with a changed register or key, whose derived values must be recomputed.
    stale: u8,
    addr: i32,
    part: usize,
    fnum_latch: i32,
    fnum3_latch: i32,
    ch3_mode: i32,
    /// Channel 3's operators are keyed by timer A in CSM mode, for one sample.
    csm_key: bool,
    dac: i32,
    dac_enable: bool,
    /// The sample at whose start the LFO and the envelope clock had the values below.
    clocks_at: usize,
    lfo_enable: bool,
    lfo_rate: i32,
    lfo_divider: i32,
    lfo_counter: i32,
    eg_divider: i32,
    eg_counter: i32,
    timer_a_load: i32,
    timer_a_count: i32,
    timer_b_load: i32,
    timer_b_count: i32,
    timer_b_sub: i32,
    timer_ctl: i32,
    status: i32,
    busy_until: i64,
}

impl Default for Ym2612 {
    fn default() -> Self {
        Self::new()
    }
}

impl Ym2612 {
    pub fn new() -> Self {
        Self::with(vec![0; YM_BUFFER])
    }

    fn with(mix: Vec<i32>) -> Self {
        Ym2612 {
            out_l: 0,
            out_r: 0,
            mix,
            time: 0,
            ch: [Channel::RESET; 6],
            fnum3: [0; 3],
            block3: [0; 3],
            stale: ALL_CHANNELS,
            addr: 0,
            part: 0,
            fnum_latch: 0,
            fnum3_latch: 0,
            ch3_mode: 0,
            csm_key: false,
            dac: 0x80,
            dac_enable: false,
            clocks_at: 0,
            lfo_enable: false,
            lfo_rate: 0,
            lfo_divider: 0,
            lfo_counter: 0,
            eg_divider: 0,
            eg_counter: 0,
            timer_a_load: 0,
            timer_a_count: 0,
            timer_b_load: 0,
            timer_b_count: 0,
            timer_b_sub: 0,
            timer_ctl: 0,
            status: 0,
            busy_until: 0,
        }
    }

    /// The chip's reset line (on the Genesis it is the Z80's): clears every register. The buffer must be empty.
    pub fn reset(&mut self) {
        *self = Self::with(core::mem::take(&mut self.mix));
    }

    /// A write to one of the four ports: 0 and 2 are the address ports of parts I and II, 1 and 3 the data ports.
    pub fn write(&mut self, port: i32, value: i32) {
        match port & 3 {
            0 => {
                self.addr = value;
                self.part = 0;
            }
            2 => {
                self.addr = value;
                self.part = 1;
            }
            _ => self.write_reg(self.part, self.addr, value),
        }
    }

    /// Sets when the busy flag of the last data write ends (the sound board knows the chip's clock phase).
    pub fn set_busy_end(&mut self, at: i64) {
        self.busy_until = at;
    }

    /// The status byte: bit 7 busy, bit 1 timer B overflowed, bit 0 timer A overflowed.
    pub fn read(&self, now: i64) -> i32 {
        if now < self.busy_until {
            self.status | 0x80
        } else {
            self.status
        }
    }

    fn write_reg(&mut self, part: usize, reg: i32, v: i32) {
        if reg < 0x30 {
            if part == 0 {
                self.write_global(reg, v);
            }
            return;
        }
        let c = (reg & 3) as usize;
        if c == 3 {
            return;
        }
        let ch = match reg & 0xfc {
            0xa4 => {
                self.fnum_latch = v & 0x3f;
                return;
            }
            0xac => {
                self.fnum3_latch = v & 0x3f;
                return;
            }
            0xa8 if part == 0 => 2,
            0xa8 => return,
            _ => c + part * 3,
        };
        self.run_channel(ch);
        self.stale |= 1 << ch;
        let channel = &mut self.ch[ch];
        if reg < 0xa0 {
            let index = SLOT_TO_OP[((reg >> 2) & 3) as usize];
            let op = &mut channel.op[index];
            match reg & 0xf0 {
                0x30 => {
                    op.dt = (v >> 4) & 7;
                    op.mul = v & 15;
                    self.update_channel(ch);
                }
                0x40 => op.tl = (v & 0x7f) << 3,
                0x50 => {
                    op.ks = v >> 6;
                    op.ar = v & 31;
                    self.update_channel(ch);
                }
                0x60 => {
                    op.am = v & 0x80 != 0;
                    op.dr = v & 31;
                }
                0x70 => op.sr = v & 31,
                0x80 => {
                    op.sl = (if v >> 4 == 15 { 31 } else { v >> 4 }) << 5;
                    op.rr = ((v & 15) << 1) | 1;
                }
                _ => {
                    op.ssg = v & 15;
                    if v & 8 == 0 {
                        op.ssg_inv = false;
                    }
                }
            }
            return;
        }
        match reg & 0xfc {
            0xa0 => {
                channel.fnum = ((self.fnum_latch & 7) << 8) | v;
                channel.block = (self.fnum_latch >> 3) & 7;
                self.update_channel(ch);
            }
            0xa8 => {
                self.fnum3[c] = ((self.fnum3_latch & 7) << 8) | v;
                self.block3[c] = (self.fnum3_latch >> 3) & 7;
                self.update_channel(ch);
            }
            0xb0 => {
                channel.fb = (v >> 3) & 7;
                channel.alg = v & 7;
            }
            0xb4 => {
                channel.pan_l = v & 0x80 != 0;
                channel.pan_r = v & 0x40 != 0;
                channel.ams = (v >> 4) & 3;
                channel.fms = v & 7;
                self.update_channel(ch);
            }
            _ => {}
        }
    }

    fn write_global(&mut self, reg: i32, v: i32) {
        match reg {
            0x22 => {
                if (self.lfo_enable, self.lfo_rate) == (v & 8 != 0, v & 7) {
                    return;
                }
                self.run_channels();
                self.move_clocks();
                self.stale = ALL_CHANNELS;
                self.lfo_enable = v & 8 != 0;
                self.lfo_rate = v & 7;
                if !self.lfo_enable {
                    // Switched off, the LFO is held at the start of its cycle.
                    self.lfo_counter = 0;
                    self.lfo_divider = 0;
                    for ch in 0..6 {
                        self.update_channel(ch);
                    }
                }
            }
            0x24 => self.timer_a_load = (self.timer_a_load & 3) | (v << 2),
            0x25 => self.timer_a_load = (self.timer_a_load & 0x3fc) | (v & 3),
            0x26 => self.timer_b_load = v,
            0x27 => {
                // Bits 0-1 start the timers (a timer loads its count as it starts), bits 2-3 let
                // an overflow set its flag, bits 4-5 clear the flags, bits 6-7 are channel 3's mode.
                let started = v & !self.timer_ctl;
                if started & 1 != 0 {
                    self.timer_a_count = self.timer_a_load;
                }
                if started & 2 != 0 {
                    self.timer_b_count = self.timer_b_load;
                    self.timer_b_sub = 0;
                }
                self.timer_ctl = v & 0x0f;
                if v & 0x10 != 0 {
                    self.status &= !1;
                }
                if v & 0x20 != 0 {
                    self.status &= !2;
                }
                let mode = v >> 6;
                if mode != self.ch3_mode {
                    self.run_channel(2);
                    self.stale |= 1 << 2;
                    self.ch3_mode = mode;
                    self.update_channel(2);
                }
            }
            0x28 => {
                let c = (v & 3) as usize;
                if c == 3 {
                    return;
                }
                let ch = c + if v & 4 != 0 { 3 } else { 0 };
                self.run_channel(ch);
                self.stale |= 1 << ch;
                let csm = ch == 2 && self.csm_key;
                for (i, op) in self.ch[ch].op.iter_mut().enumerate() {
                    op.key_reg = (v >> (4 + i)) & 1 != 0;
                    op.key(op.key_reg || csm);
                }
            }
            0x2a => {
                if self.dac_enable && v != self.dac {
                    self.run_channel(5);
                }
                self.dac = v;
            }
            0x2b => {
                self.run_channel(5);
                self.dac_enable = v & 0x80 != 0;
            }
            _ => {}
        }
    }

    /// Recomputes the phase increments and key-scale values of a channel's four operators.
    fn update_channel(&mut self, ch: usize) {
        let lfo = self.lfo_before(self.ch[ch].at);
        for index in 0..4 {
            self.update_op(ch, index, lfo);
        }
    }

    /// `lfo` is the LFO's position in its cycle.
    fn update_op(&mut self, ch: usize, index: usize, lfo: i32) {
        let channel = &mut self.ch[ch];
        let mut fnum = channel.fnum;
        let mut block = channel.block;
        if ch == 2 && self.ch3_mode != 0 && index != 3 {
            fnum = self.fnum3[CH3_INDEX[index]];
            block = self.block3[CH3_INDEX[index]];
        }
        let op = &mut channel.op[index];
        // Key code: the block and the top of the frequency number, rounded as the chip does.
        let f11 = fnum >> 10;
        let upper = (fnum >> 7) & 7;
        let low = if f11 != 0 { upper != 0 } else { upper == 7 };
        let kc = (block << 2) | (f11 << 1) | low as i32;
        op.ksv = kc >> (3 - op.ks);

        // The frequency number is kept one bit finer so that pitch modulation has room.
        let mut f = fnum << 1;
        if self.lfo_enable && channel.fms != 0 {
            let scale = PM_SCALE[(channel.fms * 32 + (lfo >> 2)) as usize];
            f = (f + (f as f64 * scale) as i32) & 0xfff;
        }
        let mut inc = (f << block) >> 2;
        if op.dt & 3 != 0 {
            let d = DETUNE[((op.dt & 3) * 32 + kc) as usize];
            inc = (if op.dt & 4 != 0 { inc - d } else { inc + d }) & 0x1ffff;
        }
        op.inc = (if op.mul != 0 { inc * op.mul } else { inc >> 1 }) & 0xfffff;
    }

    /// The number of LFO steps before sample `at`, and the sample of the next one.
    fn lfo_steps(&self, at: usize) -> (usize, usize) {
        let period = LFO_PERIOD[(self.lfo_rate & 7) as usize] as usize;
        let first = self.clocks_at + (period - 1).saturating_sub(self.lfo_divider as usize);
        let steps = if at > first { (at - 1 - first) / period + 1 } else { 0 };
        (steps, first + steps * period)
    }

    /// The LFO's position in its cycle of 128 before sample `at`.
    fn lfo_before(&self, at: usize) -> i32 {
        if self.lfo_enable { (self.lfo_counter + self.lfo_steps(at).0 as i32) & 127 } else { 0 }
    }

    /// The envelope counter after `clocks` more clocks. It runs 1 to 4095.
    fn eg_after(&self, clocks: usize) -> i32 {
        let counter = self.eg_counter + clocks as i32;
        if counter > 4095 { counter - 4095 } else { counter }
    }

    /// The number of envelope clocks before sample `at`.
    fn eg_clocks(&self, at: usize) -> usize {
        (self.eg_divider as usize + at - self.clocks_at) / EG_PERIOD
    }

    /// The first sample from `at` on that begins with an envelope clock whose counter has none of
    /// the bits of `mask`, which is one less than a power of two.
    fn next_eg(&self, at: usize, mask: i32) -> usize {
        if mask == EG_NEVER {
            return NEVER;
        }
        let clocks = self.eg_clocks(at) + 1;
        let counter = self.eg_after(clocks);
        let next = (counter + mask) & !mask;
        // After 4095 the counter restarts at 1.
        let wait = if next <= 4095 { next - counter } else { 4095 - counter + mask + 1 };
        self.clocks_at + (clocks + wait as usize) * EG_PERIOD - 1 - self.eg_divider as usize
    }

    /// Brings the LFO and the envelope clock to the current sample; every channel must already be there.
    fn move_clocks(&mut self) {
        let clocks = self.eg_clocks(self.time);
        self.eg_counter = self.eg_after(clocks);
        self.eg_divider = ((self.eg_divider as usize + self.time - self.clocks_at) % EG_PERIOD) as i32;
        if self.lfo_enable {
            let (steps, next) = self.lfo_steps(self.time);
            self.lfo_counter = (self.lfo_counter + steps as i32) & 127;
            if steps == 0 {
                self.lfo_divider += (self.time - self.clocks_at) as i32;
            } else {
                self.lfo_divider = LFO_PERIOD[(self.lfo_rate & 7) as usize] - 1 - (next - self.time) as i32;
            }
        }
        self.clocks_at = self.time;
    }

    /// The LFO's amplitude wave as a channel takes it: a triangle that starts at its deepest point.
    fn lfo_am(&self, ch: usize, lfo: i32) -> i32 {
        ((if lfo < 64 { lfo ^ 63 } else { lfo & 63 }) << 1) >> AM_SHIFT[(self.ch[ch].ams & 3) as usize]
    }

    /// Recomputes the values derived from a channel's envelopes, before sample `at`.
    fn renew_envelopes(&mut self, ch: usize, at: usize) {
        let channel = &mut self.ch[ch];
        channel.sounding = channel.op.iter().any(|op| !op.silent());
        let mask = channel.op.iter().fold(EG_NEVER, |mask, op| mask & op.eg_mask);
        self.ch[ch].next_eg = self.next_eg(at, mask);
    }

    /// Recomputes all derived values of a channel.
    fn renew(&mut self, ch: usize) {
        self.stale &= !(1 << ch);
        let at = self.ch[ch].at;
        self.ch[ch].op.iter_mut().for_each(Op::refresh);
        self.renew_envelopes(ch, at);
        let am = self.lfo_am(ch, self.lfo_before(at));
        let next = self.lfo_steps(at).1;
        let channel = &mut self.ch[ch];
        let moved = channel.fms != 0 || (channel.ams != 0 && channel.op.iter().any(|op| op.am));
        channel.am = am;
        channel.next_lfo = if self.lfo_enable && moved { next } else { NEVER };
    }

    /// Handles the events at the start of a channel's next sample.
    fn events(&mut self, ch: usize) {
        let at = self.ch[ch].at;
        if self.ch[ch].next_lfo == at {
            let lfo = self.lfo_before(at + 1);
            if self.ch[ch].fms != 0 && lfo & 3 == 0 {
                for index in 0..4 {
                    self.update_op(ch, index, lfo);
                }
            }
            self.ch[ch].am = self.lfo_am(ch, lfo);
            self.ch[ch].next_lfo = self.lfo_steps(at + 1).1;
        }
        if self.ch[ch].next_eg == at {
            let counter = self.eg_after(self.eg_clocks(at + 1));
            for op in &mut self.ch[ch].op {
                if counter & op.eg_mask == 0 {
                    op.envelope_step(counter);
                    op.refresh();
                }
            }
            self.renew_envelopes(ch, at + 1);
        }
    }

    /// Renders a channel into the buffered samples that lack it.
    fn run_channel(&mut self, ch: usize) {
        if self.ch[ch].at == self.time {
            return;
        }
        if self.stale & (1 << ch) != 0 {
            self.renew(ch);
        }
        loop {
            let channel = &mut self.ch[ch];
            let until = self.time.min(channel.next_eg).min(channel.next_lfo);
            let mix = &mut self.mix[channel.at..until];
            if ch == 5 && self.dac_enable {
                let level = ((self.dac - 0x80) << 1) * channel.pan();
                mix.iter_mut().for_each(|sample| *sample = sample.wrapping_add(level));
            } else if !mix.is_empty() {
                channel.render(mix);
            }
            channel.at = until;
            if until == self.time {
                return;
            }
            self.events(ch);
        }
    }

    fn run_channels(&mut self) {
        for ch in 0..6 {
            self.run_channel(ch);
        }
    }

    /// The number of samples in `mix`.
    pub fn buffered(&self) -> usize {
        self.time
    }

    /// Completes the samples in `mix`.
    pub fn finish(&mut self) {
        self.run_channels();
        self.move_clocks();
    }

    /// Empties `mix`.
    pub fn clear(&mut self) {
        self.mix[..self.time].fill(0);
        self.time = 0;
        self.clocks_at = 0;
        self.ch.iter_mut().for_each(|ch| ch.at = 0);
        self.stale = ALL_CHANNELS;
    }

    /// Advances by `n` samples (144 input clocks each). `mix` holds at most `YM_BUFFER`.
    pub fn advance(&mut self, n: usize) {
        let mut left = n;
        if self.timer_ctl & 1 != 0 {
            if self.ch3_mode == 2 {
                // CSM: each overflow of timer A keys channel 3's four operators.
                while left as i32 >= 1024 - self.timer_a_count {
                    let first = (1024 - self.timer_a_count) as usize;
                    left -= first;
                    self.add_samples(first);
                    self.run_timer_a(first as i32);
                    self.key_csm(true);
                }
            }
            self.run_timer_a(left as i32);
        }
        self.add_samples(left);
        if self.timer_ctl & 2 != 0 {
            self.timer_b_sub += n as i32;
            self.timer_b_count += self.timer_b_sub >> 4;
            self.timer_b_sub &= 15;
            if self.timer_b_count >= 256 {
                self.timer_b_count = self.timer_b_load + (self.timer_b_count - 256) % (256 - self.timer_b_load);
                self.status |= (self.timer_ctl & 8) >> 2;
            }
        }
    }

    fn add_samples(&mut self, n: usize) {
        if n != 0 && self.csm_key {
            // The CSM key lasts one sample; the key register's own bits stay.
            self.key_csm(false);
        }
        self.time += n;
    }

    fn key_csm(&mut self, on: bool) {
        self.run_channel(2);
        self.stale |= 1 << 2;
        self.csm_key = on;
        for op in &mut self.ch[2].op {
            op.key(on || op.key_reg);
        }
    }

    fn run_timer_a(&mut self, steps: i32) {
        self.timer_a_count += steps;
        if self.timer_a_count >= 1024 {
            self.timer_a_count = self.timer_a_load + (self.timer_a_count - 1024) % (1024 - self.timer_a_load);
            self.status |= (self.timer_ctl & 4) >> 2;
        }
    }
}

impl Ym2612 {
    /// Whether the chip can go on with these values: none leads past a table's end, divides by 0 or never ends.
    pub(crate) fn fits(&self) -> bool {
        let op = |op: &Op| {
            [op.dt, op.ks, op.ar, op.dr, op.sr, op.rr, op.ksv].into_iter().all(|v| (0..64).contains(&v))
                && (0..=ENV_MAX).contains(&op.env)
        };
        let channel = |ch: &Channel| {
            ch.op.iter().all(op) && (0..0x800).contains(&ch.fnum) && [ch.block, ch.alg, ch.fb, ch.ams, ch.fms].into_iter().all(|v| (0..8).contains(&v))
        };
        self.ch.iter().all(channel)
            && self.fnum3.iter().all(|fnum| (0..0x800).contains(fnum))
            && self.block3.iter().all(|block| (0..8).contains(block))
            && self.part < 2
            && (0..=4095).contains(&self.eg_counter)
            && (0..EG_PERIOD as i32).contains(&self.eg_divider)
            && [self.timer_a_load, self.timer_a_count].into_iter().all(|v| (0..1024).contains(&v))
            && [self.timer_b_load, self.timer_b_count].into_iter().all(|v| (0..256).contains(&v))
            && [self.timer_b_sub, self.lfo_counter, self.lfo_divider].into_iter().all(|v| (0..4096).contains(&v))
    }
}

crate::state::keep!(Op:
    dt, mul, tl, ks, ar, am, dr, sr, sl, rr, phase, inc, env, state, keyed, key_reg, ssg, ssg_inv,
    ssg_held, ksv
);

crate::state::keep!(Channel:
    op, fnum, block, alg, fb, pan_l, pan_r, ams, fms, fb0, fb1
);

// Valid only while no samples are buffered.
crate::state::keep!(Ym2612:
    out_l, out_r, ch, fnum3, block3, addr, part, fnum_latch, fnum3_latch, ch3_mode, csm_key, dac, dac_enable,
    lfo_enable, lfo_rate, lfo_divider, lfo_counter, eg_divider, eg_counter, timer_a_load, timer_a_count,
    timer_b_load, timer_b_count, timer_b_sub, timer_ctl, status, busy_until
);

impl crate::state::Keep for State {
    fn keep(&mut self, s: &mut crate::state::Stream) {
        let mut n = *self as u8;
        n.keep(s);
        *self = match n {
            0 => State::Attack,
            1 => State::Decay,
            2 => State::Sustain,
            _ => State::Release,
        };
    }
}
