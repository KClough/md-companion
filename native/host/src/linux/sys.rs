// SPDX-License-Identifier: GPL-3.0-only
//! The parts of the C library, libdrm, GBM and ALSA used here, as their headers declare them on 64-bit Linux.

use core::ffi::{c_char, c_int, c_long, c_uint, c_ulong};

pub use crate::gl::Ptr;

pub const POLLIN: i16 = 1;

#[repr(C)]
pub struct Poll {
    pub fd: c_int,
    pub events: i16,
    pub happened: i16,
}

/// glibc's `sigset_t`.
#[repr(C, align(8))]
pub struct Signals(pub [u8; 128]);

pub const SIG_BLOCK: c_int = 0;
pub const SIGHUP: c_int = 1;
pub const SIGINT: c_int = 2;
pub const SIGTERM: c_int = 15;
/// `O_NONBLOCK` and `O_CLOEXEC`, which `eventfd`, `signalfd` and `inotify_init1` take under names of their own.
pub const NONBLOCK: c_int = 0o4000;
pub const CLOEXEC: c_int = 0o2000000;
pub const IN_ATTRIB: u32 = 4;
pub const IN_CREATE: u32 = 0x100;

extern "C" {
    pub fn poll(fds: *mut Poll, count: c_ulong, millis: c_int) -> c_int;
    pub fn eventfd(start: c_uint, flags: c_int) -> c_int;
    pub fn signalfd(fd: c_int, signals: *const Signals, flags: c_int) -> c_int;
    pub fn sigaddset(signals: *mut Signals, signal: c_int) -> c_int;
    pub fn pthread_sigmask(how: c_int, signals: *const Signals, before: *mut Signals) -> c_int;
    pub fn inotify_init1(flags: c_int) -> c_int;
    pub fn inotify_add_watch(fd: c_int, path: *const c_char, what: u32) -> c_int;
    pub fn ioctl(fd: c_int, what: c_ulong, ...) -> c_int;
    pub fn setpriority(which: c_int, who: c_uint, priority: c_int) -> c_int;
}

#[repr(C)]
pub struct Resources {
    pub count_fbs: c_int,
    pub fbs: *mut u32,
    pub count_crtcs: c_int,
    pub crtcs: *mut u32,
    pub count_connectors: c_int,
    pub connectors: *mut u32,
    pub count_encoders: c_int,
    pub encoders: *mut u32,
    pub sizes: [u32; 4],
}

#[repr(C)]
#[derive(Clone, Copy)]
pub struct Mode {
    /// In kHz.
    pub clock: u32,
    pub width: u16,
    pub hsync_start: u16,
    pub hsync_end: u16,
    pub htotal: u16,
    pub hskew: u16,
    pub height: u16,
    pub vsync_start: u16,
    pub vsync_end: u16,
    pub vtotal: u16,
    pub vscan: u16,
    pub refresh: u32,
    pub flags: u32,
    pub kind: u32,
    pub name: [c_char; 32],
}
pub const MODE_PREFERRED: u32 = 8;

#[repr(C)]
pub struct Connector {
    pub id: u32,
    pub encoder: u32,
    pub kind: u32,
    pub kind_id: u32,
    pub connection: c_int,
    pub mm_width: u32,
    pub mm_height: u32,
    pub subpixel: c_int,
    pub count_modes: c_int,
    pub modes: *mut Mode,
    pub count_props: c_int,
    pub props: *mut u32,
    pub prop_values: *mut u64,
    pub count_encoders: c_int,
    pub encoders: *mut u32,
}
pub const CONNECTED: c_int = 1;

#[repr(C)]
pub struct Encoder {
    pub id: u32,
    pub kind: u32,
    pub crtc: u32,
    pub possible_crtcs: u32,
    pub possible_clones: u32,
}

#[repr(C)]
pub struct Crtc {
    pub id: u32,
    pub buffer: u32,
    pub x: u32,
    pub y: u32,
    pub width: u32,
    pub height: u32,
    pub mode_valid: c_int,
    pub mode: Mode,
    pub gamma_size: c_int,
}

/// `drmVBlank`: the request, which the reply overwrites.
#[repr(C)]
pub struct Vblank {
    pub kind: u32,
    pub sequence: u32,
    pub signal: c_ulong,
    pub more: c_long,
}
pub const VBLANK_RELATIVE: u32 = 1;
pub const VBLANK_EVENT: u32 = 0x400_0000;
pub const PAGE_FLIP_EVENT: u32 = 1;
pub const FB_MODIFIERS: u32 = 2;

/// `struct drm_event_vblank` of the kernel, which is read from the card.
#[repr(C)]
#[derive(Clone, Copy, Default)]
pub struct DrmEvent {
    pub kind: u32,
    pub length: u32,
    pub data: u64,
    pub seconds: u32,
    pub micros: u32,
    pub sequence: u32,
    pub crtc: u32,
}
pub const EVENT_VBLANK: u32 = 1;
pub const EVENT_FLIP_COMPLETE: u32 = 2;

