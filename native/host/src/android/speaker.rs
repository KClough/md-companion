// SPDX-License-Identifier: GPL-3.0-only
//! Sound output through AAudio.

use super::sys::*;
use crate::sound::{CAPACITY, LEAST_CAPACITY};
use crate::speaker::Device;
use crate::{note, RATE};

pub struct Stream(Ptr);

// SAFETY: AAudio allows a stream to be used from any thread, one at a time.
unsafe impl Send for Stream {}

impl Drop for Stream {
    fn drop(&mut self) {
        // SAFETY: opened successfully, and closed only here.
        unsafe { AAudioStream_close(self.0) };
    }
}

impl Stream {
    fn try_open(sharing: i32, performance: i32) -> Option<Stream> {
        let mut builder = core::ptr::null_mut();
        let mut stream = core::ptr::null_mut();
        // SAFETY: the builder is used only if it was made, and is deleted once.
        unsafe {
            if AAudio_createStreamBuilder(&mut builder) != 0 {
                return None;
            }
            AAudioStreamBuilder_setSampleRate(builder, RATE as i32);
            AAudioStreamBuilder_setChannelCount(builder, 2);
            AAudioStreamBuilder_setFormat(builder, AAUDIO_FORMAT_PCM_I16);
            AAudioStreamBuilder_setSharingMode(builder, sharing);
            AAudioStreamBuilder_setPerformanceMode(builder, performance);
            AAudioStreamBuilder_setUsage(builder, AAUDIO_USAGE_GAME);
            AAudioStreamBuilder_setContentType(builder, AAUDIO_CONTENT_TYPE_MUSIC);
            AAudioStreamBuilder_setBufferCapacityInFrames(builder, CAPACITY as i32);
            let result = AAudioStreamBuilder_openStream(builder, &mut stream);
            AAudioStreamBuilder_delete(builder);
            (result == 0 && !stream.is_null()).then_some(Stream(stream))
        }
    }

    fn start(&self, room: usize) -> bool {
        // SAFETY: the stream is open.
        unsafe {
            if AAudioStream_getBufferCapacityInFrames(self.0) < room as i32 {
                return false;
            }
            // Some systems start to play only once the whole buffer is full.
            let size = AAudioStream_setBufferSizeInFrames(self.0, room as i32);
            if size < room as i32 {
                return false;
            }
            self.write(&vec![[0; 2]; size as usize]);
            let started = AAudioStream_requestStart(self.0) == 0;
            note(&format!(
                "sound: {} pairs a second, burst {}, room {} of {}, {}, {}",
                AAudioStream_getSampleRate(self.0),
                self.burst(),
                size,
                AAudioStream_getBufferCapacityInFrames(self.0),
                if AAudioStream_getSharingMode(self.0) == AAUDIO_SHARING_MODE_EXCLUSIVE { "ours alone" } else { "shared" },
                if started { "started" } else { "not started" },
            ));
            started
        }
    }
}

impl Device for Stream {
    fn open() -> Option<Stream> {
        // From the lowest latency (MMAP, straight into the hardware's buffer) to the highest (the normal mixer).
        let modes = [
            (AAUDIO_SHARING_MODE_EXCLUSIVE, AAUDIO_PERFORMANCE_MODE_LOW_LATENCY),
            (AAUDIO_SHARING_MODE_SHARED, AAUDIO_PERFORMANCE_MODE_LOW_LATENCY),
            (AAUDIO_SHARING_MODE_SHARED, AAUDIO_PERFORMANCE_MODE_NONE),
        ];
        modes.iter().find_map(|&(sharing, performance)| {
            let stream = Stream::try_open(sharing, performance)?;
            stream.start(LEAST_CAPACITY).then_some(stream)
        })
    }

    fn resize(&self, room: usize) {
        // SAFETY: the stream is open.
        unsafe { AAudioStream_setBufferSizeInFrames(self.0, room as i32) };
    }

    fn burst(&self) -> usize {
        // SAFETY: the stream is open.
        unsafe { AAudioStream_getFramesPerBurst(self.0) }.max(0) as usize
    }

    fn capacity(&self) -> usize {
        // SAFETY: the stream is open.
        unsafe { AAudioStream_getBufferCapacityInFrames(self.0) }.max(0) as usize
    }

    fn write(&self, sound: &[[i16; 2]]) -> i32 {
        // SAFETY: the stream is open and takes pairs of 16-bit samples.
        unsafe { AAudioStream_write(self.0, sound.as_ptr().cast(), sound.len() as i32, 0) }
    }

    fn waiting(&self) -> usize {
        // SAFETY: the stream is open.
        unsafe { AAudioStream_getFramesWritten(self.0) - AAudioStream_getFramesRead(self.0) }.max(0) as usize
    }

    fn resume(&self) -> bool {
        // SAFETY: the stream is open.
        unsafe { AAudioStream_requestStart(self.0) == 0 }
    }

    fn pause(&self) {
        // SAFETY: the stream is open.
        unsafe { AAudioStream_requestPause(self.0) };
    }

    fn underruns(&self) -> i32 {
        // SAFETY: the stream is open.
        unsafe { AAudioStream_getXRunCount(self.0) }
    }
}
