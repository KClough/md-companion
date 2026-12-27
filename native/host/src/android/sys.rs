// SPDX-License-Identifier: GPL-3.0-only
//! Declarations of the Android functions used here, as in the headers of the NDK.

use core::ffi::{c_char, c_int, c_void};

pub type Ptr = *mut c_void;

#[link(name = "log")]
extern "C" {
    pub fn __android_log_write(priority: c_int, tag: *const c_char, text: *const c_char) -> c_int;
    pub fn __android_log_is_loggable(priority: c_int, tag: *const c_char, otherwise: c_int) -> c_int;
}

extern "C" {
    pub fn dlopen(name: *const c_char, flags: c_int) -> Ptr;
    pub fn dlsym(library: Ptr, name: *const c_char) -> Ptr;
    pub fn setpriority(which: c_int, who: u32, priority: c_int) -> c_int;
}

pub type Tick = unsafe extern "C" fn(nanos: i64, data: Ptr);
pub type VsyncTick = unsafe extern "C" fn(ticks: *const c_void, data: Ptr);

#[link(name = "android")]
extern "C" {
    pub fn ALooper_prepare(options: c_int) -> Ptr;
    pub fn ALooper_acquire(looper: Ptr);
    pub fn ALooper_pollOnce(millis: c_int, fd: *mut c_int, events: *mut c_int, data: *mut Ptr) -> c_int;
    pub fn ALooper_wake(looper: Ptr);
    pub fn AChoreographer_getInstance() -> Ptr;
    pub fn AChoreographer_postFrameCallback64(choreographer: Ptr, call: Tick, data: Ptr);
    pub fn AChoreographer_registerRefreshRateCallback(choreographer: Ptr, call: Tick, data: Ptr);
    pub fn ANativeWindow_fromSurface(env: Ptr, surface: Ptr) -> Ptr;
    pub fn ANativeWindow_release(window: Ptr);
}

#[link(name = "nativewindow")]
extern "C" {
    pub fn ANativeWindow_setFrameRate(window: Ptr, rate: f32, compatibility: i8) -> i32;
}
pub const FRAME_RATE_FIXED_SOURCE: i8 = 1;

pub const AAUDIO_FORMAT_PCM_I16: i32 = 1;
pub const AAUDIO_SHARING_MODE_EXCLUSIVE: i32 = 0;
pub const AAUDIO_SHARING_MODE_SHARED: i32 = 1;
pub const AAUDIO_PERFORMANCE_MODE_NONE: i32 = 10;
pub const AAUDIO_PERFORMANCE_MODE_LOW_LATENCY: i32 = 12;
pub const AAUDIO_USAGE_GAME: i32 = 14;
pub const AAUDIO_CONTENT_TYPE_MUSIC: i32 = 2;

#[link(name = "aaudio")]
extern "C" {
    pub fn AAudio_createStreamBuilder(out: *mut Ptr) -> i32;
    pub fn AAudioStreamBuilder_setSampleRate(builder: Ptr, rate: i32);
    pub fn AAudioStreamBuilder_setChannelCount(builder: Ptr, count: i32);
    pub fn AAudioStreamBuilder_setFormat(builder: Ptr, format: i32);
    pub fn AAudioStreamBuilder_setSharingMode(builder: Ptr, mode: i32);
    pub fn AAudioStreamBuilder_setPerformanceMode(builder: Ptr, mode: i32);
    pub fn AAudioStreamBuilder_setUsage(builder: Ptr, usage: i32);
    pub fn AAudioStreamBuilder_setContentType(builder: Ptr, kind: i32);
    pub fn AAudioStreamBuilder_setBufferCapacityInFrames(builder: Ptr, pairs: i32);
    pub fn AAudioStreamBuilder_openStream(builder: Ptr, out: *mut Ptr) -> i32;
    pub fn AAudioStreamBuilder_delete(builder: Ptr) -> i32;
    pub fn AAudioStream_close(stream: Ptr) -> i32;
    pub fn AAudioStream_requestStart(stream: Ptr) -> i32;
    pub fn AAudioStream_requestPause(stream: Ptr) -> i32;
    pub fn AAudioStream_write(stream: Ptr, pairs: *const c_void, count: i32, nanos: i64) -> i32;
    pub fn AAudioStream_setBufferSizeInFrames(stream: Ptr, pairs: i32) -> i32;
    pub fn AAudioStream_getBufferCapacityInFrames(stream: Ptr) -> i32;
    pub fn AAudioStream_getFramesPerBurst(stream: Ptr) -> i32;
    pub fn AAudioStream_getXRunCount(stream: Ptr) -> i32;
    pub fn AAudioStream_getSampleRate(stream: Ptr) -> i32;
    pub fn AAudioStream_getSharingMode(stream: Ptr) -> i32;
    pub fn AAudioStream_getFramesWritten(stream: Ptr) -> i64;
    pub fn AAudioStream_getFramesRead(stream: Ptr) -> i64;
}

/// Looked up at run time, because older versions of Android do not have them: `AChoreographer_postVsyncCallback`,
/// `AChoreographerFrameCallbackData_getFrameTimeNanos`, `..._getPreferredFrameTimelineIndex` and
/// `..._getFrameTimelineDeadlineNanos`.
#[derive(Clone, Copy)]
pub struct Vsync {
    pub post: unsafe extern "C" fn(choreographer: Ptr, call: VsyncTick, data: Ptr),
    pub time: unsafe extern "C" fn(ticks: *const c_void) -> i64,
    pub preferred: unsafe extern "C" fn(ticks: *const c_void) -> usize,
    pub deadline: unsafe extern "C" fn(ticks: *const c_void, index: usize) -> i64,
}

impl Vsync {
    pub fn find() -> Option<Vsync> {
        const NOW: c_int = 2;
        // SAFETY: this library is linked with that one, so it is loaded already.
        let library = unsafe { dlopen(c"libandroid.so".as_ptr(), NOW) };
        if library.is_null() {
            return None;
        }
        let named = |name: &core::ffi::CStr| -> Option<Ptr> {
            // SAFETY: the library is open and stays so.
            let found = unsafe { dlsym(library, name.as_ptr()) };
            (!found.is_null()).then_some(found)
        };
        // SAFETY: the types are those of the NDK's `android/choreographer.h`.
        unsafe {
            Some(Vsync {
                post: core::mem::transmute::<Ptr, unsafe extern "C" fn(Ptr, VsyncTick, Ptr)>(named(
                    c"AChoreographer_postVsyncCallback",
                )?),
                time: core::mem::transmute::<Ptr, unsafe extern "C" fn(*const c_void) -> i64>(named(
                    c"AChoreographerFrameCallbackData_getFrameTimeNanos",
                )?),
                preferred: core::mem::transmute::<Ptr, unsafe extern "C" fn(*const c_void) -> usize>(named(
                    c"AChoreographerFrameCallbackData_getPreferredFrameTimelineIndex",
                )?),
                deadline: core::mem::transmute::<Ptr, unsafe extern "C" fn(*const c_void, usize) -> i64>(named(
                    c"AChoreographerFrameCallbackData_getFrameTimelineDeadlineNanos",
                )?),
            })
        }
    }
}
