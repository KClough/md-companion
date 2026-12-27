// SPDX-License-Identifier: GPL-3.0-only
//! Serialises the console to the named parts of a saved state (`mdstate`). Each structure has one list of fields for
//! both writing and reading; the field names are the part names. Caches and pixels are not saved.
//!
//! Saved states must load in later versions, so a name must never change its meaning, and renaming a field listed in
//! `keep!` breaks them. A field that changes its meaning, kind or length gets a new name. A field that is no longer
//! used must still be read: its part is marked needed, and a state with an unread needed part is refused. Older states
//! lack a new field, so it is read with `spare_field`.

use alloc::boxed::Box;
use alloc::vec::Vec;
use core::ops::Range;
use mdstate::{part, parts, put, Kind, Part};

/// Needed parts in states of versions before the first release that hold nothing of use: counters, and values that
/// matter only inside one instruction. They are ignored.
const IGNORED: [&[u8]; 12] = [
    b"machine/cpu/instructions",
    b"machine/cpu/mid_instruction",
    b"machine/cpu/ea_a",
    b"machine/cpu/exception_group",
    b"machine/cpu/fault_addr",
    b"machine/cpu/fault_read",
    b"machine/cpu/fault_program",
    b"machine/cpu/fault_pc",
    b"machine/sound/z80/irq_data",
    b"machine/sound/z80/interrupts",
    b"machine/sound/z80/plain",
    b"machine/sound/z80/nmi_pending",
];

pub struct Stream {
    body: Vec<u8>,
    reading: bool,
    /// Where the next part is expected.
    at: usize,
    whole: bool,
    /// The full name of the current field.
    path: Vec<u8>,
    needed: bool,
    /// Needed parts read so far.
    known: usize,
}

impl Stream {
    /// Reuses the allocation of `room`; its contents are discarded.
    pub fn to_write(mut room: Vec<u8>) -> Stream {
        room.clear();
        Stream { body: room, reading: false, at: 0, whole: true, path: Vec::with_capacity(64), needed: true, known: 0 }
    }

    pub fn to_read(body: Vec<u8>) -> Stream {
        Stream { body, reading: true, at: 0, whole: true, path: Vec::with_capacity(64), needed: true, known: 0 }
    }

    pub fn into_body(self) -> Vec<u8> {
        self.body
    }

    pub fn reading(&self) -> bool {
        self.reading
    }

    /// False when a part was missing or did not fit.
    pub fn whole(&self) -> bool {
        self.whole
    }

    /// At the end of reading: true when nothing was missing and no needed part was left unread.
    pub fn complete(&self) -> bool {
        let needed = |part: &Part| part.needed && !IGNORED.contains(&part.name);
        self.whole && parts(&self.body).filter(needed).count() == self.known
    }

    /// Reads or writes one field of the current structure.
    pub fn field(&mut self, name: &str, keep: impl FnOnce(&mut Stream)) {
        let outer = self.path.len();
        if outer > 0 {
            self.path.push(b'/');
        }
        self.path.extend_from_slice(name.as_bytes());
        keep(self);
        self.path.truncate(outer);
    }

    /// A field that may be missing or not fit; it then keeps its value. Returns true when it was written or completely
    /// read.
    pub fn spare_field(&mut self, name: &str, keep: impl FnOnce(&mut Stream)) -> bool {
        let (whole, needed) = (core::mem::replace(&mut self.whole, true), core::mem::replace(&mut self.needed, false));
        self.field(name, keep);
        self.needed = needed;
        core::mem::replace(&mut self.whole, whole)
    }

    /// The elements of a list, named by their index.
    fn each<T>(&mut self, all: &mut [T], keep: fn(&mut T, &mut Stream)) {
        for (n, value) in all.iter_mut().enumerate() {
            let (mut digits, mut from, mut rest) = ([0; 10], 10, n);
            while from == 10 || rest > 0 {
                from -= 1;
                digits[from] = b'0' + (rest % 10) as u8;
                rest /= 10;
            }
            self.field(core::str::from_utf8(&digits[from..]).unwrap_or(""), |s| keep(value, s));
        }
    }

