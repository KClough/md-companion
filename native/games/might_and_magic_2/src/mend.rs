// SPDX-License-Identifier: GPL-3.0-only
//! A one-time repair of records made before the automap read the right row of the game's Auto-Map table and before
//! the title's demonstration was ignored.
//!
//! Both faults were seen on the running game:
//! - The app copied Middlegate's row into `game` of whichever area the party was in. So `game` of every other area
//!   holds nothing but that fault and is emptied; the game's own row for the area is read again as soon as the party
//!   is there. `stood` was always the area's own.
//! - The demonstration's walk was recorded as the player's: always the same 20 squares of Middlegate in the same
//!   order (DEMO_WAY), never in `game` (nobody in its party is a Cartographer). Its party also put two hirelings on
//!   record.
//!
//! The repaired record goes to a file of its own (automap-2.json, hirelings-2.json), which is used from then on. The
//! original is never written again, so an interrupted repair can start over from it with the same result.

use crate::panels::{AreaRecord, SQUARES};
use crate::town::HireRecord;
use serde_json::Value;
use shared::follow::{Record, Records};
use std::collections::BTreeMap;

pub static DEMO_WAY: &[i32] = &[
    55, 71, 87, 103, 119, 102, 101, 100, 117, 133, 149, 165, 181, 197, 213, 214, 215, 231, 229, 245,
];
/// The hirelings in the demonstration's party, as the record names them.
pub static DEMO_HIRELINGS: &[&'static str] = &["sirhyron", "drog"];

/// Marks a record made with the right rows and without the demonstration. Older versions of the app ignore it.
const MARK: &str = "checked";

/// The file name of a repaired record, beside the original.
fn mended_name(file: &str) -> String {
    file.replace(".json", "-2.json")
}

pub struct Opened {
    /// The record under its original name, which may be the one to use.
    pub original: Value,
    mended: Option<Value>,
    /// The file name to save it under from now on.
    pub file: String,
    /// True when the record still has to be repaired.
    pub mend: bool,
}

impl Opened {
    pub fn value(&self) -> &Value {
        self.mended.as_ref().unwrap_or(&self.original)
    }

    /// The original, if it predates the repair. A marked record was begun by this version, later than the map.
    fn from_before(&self) -> Option<&Value> {
        Some(&self.original).filter(|v| v.is_object() && v.get(MARK).is_none())
    }
}

pub fn open_record(records: &mut Records, file: &str) -> Opened {
    let original = records.value(file);
    let second = mended_name(file);
    if let Record::Kept(value @ Value::Object(_)) = records.read(&second) {
        return Opened { original, mended: Some(value), file: second, mend: false };
    }
    let mend = original.is_object() && original.get(MARK).is_none();
    Opened { original, mended: None, file: if mend { second } else { file.into() }, mend }
}

/// Adds the mark to a record.
pub fn marked(mut record: serde_json::Map<String, Value>) -> Value {
    record.insert(MARK.into(), 1.into());
    record.into()
}

/// `met` is the original record of hirelings. The demonstration put both of its hirelings on record in the same
/// snapshot as its squares, so if either is missing the demonstration was never recorded. With both there, or with no
/// record to go by, a square of its way cannot be told from a walked one, and is removed unless the game's own map
/// has it. Where a square of the way is missing the demonstration had stopped before it, so the ones after it were
/// walked by the player.
pub fn mend_automap(areas: &mut BTreeMap<i32, AreaRecord>, met: &Opened) {
    for (_, r) in areas.iter_mut().filter(|(area, _)| **area != 0) {
        r.game = [false; SQUARES];
    }
    let never = met.from_before().is_some_and(|met| !DEMO_HIRELINGS.iter().all(|key| met.get(key).is_some()));
    let Some(home) = areas.get_mut(&0).filter(|_| !never) else { return };
    for &square in DEMO_WAY {
        let square = square as usize;
        if !home.stood[square] {
            break;
        }
        home.stood[square] = home.game[square];
    }
    // Nothing of the player's is left: Middlegate was never visited.
    if !home.stood.contains(&true) && !home.game.contains(&true) && home.notes.is_empty() {
        areas.remove(&0);
    }
}

/// The demonstration's squares that the original record had. The repair may have removed them even where the player
/// walked them.
pub fn way_before(record: &Opened) -> Vec<i64> {
    let stood = record.from_before().and_then(|r| r["0"]["stood"].as_str()).unwrap_or("").as_bytes();
    DEMO_WAY.iter().filter(|&&square| stood.get(square as usize) == Some(&b'1')).map(|&square| square as i64).collect()
}

/// Removes the demonstration's hirelings: met at level 1 on day 0, which play never writes. When the demonstration
/// ran after a game had been played they carry that game's day, cannot be told from hirelings really met, and stay.
pub fn mend_hirelings(hires: &mut HireRecord) {
    hires.met.retain(|key, m| !DEMO_HIRELINGS.contains(&&key[..]) || (m.level, m.area, m.day, m.year) != (1, 0, 0, 0));
}
