// SPDX-License-Identifier: GPL-3.0-only
//! Draws both screens with one OpenGL ES 3 context, on the program's thread only. The picture's dots are palette indices
//! in integer textures, and the fragment shader looks up the colours (`look`).

use crate::gl::*;
use crate::look::{fragment, Effect, Filter, VERTEX};
use crate::{note, Area, Canvas, Look, Picture, Program, Screen, Size};
use core::ffi::{c_char, CStr};
use core::ptr::null;
use std::time::{Duration, Instant};

const NAMES: [&CStr; 4] = [c"dots", c"rows", c"palettes", c"second"];
const DOTS: usize = 0;
const ROWS: usize = 1;
const PALETTES: usize = 2;
const SECOND: usize = 3;

/// A native window, held until this is dropped.
pub trait Window {
    /// The `EGLNativeWindowType`. Called once for each surface.
    fn handle(&self) -> Ptr;
    fn size(&self) -> Size;
    /// False while a page flip is pending.
    fn free(&mut self) -> bool {
        true
    }
    /// Called after `eglSwapBuffers`. False when the picture cannot be shown.
    fn swapped(&mut self) -> bool {
        true
    }
    /// Tells the system the frame rate.
    fn rate(&self, _: f32) {}
}

/// A shader program, and the locations of the uniforms that can change with every picture.
#[derive(Clone, Copy)]
struct Shader {
    program: u32,
    size: i32,
    shown: i32,
    both: i32,
    strength: i32,
}

impl Shader {
    /// # Safety
    /// A context is current.
    unsafe fn new(filter: Filter, effect: Effect) -> Shader {
        let program = glCreateProgram();
        for (kind, text) in [(GL_VERTEX_SHADER, VERTEX), (GL_FRAGMENT_SHADER, &fragment(filter, effect))] {
            let shader = glCreateShader(kind);
            glShaderSource(shader, 1, &text.as_ptr().cast(), &(text.len() as i32));
            glCompileShader(shader);
            glAttachShader(program, shader);
            glDeleteShader(shader);
        }
        glLinkProgram(program);
        let mut linked = 0;
        glGetProgramiv(program, GL_LINK_STATUS, &mut linked);
        if linked == 0 {
            let mut why = [0u8; 512];
            glGetProgramInfoLog(program, 511, core::ptr::null_mut(), why.as_mut_ptr().cast::<c_char>());
            note(&format!("picture: {}", String::from_utf8_lossy(&why).trim_end_matches('\0')));
        }
        glUseProgram(program);
        for (unit, name) in NAMES.iter().enumerate() {
            glUniform1i(glGetUniformLocation(program, name.as_ptr()), unit as i32);
        }
        Shader {
            program,
            size: glGetUniformLocation(program, c"size".as_ptr()),
            shown: glGetUniformLocation(program, c"shown".as_ptr()),
            both: glGetUniformLocation(program, c"both".as_ptr()),
            strength: glGetUniformLocation(program, c"strength".as_ptr()),
        }
    }
}

/// The shader programs compiled so far, one for each filter and effect that was used.
type Shaders = Vec<((Filter, Effect), Shader)>;

/// The textures that hold a screen's last picture.
#[derive(Default)]
struct Textures {
    names: [u32; 4],
    width: i32,
    height: i32,
    both: bool,
    /// The allocated size, which is that of the largest picture so far. The second layer has its own, because few games
    /// use it.
    capacity: (i32, i32),
    second_capacity: (i32, i32),
    look: Look,
}

struct Target {
    window: Box<dyn Window>,
    /// Null until the first picture, and after a failure.
    surface: Ptr,
    textures: Textures,
    /// The screen does not show the latest picture.
    stale: bool,
    tried: Option<Instant>,
}

pub struct Graphics {
    display: Ptr,
    /// The `EGL_NATIVE_VISUAL_ID` the windows need, where they need a certain one.
    visual: Option<i32>,
    config: Ptr,
    context: Ptr,
    /// How many contexts were created so far, as `Canvas::context` gives it.
    context_count: u32,
    shaders: Shaders,
    targets: [Option<Target>; 2],
    /// The surface that is current, or null.
    current: Ptr,
    rate: f32,
}

impl Graphics {
    pub fn new(display: Ptr, visual: Option<i32>) -> Graphics {
        Graphics {
            display,
            visual,
            config: EGL_NO,
            context: EGL_NO,
            context_count: 0,
            shaders: Vec::new(),
            targets: [None, None],
            current: EGL_NO,
            rate: 60.0,
        }
    }

    pub fn has(&self, screen: Screen) -> bool {
        self.targets[screen as usize].is_some()
    }

    /// A screen has no surface after an error. It is tried again within a second.
    pub fn failing(&self) -> bool {
        self.targets.iter().flatten().any(|t| t.surface.is_null() && t.tried.is_some())
    }