    /// The values of the current field, all of one kind.
    fn values<T: Copy, const N: usize>(
        &mut self,
        kind: Kind,
        all: &mut [T],
        to: impl Fn(T) -> [u8; N],
        from: impl Fn([u8; N]) -> T,
    ) {
        if !self.reading {
            put(&mut self.body, &self.path, kind, self.needed, all.len(), |out| {
                for (out, value) in out.chunks_exact_mut(N).zip(all) {
                    out.copy_from_slice(&to(*value));
                }
            });
            return;
        }
        let Some(range) = self.find(kind, all.len() * N) else {
            self.whole = false;
            return;
        };
        for (value, bytes) in all.iter_mut().zip(self.body[range].as_chunks::<N>().0) {
            *value = from(*bytes);
        }
    }

    /// The byte range of the current field's values.
    fn find(&mut self, kind: Kind, size: usize) -> Option<Range<usize>> {
        let here = |at| part(&self.body, at).filter(|(found, _)| found.name == self.path);
        // Usually at the expected place; otherwise search from the start.
        let (found, next) = here(self.at).or_else(|| {
            let mut at = 0;
            loop {
                match here(at) {
                    None => at = part(&self.body, at)?.1,
                    found => break found,
                }
            }
        })?;
        // Known even when it does not fit: for a `spare_field` that is no reason to refuse the state.
        self.known += found.needed as usize;
        if found.kind != kind || found.values.len() != size {
            return None;
        }
        self.at = next;
        Some(next - size..next)
    }
}

pub trait Keep: Sized {
    /// Writes the value to the stream, or reads it from there.
    fn keep(&mut self, s: &mut Stream);

    fn keep_all(all: &mut [Self], s: &mut Stream) {
        s.each(all, Self::keep);
    }
}

macro_rules! numbers {
    ($($t:ty: $kind:ident)*) => {
        $(impl Keep for $t {
            fn keep(&mut self, s: &mut Stream) {
                Self::keep_all(core::slice::from_mut(self), s);
            }

            fn keep_all(all: &mut [Self], s: &mut Stream) {
                s.values(Kind::$kind, all, <$t>::to_le_bytes, <$t>::from_le_bytes);
            }
        })*
    };
}
numbers!(u8: U8 u16: U16 u32: U32 u64: U64 i32: I32 i64: I64 f32: F32 f64: F64);

impl Keep for usize {
    fn keep(&mut self, s: &mut Stream) {
        Self::keep_all(core::slice::from_mut(self), s);
    }

    fn keep_all(all: &mut [Self], s: &mut Stream) {
        s.values(Kind::U32, all, |v| (v as u32).to_le_bytes(), |b| u32::from_le_bytes(b) as usize);
    }
}

impl Keep for bool {
    fn keep(&mut self, s: &mut Stream) {
        Self::keep_all(core::slice::from_mut(self), s);
    }

    fn keep_all(all: &mut [Self], s: &mut Stream) {
        s.values(Kind::U8, all, |v| [v as u8], |[b]| b != 0);
    }
}

impl<T: Keep, const N: usize> Keep for [T; N] {
    fn keep(&mut self, s: &mut Stream) {
        T::keep_all(self, s);
    }

    fn keep_all(all: &mut [Self], s: &mut Stream) {
        T::keep_all(all.as_flattened_mut(), s);
    }
}

impl<T: Keep> Keep for Box<T> {
    fn keep(&mut self, s: &mut Stream) {
        (**self).keep(s);
    }
}

/// None saves nothing. Whether there is a value follows from the cartridge.
impl<T: Keep> Keep for Option<T> {
    fn keep(&mut self, s: &mut Stream) {
        if let Some(value) = self {
            value.keep(s);
        }
    }
}

/// The length must be the one saved: it follows from the cartridge.
impl<T: Keep> Keep for Vec<T> {
    fn keep(&mut self, s: &mut Stream) {
        T::keep_all(self, s);
    }
}

/// `keep!(Type: field, field)` implements `Keep` for a structure.
#[macro_export]
macro_rules! keep {
    ($t:ty: $($field:ident),+) => {
        impl $crate::state::Keep for $t {
            fn keep(&mut self, s: &mut $crate::state::Stream) {
                $(s.field(stringify!($field), |s| $crate::state::Keep::keep(&mut self.$field, s));)+
            }
        }
    };
}
pub use keep;
