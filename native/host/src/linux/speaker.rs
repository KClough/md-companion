// SPDX-License-Identifier: GPL-3.0-only
//! Sound output through ALSA.

use super::sys::*;
use crate::sound::{CAPACITY, LEAST_CAPACITY};
use crate::speaker::Device;
use crate::{note, RATE};
use core::cell::Cell;
use core::ffi::{c_int, c_ulong};

/// The ALSA period asked for, in pairs: 5 ms. A longer one needs more latency.
const BURST: c_ulong = 240;

pub struct Stream {
    pcm: Ptr,
    capacity: usize,
    burst: usize,
    underruns: Cell<i32>,
}

// SAFETY: ALSA lets any thread use a device, one at a time.
unsafe impl Send for Stream {}

impl Drop for Stream {
    fn drop(&mut self) {
        // SAFETY: opened, and closed here only.
        unsafe { snd_pcm_close(self.pcm) };
    }
}

impl Device for Stream {
    fn open() -> Option<Stream> {
        // Without a playback device, such as `pcmC0D0p`, ALSA would write into the log at each try.
        let plays = |name: &str| name.starts_with("pcm") && name.ends_with('p');
        if !std::fs::read_dir("/dev/snd").ok()?.flatten().any(|e| e.file_name().to_str().is_some_and(plays)) {
            return None;
        }
        let mut stream = Stream { pcm: core::ptr::null_mut(), capacity: 0, burst: 0, underruns: Cell::new(0) };
        let (mut room, mut burst): (c_ulong, c_ulong) = (CAPACITY as c_ulong, BURST);
        // SAFETY: the device is used only once it is open; from then on `stream` closes it.
        unsafe {
            if snd_pcm_open(&mut stream.pcm, c"default".as_ptr(), PCM_PLAYBACK, PCM_NONBLOCK) < 0 {
                core::mem::forget(stream);
                return None;
            }
            let (pcm, mut wish) = (stream.pcm, core::ptr::null_mut());
            if snd_pcm_hw_params_malloc(&mut wish) < 0 {
                return None;
            }
            let taken = snd_pcm_hw_params_any(pcm, wish) >= 0
                && snd_pcm_hw_params_set_access(pcm, wish, PCM_INTERLEAVED) >= 0
                && snd_pcm_hw_params_set_format(pcm, wish, PCM_S16_LE) >= 0
                && snd_pcm_hw_params_set_channels(pcm, wish, 2) >= 0
                && snd_pcm_hw_params_set_rate(pcm, wish, RATE, 0) >= 0
                && snd_pcm_hw_params_set_buffer_size_near(pcm, wish, &mut room) >= 0
                && snd_pcm_hw_params_set_period_size_near(pcm, wish, &mut burst, core::ptr::null_mut()) >= 0
                && snd_pcm_hw_params(pcm, wish) >= 0;
            snd_pcm_hw_params_free(wish);
            if !taken {
                return None;
            }
        }
        (stream.capacity, stream.burst) = (room as usize, burst as usize);
        note(&format!("sound: burst {burst}, room {room}"));
        (stream.capacity >= LEAST_CAPACITY && stream.write(&[[0; 2]; LEAST_CAPACITY]) > 0).then_some(stream)
    }

    /// ALSA cannot change this while the device is open. It does not matter: only what was written waits.
    fn resize(&self, _: usize) {}

    fn burst(&self) -> usize {
        self.burst
    }

    fn capacity(&self) -> usize {
        self.capacity
    }

    fn write(&self, sound: &[[i16; 2]]) -> i32 {
        // SAFETY: the device is open and takes pairs of 16-bit samples.
        unsafe {
            let write = || snd_pcm_writei(self.pcm, sound.as_ptr(), sound.len() as c_ulong);
            let mut taken = write();
            if [-EPIPE, -ESTRPIPE].contains(&taken) {
                self.underruns.set(self.underruns.get() + 1);
                snd_pcm_recover(self.pcm, taken as c_int, 1);
                taken = write();
            }
            // By itself a device may wait for its start threshold.
            if snd_pcm_state(self.pcm) == PCM_PREPARED {
                snd_pcm_start(self.pcm);
            }
            if taken == -EAGAIN { 0 } else { taken as i32 }
        }
    }

    fn waiting(&self) -> usize {
        // SAFETY: the device is open.
        let free = unsafe { snd_pcm_avail(self.pcm) };
        if free < 0 { 0 } else { self.capacity.saturating_sub(free as usize) }
    }

    fn pause(&self) {
        // SAFETY: the device is open.
        unsafe { snd_pcm_drop(self.pcm) };
    }

    fn resume(&self) -> bool {
        // SAFETY: the device is open.
        unsafe { snd_pcm_prepare(self.pcm) == 0 }
    }

    fn underruns(&self) -> i32 {
        self.underruns.get()
    }
}