    /// Tells the system the frame rate of the main screen.
    pub fn rate(&mut self, rate: f64) {
        self.rate = rate as f32;
        if let Some(target) = &self.targets[Screen::Main as usize] {
            target.window.rate(self.rate);
        }
    }

    pub fn window(&mut self, screen: Screen, window: Option<Box<dyn Window>>) {
        let slot = screen as usize;
        if let (Some(target), Some(new)) = (&mut self.targets[slot], &window) {
            if target.window.handle() == new.handle() {
                let (was, is) = (target.window.size(), new.size());
                target.window = window.unwrap();
                target.stale = true;
                if (was.width, was.height) != (is.width, is.height) {
                    // A surface takes the window's new size only after its next swap, which would still have the old
                    // size. The next drawing makes a new surface. The textures belong to the context and stay.
                    target.tried = None;
                    let surface = core::mem::replace(&mut target.surface, EGL_NO);
                    self.destroy_surface(surface);
                }
                return;
            }
        }
        if let Some(target) = self.targets[slot].take() {
            self.destroy_surface(target.surface);
            if !self.context.is_null() {
                // Textures can be deleted only while the context is current, with the other screen's surface if need be.
                if self.current.is_null() {
                    let other = self.targets.iter().flatten().map(|t| t.surface).find(|s| !s.is_null());
                    other.map(|surface| self.make_current(surface));
                }
                if !self.current.is_null() {
                    // SAFETY: a context is current, and unknown names are ignored.
                    unsafe { glDeleteTextures(4, target.textures.names.as_ptr()) };
                } else {
                    self.destroy_context();
                }
            }
        }
        self.targets[slot] = window.map(|window| Target {
            window,
            surface: EGL_NO,
            textures: Textures::default(),
            stale: true,
            tried: None,
        });
        if screen == Screen::Main {
            self.rate(self.rate as f64);
        }
    }

    /// Draws every screen that needs it.
    pub fn draw(&mut self, program: &mut dyn Program) {
        for screen in [Screen::Main, Screen::Second] {
            let Some(target) = &mut self.targets[screen as usize] else { continue };
            // Always asked, because the program may reset its answer when asked.
            let changed = program.changed(screen);
            if !(changed || target.stale) {
                continue;
            }
            target.stale = true;
            if target.window.free() {
                self.draw_one(screen, program);
            }
        }
    }

    fn draw_one(&mut self, screen: Screen, program: &mut dyn Program) {
        let slot = screen as usize;
        if !self.ready(slot) {
            return;
        }
        let Some(target) = &mut self.targets[slot] else { return };
        let mut canvas = ScreenCanvas {
            size: target.window.size(),
            context: self.context_count,
            shaders: &mut self.shaders,
            textures: &mut target.textures,
        };
        // SAFETY: `ready` made the context current on this screen.
        let shown = unsafe {
            glBindFramebuffer(GL_FRAMEBUFFER, 0);
            glDisable(GL_SCISSOR_TEST);
            glColorMask(1, 1, 1, 1);
            glViewport(0, 0, canvas.size.width, canvas.size.height);
            program.draw(screen, &mut canvas);
            eglSwapBuffers(self.display, target.surface) != 0 && target.window.swapped()
        };
        target.stale = !shown;
        if !shown {
            self.failed(slot);
        }
    }

    /// Makes the context current on this screen, and creates what is missing for that.
    fn ready(&mut self, slot: usize) -> bool {
        let Some(target) = &mut self.targets[slot] else { return false };
        if target.surface.is_null() {
            if target.tried.is_some_and(|at| at.elapsed() < Duration::from_secs(1)) {
                return false;
            }
            target.tried = Some(Instant::now());
            let window = target.window.handle();
            if self.context.is_null() && !self.create_context() {
                note(&format!("picture: no context, error {:x}", unsafe { eglGetError() }));
                return false;
            }
            // SAFETY: display and config are set with the context; the window is held by the target.
            let surface = unsafe { eglCreateWindowSurface(self.display, self.config, window, &EGL_NONE) };
            if surface.is_null() {
                self.failed(slot);
                return false;
            }
            self.targets[slot].as_mut().unwrap().surface = surface;
            if !self.make_current(surface) {
                self.failed(slot);
                return false;
            }
            if slot == Screen::Second as usize {
                // The two screens have separate vsyncs, and the game must not wait for the second one.
                // SAFETY: the surface is current.
                unsafe { eglSwapInterval(self.display, 0) };
            }
            self.targets[slot].as_mut().unwrap().tried = None;
        }
        let surface = self.targets[slot].as_ref().unwrap().surface;
        if !self.make_current(surface) {
            self.failed(slot);
            return false;
        }
        true
    }

