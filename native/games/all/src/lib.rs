// SPDX-License-Identifier: GPL-3.0-only
//! Every game with code of its own. `build.rs` makes the list from the dependencies in `Cargo.toml`.

use shared::facts::Listed;
use shared::Module;

static ALL: &[&Module] = include!(concat!(env!("OUT_DIR"), "/games.rs"));

pub fn all() -> impl Iterator<Item = &'static Module> {
    ALL.iter().copied()
}

/// The entry in `shared/src/list.rs`. Panics when there is none.
pub fn listed(id: &str) -> &'static Listed {
    shared::list::LIST.iter().find(|l| l.id == id).unwrap_or_else(|| panic!("{id} has no entry in games/shared/src/list.rs"))
}