#[link(name = "drm")]
extern "C" {
    pub fn drmIsMaster(card: c_int) -> c_int;
    pub fn drmSetMaster(card: c_int) -> c_int;
    pub fn drmDropMaster(card: c_int) -> c_int;
    pub fn drmWaitVBlank(card: c_int, wait: *mut Vblank) -> c_int;
    pub fn drmModeGetResources(card: c_int) -> *mut Resources;
    pub fn drmModeGetConnector(card: c_int, id: u32) -> *mut Connector;
    pub fn drmModeFreeConnector(connector: *mut Connector);
    pub fn drmModeGetConnectorTypeName(kind: u32) -> *const c_char;
    pub fn drmModeGetEncoder(card: c_int, id: u32) -> *mut Encoder;
    pub fn drmModeFreeEncoder(encoder: *mut Encoder);
    pub fn drmModeGetCrtc(card: c_int, id: u32) -> *mut Crtc;
    pub fn drmModeSetCrtc(
        card: c_int,
        crtc: u32,
        fb: u32,
        x: u32,
        y: u32,
        connectors: *mut u32,
        count: c_int,
        mode: *const Mode,
    ) -> c_int;
    pub fn drmModePageFlip(card: c_int, crtc: u32, fb: u32, flags: u32, data: Ptr) -> c_int;
    pub fn drmModeAddFB2(
        card: c_int,
        width: u32,
        height: u32,
        format: u32,
        handles: *const u32,
        strides: *const u32,
        offsets: *const u32,
        fb: *mut u32,
        flags: u32,
    ) -> c_int;
    pub fn drmModeAddFB2WithModifiers(
        card: c_int,
        width: u32,
        height: u32,
        format: u32,
        handles: *const u32,
        strides: *const u32,
        offsets: *const u32,
        modifiers: *const u64,
        fb: *mut u32,
        flags: u32,
    ) -> c_int;
    pub fn drmModeRmFB(card: c_int, fb: u32) -> c_int;
}

/// `XR24`: red, green, blue and an unused byte.
pub const XRGB8888: u32 = 0x3432_5258;
pub const NO_MODIFIER: u64 = 0x00ff_ffff_ffff_ffff;
pub const GBM_SCANOUT: u32 = 1;
pub const GBM_RENDERING: u32 = 4;

#[link(name = "gbm")]
extern "C" {
    pub fn gbm_create_device(card: c_int) -> Ptr;
    pub fn gbm_surface_create(device: Ptr, width: u32, height: u32, format: u32, flags: u32) -> Ptr;
    pub fn gbm_surface_destroy(surface: Ptr);
    pub fn gbm_surface_lock_front_buffer(surface: Ptr) -> Ptr;
    pub fn gbm_surface_release_buffer(surface: Ptr, buffer: Ptr);
    /// A union in C, of which the first four bytes are the number.
    pub fn gbm_bo_get_handle(buffer: Ptr) -> u64;
    pub fn gbm_bo_get_stride(buffer: Ptr) -> u32;
    pub fn gbm_bo_get_modifier(buffer: Ptr) -> u64;
}

pub const PCM_PLAYBACK: c_int = 0;
pub const PCM_NONBLOCK: c_int = 1;
pub const PCM_S16_LE: c_int = 2;
pub const PCM_INTERLEAVED: c_int = 3;
pub const PCM_PREPARED: c_int = 2;
pub const EAGAIN: c_long = 11;
pub const EPIPE: c_long = 32;
pub const ESTRPIPE: c_long = 86;

#[link(name = "asound")]
extern "C" {
    pub fn snd_pcm_open(out: *mut Ptr, name: *const c_char, direction: c_int, mode: c_int) -> c_int;
    pub fn snd_pcm_hw_params_malloc(out: *mut Ptr) -> c_int;
    pub fn snd_pcm_hw_params_free(wish: Ptr);
    pub fn snd_pcm_hw_params_any(pcm: Ptr, wish: Ptr) -> c_int;
    pub fn snd_pcm_hw_params_set_access(pcm: Ptr, wish: Ptr, access: c_int) -> c_int;
    pub fn snd_pcm_hw_params_set_format(pcm: Ptr, wish: Ptr, format: c_int) -> c_int;
    pub fn snd_pcm_hw_params_set_channels(pcm: Ptr, wish: Ptr, count: c_uint) -> c_int;
    pub fn snd_pcm_hw_params_set_rate(pcm: Ptr, wish: Ptr, rate: c_uint, side: c_int) -> c_int;
    pub fn snd_pcm_hw_params_set_buffer_size_near(pcm: Ptr, wish: Ptr, pairs: *mut c_ulong) -> c_int;
    pub fn snd_pcm_hw_params_set_period_size_near(pcm: Ptr, wish: Ptr, pairs: *mut c_ulong, side: *mut c_int) -> c_int;
    pub fn snd_pcm_hw_params(pcm: Ptr, wish: Ptr) -> c_int;
    pub fn snd_pcm_writei(pcm: Ptr, pairs: *const [i16; 2], count: c_ulong) -> c_long;
    pub fn snd_pcm_avail(pcm: Ptr) -> c_long;
    pub fn snd_pcm_recover(pcm: Ptr, error: c_int, silent: c_int) -> c_int;
    pub fn snd_pcm_state(pcm: Ptr) -> c_int;
    pub fn snd_pcm_start(pcm: Ptr) -> c_int;
    pub fn snd_pcm_prepare(pcm: Ptr) -> c_int;
    pub fn snd_pcm_drop(pcm: Ptr) -> c_int;
    pub fn snd_pcm_close(pcm: Ptr) -> c_int;
}