    fn create_context(&mut self) -> bool {
        let wanted = [
            EGL_RED_SIZE,
            8,
            EGL_GREEN_SIZE,
            8,
            EGL_BLUE_SIZE,
            8,
            EGL_RENDERABLE_TYPE,
            EGL_OPENGL_ES3_BIT,
            EGL_SURFACE_TYPE,
            EGL_WINDOW_BIT,
            EGL_NONE,
        ];
        let mut count = 0;
        // SAFETY: the lists end with EGL_NONE and the results have room.
        unsafe {
            eglInitialize(self.display, core::ptr::null_mut(), core::ptr::null_mut());
            let mut configs = [EGL_NO; 64];
            let most = if self.visual.is_some() { configs.len() as i32 } else { 1 };
            if eglChooseConfig(self.display, wanted.as_ptr(), configs.as_mut_ptr(), most, &mut count) == 0 {
                return false;
            }
            let fits = |config: &&Ptr| {
                let mut id = 0;
                self.visual.is_none_or(|wanted| {
                    eglGetConfigAttrib(self.display, **config, EGL_NATIVE_VISUAL_ID, &mut id) != 0 && id == wanted
                })
            };
            let Some(config) = configs[..count as usize].iter().find(fits) else { return false };
            self.config = *config;
            let version = [EGL_CONTEXT_CLIENT_VERSION, 3, EGL_NONE];
            self.context = eglCreateContext(self.display, self.config, EGL_NO, version.as_ptr());
        }
        self.context_count += 1;
        !self.context.is_null()
    }

    fn make_current(&mut self, surface: Ptr) -> bool {
        if self.current != surface {
            // SAFETY: surface and context belong to this display.
            let made = unsafe { eglMakeCurrent(self.display, surface, surface, self.context) } != 0;
            self.current = if made { surface } else { EGL_NO };
        }
        !self.current.is_null()
    }

    /// Destroys a surface, which must happen before its window is released.
    fn destroy_surface(&mut self, surface: Ptr) {
        if surface.is_null() {
            return;
        }
        // SAFETY: made by `ready`, and destroyed only here.
        unsafe {
            if self.current == surface {
                eglMakeCurrent(self.display, EGL_NO, EGL_NO, EGL_NO);
                self.current = EGL_NO;
            }
            eglDestroySurface(self.display, surface);
        }
    }

    fn failed(&mut self, slot: usize) {
        // SAFETY: this only reads the last error.
        let error = unsafe { eglGetError() };
        note(&format!("picture: screen {slot} is set up again, error {error:x}"));
        if let Some(target) = &mut self.targets[slot] {
            let surface = core::mem::replace(&mut target.surface, EGL_NO);
            target.stale = true;
            target.tried = Some(Instant::now());
            self.destroy_surface(surface);
        }
        if error == EGL_CONTEXT_LOST {
            self.destroy_context();
        }
    }

    /// Destroys the context with everything created in it.
    fn destroy_context(&mut self) {
        for slot in 0..self.targets.len() {
            if let Some(target) = &mut self.targets[slot] {
                target.textures = Textures::default();
                target.stale = true;
                let surface = core::mem::replace(&mut target.surface, EGL_NO);
                self.destroy_surface(surface);
            }
        }
        self.shaders.clear();
        // SAFETY: the context is not current.
        unsafe { eglDestroyContext(self.display, self.context) };
        self.context = EGL_NO;
    }
}

struct ScreenCanvas<'a> {
    size: Size,
    context: u32,
    shaders: &'a mut Shaders,
    textures: &'a mut Textures,
}

impl Canvas for ScreenCanvas<'_> {
    fn size(&self) -> Size {
        self.size
    }

    fn context(&self) -> u32 {
        self.context
    }

    fn picture(&mut self, picture: &Picture) {
        let (w, h) = (picture.width, picture.height);
        let palettes = picture.palettes.len().min(256);
        if w == 0 || h == 0 || picture.dots.len() < w * h || picture.rows.len() < h {
            return;
        }
        let both = picture.second.len() >= w * h;
        let (w, h) = (w as i32, h as i32);
        // SAFETY: a context is current while the canvas exists, and the length of every slice was checked above.
        unsafe {
            self.reserve(w, h, both);
            self.upload(DOTS, w, h, picture.dots);
            self.upload(ROWS, 1, h, picture.rows);
            if both {
                self.upload(SECOND, w, h, picture.second);
            }
            glBindTexture(GL_TEXTURE_2D, self.textures.names[PALETTES]);
            let from = picture.palettes.as_ptr().cast();
            glTexSubImage2D(GL_TEXTURE_2D, 0, 0, 0, 256, palettes as i32, GL_RGBA, GL_UNSIGNED_BYTE, from);
        }
        (self.textures.width, self.textures.height, self.textures.both) = (w, h, both);
    }

    fn show(&mut self, at: Area) {
        if self.textures.names[0] == 0 {
            return;
        }
        // SAFETY: a context is current while the canvas exists.
        unsafe {
            let shader = self.shader();
            glUseProgram(shader.program);
            glUniform2f(shader.size, self.textures.width as f32, self.textures.height as f32);
            glUniform2f(shader.shown, at.width as f32, at.height as f32);
            glUniform1i(shader.both, self.textures.both as i32);
            glUniform1f(shader.strength, self.textures.look.strength());
            for (unit, name) in self.textures.names.iter().enumerate() {
                glActiveTexture(GL_TEXTURE0 + unit as u32);
                glBindTexture(GL_TEXTURE_2D, *name);
            }
            glActiveTexture(GL_TEXTURE0);
            glBindVertexArray(0);
            for what in [GL_BLEND, GL_CULL_FACE, GL_DEPTH_TEST] {
                glDisable(what);
            }
            glViewport(at.x, self.size.height - at.y - at.height, at.width, at.height);
            glDrawArrays(GL_TRIANGLE_STRIP, 0, 4);
            glViewport(0, 0, self.size.width, self.size.height);
        }
    }

    fn clear(&mut self) {
        // SAFETY: a context is current while the canvas exists.
        unsafe {
            glClearColor(0.0, 0.0, 0.0, 1.0);
            glClear(GL_COLOR_BUFFER_BIT);
        }
    }

    fn look(&mut self, look: Look) {
        self.textures.look = look;
    }

    fn prepare(&mut self, width: usize, height: usize) {
        // Drivers allocate textures at the first upload and finish compiling shaders at the first draw call.
        let (dots, rows) = (vec![0; width * height], vec![0; height]);
        self.picture(&Picture { width, height, dots: &dots, second: &[], rows: &rows, palettes: &[[0; 256]] });
        self.show(Area { x: 0, y: 0, width: 1, height: 1 });
    }
}

impl ScreenCanvas<'_> {
    /// The shader program for the current look.
    ///
    /// # Safety
    /// A context is current.
    unsafe fn shader(&mut self) -> Shader {
        let Look { filter, effect, .. } = self.textures.look;
        if let Some((_, shader)) = self.shaders.iter().find(|(look, _)| *look == (filter, effect)) {
            return *shader;
        }
        let shader = Shader::new(filter, effect);
        self.shaders.push(((filter, effect), shader));
        shader
    }

    /// Creates the textures, and enlarges them when a picture does not fit.
    ///
    /// # Safety
    /// A context is current.
    unsafe fn reserve(&mut self, w: i32, h: i32, both: bool) {
        glPixelStorei(GL_UNPACK_ALIGNMENT, 1);
        glBindBuffer(GL_PIXEL_UNPACK_BUFFER, 0);
        if self.textures.names[0] == 0 {
            glGenTextures(4, self.textures.names.as_mut_ptr());
            for name in self.textures.names {
                glBindTexture(GL_TEXTURE_2D, name);
                glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MIN_FILTER, GL_NEAREST);
                glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MAG_FILTER, GL_NEAREST);
            }
            glBindTexture(GL_TEXTURE_2D, self.textures.names[PALETTES]);
            glTexImage2D(GL_TEXTURE_2D, 0, GL_RGBA8, 256, 256, 0, GL_RGBA, GL_UNSIGNED_BYTE, null());
        }
        let larger = |(a, b): (i32, i32)| (a.max(w), b.max(h));
        let capacity = larger(self.textures.capacity);
        if capacity != self.textures.capacity {
            self.allocate(DOTS, capacity.0, capacity.1);
            self.allocate(ROWS, 1, capacity.1);
            self.textures.capacity = capacity;
        }
        let capacity = larger(self.textures.second_capacity);
        if both && capacity != self.textures.second_capacity {
            self.allocate(SECOND, capacity.0, capacity.1);
            self.textures.second_capacity = capacity;
        }
    }

    /// # Safety
    /// A context is current.
    unsafe fn allocate(&self, which: usize, w: i32, h: i32) {
        glBindTexture(GL_TEXTURE_2D, self.textures.names[which]);
        glTexImage2D(GL_TEXTURE_2D, 0, GL_R8UI, w, h, 0, GL_RED_INTEGER, GL_UNSIGNED_BYTE, null());
    }

    /// # Safety
    /// A context is current, `from` holds `w` times `h` bytes, and the texture has room for them.
    unsafe fn upload(&self, which: usize, w: i32, h: i32, from: &[u8]) {
        glBindTexture(GL_TEXTURE_2D, self.textures.names[which]);
        let from = from.as_ptr().cast();
        glTexSubImage2D(GL_TEXTURE_2D, 0, 0, 0, w, h, GL_RED_INTEGER, GL_UNSIGNED_BYTE, from);
    }
}
