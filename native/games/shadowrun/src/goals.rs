// SPDX-License-Identifier: GPL-3.0-only
//! SPOILERS: the story's goals with places, people and hints, and the marks in work RAM that open and complete them.

use crate::map::number;
use crate::notebook::{clue_held, contact_bits};
use crate::party::{is_in_use, status, NUYEN};
use shared::goals::{current, goals, Goal, GoalView, Group::*, Ticks, When::*};
use shared::Bytes;

/// The story's marks, 32 bits.
pub const STORY: i32 = 0xfc1e;
/// Things the group holds, 32 bits.
pub const ITEMS: i32 = 0xfc22;
/// The Mr. Johnsons met.
const JOHNSONS: i32 = 0xfc27;
/// Passcodes for the Matrix, 16 bits.
pub const PASSCODES: i32 = 0xfc28;
/// Ten bytes, each counted up after a run with that shadowrunner.
const ATTITUDES: i32 = 0xfc12;
/// Bit 0: owns a cyberdeck. The others are favours.
pub const PLAYER_FLAGS: i32 = 0x018f;

pub enum Mark {
    /// A game is under way.
    Begun,
    /// Bits of the fields above.
    Story(i32),
    Item(i32),
    Johnson(i32),
    Passcode(i32),
    PlayerFlag(i32),
    /// The number of a text under Tips & Clues.
    Tip(i32),
    /// At least so many contacts.
    Contacts(u32),
    /// Is in this area, or was.
    Area(i32),
    Nuyen(u32),
    /// Has ever hired a shadowrunner.
    Hired,
}
use Mark::*;

fn is(ram: &[u8], mark: &Mark, was_in: &dyn Fn(i32) -> bool) -> bool {
    match *mark {
        Begun => true,
        Story(bit) => ram.u32(STORY) >> bit & 1 != 0,
        Item(bit) => ram.u32(ITEMS) >> bit & 1 != 0,
        Johnson(bit) => ram.u8(JOHNSONS) >> bit & 1 != 0,
        Passcode(bit) => ram.u16(PASSCODES) >> bit & 1 != 0,
        PlayerFlag(bit) => ram.u8(PLAYER_FLAGS) >> bit & 1 != 0,
        Tip(n) => clue_held(ram, n),
        Contacts(count) => contact_bits(ram).count_ones() >= count,
        Area(area) => number(ram) == area || was_in(area),
        Nuyen(sum) => ram.u32(NUYEN) >= sum,
        Hired => is_in_use(ram, 1) || is_in_use(ram, 2) || (0..10).any(|n| ram.u8(ATTITUDES + n) != 0),
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct GoalsView {
    /// False before a game is under way.
    pub on: bool,
    pub goals: Vec<GoalView>,
    pub active: usize,
    pub done: usize,
    pub total: usize,
    pub current: Option<GoalView>,
}
say::fields!(GoalsView { on, goals, active, done, total, current });

pub fn goals_view(ram: &[u8], ticks: &Ticks, was_in: &dyn Fn(i32) -> bool) -> GoalsView {
    let on = status(ram, 0).is_some();
    let goals = if on { goals(GOALS, |mark| is(ram, mark, was_in), ticks) } else { Vec::new() };
    let done = goals.iter().filter(|g| g.is_done()).count();
    GoalsView { on, active: goals.len() - done, done, total: GOALS.len(), current: current(&goals).cloned(), goals }
}

pub static GOALS: &[Goal<Mark>] = &[
    Goal {
        id: "start-01",
        group: Start,
        title: "Meet Mr. Gunderson in the Jump House",
        body: "Walk left along Redmond Barrens to the Jump House, go into the back room, and ask Mr. Gunderson for early shadowruns.",
        hint: "Stick to simple deliveries inside Redmond Barrens at first; turn down escorts and ghoul hunts until you have better gear.",
        unlock: Is(Begun),
        complete: Some(Any(&[Is(Johnson(0)), Is(Story(0))])),
    },
    Goal {
        id: "start-02",
        group: Start,
        title: "Pay Stoker's 250 nuyen and claim Michael's lockbox",
        body: "Earn 250 nuyen on Gunderson's runs, then pay Stoker at Stoker's Coffin Motel for your brother's belongings.",
        hint: "Redmond deliveries pay 40 to 50 nuyen each. Once Stoker hands over the lockbox, you get 500 nuyen, a starter deck, leads, and taxi access.",
        unlock: Any(&[Done("start-01"), Is(Tip(1)), Is(Nuyen(250)), Is(Story(0))]),
        complete: Some(Is(Story(0))),
    },
    Goal {
        id: "start-03",
        group: Start,
        title: "Take a taxi out of Redmond Barrens",
        body: "Walk Up into a blue kerbside terminal, call a taxi, and ride to Seattle's other districts.",
        hint: "On the city map, press Left to cycle through Renraku Arcology, Downtown Seattle, Penumbra District, Puyallup Barrens, and Council Island.",
        unlock: Done("start-02"),
        complete: Some(Any(&[Is(Area(0)), Is(Area(1)), Is(Area(3)), Is(Area(4)), Is(Area(5)), Is(Area(6)), Is(Story(1)), Is(Story(2)), Is(Story(13)), Is(Story(23))])),
    },
    Goal {
        id: "main-01",
        group: Main,
        title: "Follow Tabatha Shale's letter to Puyallup Barrens",
        body: "Michael's lockbox held a letter from Tabatha Shale. Ride to Puyallup Barrens and ask for her at the Tarislar City Inn.",
        hint: "Tarislar City Inn sits in the north-east corner of Puyallup Barrens (40 nuyen cab fare); watch for street ambushes near the terminal.",
        unlock: Any(&[Done("start-02"), Is(Tip(2)), Is(Story(1))]),
        complete: Some(Is(Story(1))),
    },
    Goal {
        id: "main-02",
        group: Main,
        title: "Visit Dr. Ivanna Haversheen at Seattle General",
        body: "Michael carried a holopix for Dr. Ivanna Haversheen. Visit Seattle General Hospital in Downtown Seattle to ask about him.",
        hint: "Seattle General Hospital is on the Downtown Seattle street (20 nuyen taxi from Redmond or Renraku); remember her if you find an injured runner later.",
        unlock: Any(&[Done("start-02"), Is(Tip(3)), Is(Story(23))]),
        complete: Some(Is(Story(23))),
    },
    Goal {
        id: "main-03",
        group: Main,
        title: "Question Boris Errascoe at the Redmond greenhouse",
        body: "Tabatha suspects Boris Errascoe was the last person to see Michael alive. Speak with him at Boris' Greenhouse in Redmond Barrens.",
        hint: "Boris' Greenhouse is back in Redmond Barrens; ask him about Michael and who has been pressuring him since.",
        unlock: Any(&[Done("main-01"), Is(Tip(6)), Is(Tip(7)), Is(Story(10))]),
        complete: Some(Is(Story(10))),
    },
    Goal {
        id: "main-04",
        group: Main,
        title: "Meet Caleb Brightmore at Icarus Descending",
        body: "Michael's belongings held Caleb Brightmore's card. Find him at Icarus Descending in Downtown Seattle to learn who hired Michael's team.",
        hint: "Icarus Descending is in Downtown Seattle. Ask Caleb about Michael's last run to learn of Frosty and the Sinsearach elves.",
        unlock: Any(&[Done("start-02"), Is(Tip(4)), Is(Tip(5)), Is(Story(13))]),
        complete: Some(Is(Story(13))),
    },
    Goal {
        id: "main-05",
        group: Main,
        title: "Get a visa for the Salish-Shidhe lands",
        body: "The taxi refuses AmerIndian lands without papers. Buy a clean visa at the Passport Lodge on Council Island, or a forged one from Boris.",
        hint: "Council Island is a 75 nuyen ride and charges 500 nuyen for a clean visa; if Lone Star wants you, Boris in Redmond can forge one instead.",
        unlock: Any(&[Done("main-01"), Is(Tip(8)), Is(Tip(9)), Is(Item(1)), Is(Story(2))]),
        complete: Some(Any(&[Is(Item(1)), Is(Story(2)), Is(Story(17))])),
    },
    Goal {
        id: "main-06",
        group: Main,
        title: "Meet David Owlfeather in the AmerIndian Village",
        body: "Take a cab to the Salish-Shidhe lands and speak with ranger David Owlfeather at the Ranger Outpost.",
        hint: "Ask Owlfeather about Michael; he will only reveal who can help once his missing brother Aragorn is brought back.",
        unlock: Any(&[Done("main-05"), Is(Tip(9)), Is(Story(2))]),
        complete: Some(Is(Story(2))),
    },
    Goal {
        id: "main-07",
        group: Main,
        title: "Free Aragorn from Mitsuhama",
        body: "Aragorn was caught during a run on Mitsuhama. Break into Mitsuhama's local office in the Penumbra District and free him.",
        hint: "Pull Mitsuhama's Matrix files or ask contacts to confirm he is held there first, then infiltrate Mitsuhama in Penumbra District with combat gear.",
        unlock: Any(&[Done("main-06"), Is(Tip(10)), Is(Tip(11)), Is(Tip(12)), Is(Story(3))]),
        complete: Some(Is(Story(3))),
    },
    Goal {
        id: "main-08",
        group: Main,
        title: "Report to Owlfeather and consult Spirit Eyes",
        body: "Return to David Owlfeather in the AmerIndian Village, then seek out the shaman Spirit Eyes at Medicine Lodge Hollow on Council Island.",
        hint: "Medicine Lodge Hollow is on Council Island; Spirit Eyes asks for three magical components to scry your enemy's true identity.",
        unlock: Any(&[Done("main-07"), Is(Tip(13)), Is(Tip(14)), Is(Story(4)), Is(Story(5))]),
        complete: Some(Is(Story(5))),
    },
    Goal {
        id: "main-09",
        group: Main,
        title: "Bring Spirit Eyes his three spell components",
        body: "Collect a Gargoyle Horn, a Hellhound Pelt, and a living Feathered Serpent Scale, returning each to Spirit Eyes on Council Island.",
        hint: "Hunt gargoyles and hellhounds in wilderness caves or abandoned buildings; after delivering the pelt, rescue the serpent Licourtrix in the southern Salish-Shidhe cave.",
        unlock: Any(&[Done("main-08"), Is(Tip(15)), Is(Story(6)), Is(Story(7)), Is(Story(8)), Is(Story(9))]),
        complete: Some(Is(Story(9))),
    },
    Goal {
        id: "main-10",
        group: Main,
        title: "Complete the Sinsearach gift trial",
        body: "Head south from the Salish-Shidhe lands to the Sinsearach village, accept Lady Gillian's gift, and deliver it to Red Buffalo Woman.",
        hint: "Bring Red Buffalo Woman's return gift from the AmerIndian Village back to Lady Gillian in Sinsearach to move on to the second trial.",
        unlock: Any(&[Done("main-04"), Is(Tip(28)), Is(Tip(29)), Is(Story(17)), Is(Story(18))]),
        complete: Some(Is(Story(18))),
    },
    Goal {
        id: "main-11",
        group: Main,
        title: "Rescue Ilene Two-Fists from Hollywood Correctional",
        body: "For the second Sinsearach trial, break Ilene Two-Fists out of Hollywood Correctional Facility in Redmond Barrens.",
        hint: "Use contacts like Sgt. Macklemann, Sgt. Chillicut, or Henry J. Culver to get past the gate cleanly, and bring Electronics skill or a rating 5 maglock passkey for her cell.",
        unlock: Any(&[Done("main-10"), Is(Tip(31)), Is(Tip(32)), Is(Story(19))]),
        complete: Some(Is(Story(19))),
    },
    Goal {
        id: "main-12",
        group: Main,
        title: "Swear the Sinsearach vow and meet Frosty",
        body: "Report Ilene's rescue to the Sinsearach elders, swear their vow, and speak with Frosty to learn who hired her.",
        hint: "Frosty reveals her employer is Harlequin and points you to the Tarislar Gardens Apartment Complex in Puyallup Barrens.",
        unlock: Any(&[Done("main-11"), Is(Tip(33)), Is(Story(20)), Is(Story(30))]),
        complete: Some(Is(Story(30))),
    },
    Goal {
        id: "main-13",
        group: Main,
        title: "Confront Mako Sochou at Club Penumbra",
        body: "Track the Renraku executive Mako Sochou to Club Penumbra in the Penumbra District and survive the Renraku strike team.",
        hint: "Ask Mortimer Reed at Big Rhino about Mako; Club Penumbra asks for Reputation 4 or higher and 75 nuyen cover. Heal Mako after the fight.",
        unlock: Any(&[Done("main-03"), Is(Tip(20)), Is(Tip(21)), Is(Story(11))]),
        complete: Some(Is(Story(11))),
    },
    Goal {
        id: "main-14",
        group: Main,
        title: "Track down Ito Ogami and take his passcode",
        body: "Check Gates Undersound Hotel in Downtown Seattle for Ito Ogami, then confront and defeat him at Matchsticks.",
        hint: "Gates Undersound points you to Ito's meeting at Matchsticks in Downtown Seattle; beating him yields Ito's personal passcode for Renraku.",
        unlock: Any(&[Done("main-13"), Is(Tip(24)), Is(Tip(26)), Is(Tip(27)), Is(Story(15)), Is(Story(16))]),
        complete: Some(Any(&[Is(Story(16)), Is(Passcode(11))])),
    },
    Goal {
        id: "main-15",
        group: Main,
        title: "Raid Renraku Offices for the Map Overlay",
        body: "Infiltrate Renraku Offices in Renraku Arcology to recover the Map Overlay from the penthouse security vault.",
        hint: "Bring a full squad, heavy armour, and high-rating maglock passkeys or Electronics; use Ito's passcode in Renraku's Matrix if you want extra intel first.",
        unlock: Any(&[Done("main-14"), Is(Tip(40)), Is(Tip(49)), Is(Story(12))]),
        complete: Some(Any(&[Is(Story(12)), Is(Item(8))])),
    },
    Goal {
        id: "main-16",
        group: Main,
        title: "Meet Harlequin at Tarislar Gardens",
        body: "Visit Harlequin at the Tarislar Gardens Apartment Complex in Puyallup Barrens to uncover the full plot behind Thon and Ellisia's Tomb.",
        hint: "Tarislar Gardens is on the Puyallup Barrens street; speak with Harlequin after meeting Frosty.",
        unlock: Any(&[Done("main-12"), Is(Tip(37)), Is(Story(21))]),
        complete: Some(Is(Story(21))),
    },
    Goal {
        id: "main-17",
        group: Main,
        title: "Raid Vigore and Jarl's base in the Rat's Nest",
        body: "Ask Mr. Gunderson about Vigore and Jarl, then raid their secret base in Redmond's Rat's Nest for the Landmark Map.",
        hint: "Talk to Gunderson in the Jump House first so the Rat's Nest lead is open, then clear the base in Redmond Barrens to claim the Landmark Map.",
        unlock: Any(&[Done("main-16"), Is(Tip(44)), Is(Tip(45)), Is(Tip(53)), Is(Story(22))]),
        complete: Some(Any(&[Is(Story(22)), Is(Item(7))])),
    },
    Goal {
        id: "main-18",
        group: Main,
        title: "Bring both maps to Harlequin",
        body: "Return to Harlequin at Tarislar Gardens with both the Landmark Map and the Map Overlay so he can locate Ellisia's Tomb.",
        hint: "Once Harlequin combines both maps, he arranges transport to the tomb whenever you tell him you are ready.",
        unlock: Any(&[All(&[Done("main-15"), Done("main-17")]), Is(Tip(42)), Is(Tip(46)), Is(Story(27))]),
        complete: Some(Is(Story(27))),
    },
    Goal {
        id: "main-19",
        group: Main,
        title: "Assault Ellisia's Tomb and defeat Thon",
        body: "Stock up on heavy armour, medkits, ammo, and your strongest runners, tell Harlequin you are ready, and defeat Thon inside Ellisia's Tomb.",
        hint: "Keep your squad healed through Thon's attacks and press the assault; if you saved Licourtrix for Spirit Eyes, the dragon arrives to finish him.",
        unlock: Done("main-18"),
        complete: None,
    },
    Goal {
        id: "side-01",
        group: Side,
        title: "Get a cyberdeck for the Matrix",
        body: "Claim Michael's starter cyberdeck from the motel lockbox, then upgrade at Microtronics (Renraku) or Crime Mall (Puyallup) for deeper runs.",
        hint: "Michael's lockbox gives you your first deck automatically; later corporate hosts call for stronger decks, better programs, or a hired decker.",
        unlock: Is(Begun),
        complete: Some(Is(PlayerFlag(0))),
    },
    Goal {
        id: "side-02",
        group: Side,
        title: "Hire a shadowrunner",
        body: "Recruit a shadowrunner at bars such as Jackal's Lantern in Redmond Barrens to back you up in street fights and corporate raids.",
        hint: "Ricky at Jackal's Lantern is an affordable first hire; watch hired runners' health and ammo on the Runners tab.",
        unlock: Done("start-02"),
        complete: Some(Is(Hired)),
    },
    Goal {
        id: "side-03",
        group: Side,
        title: "Build a network of Seattle contacts (3+)",
        body: "Collect at least three contacts across Seattle's fixers, Lone Star officers, gangs, and syndicates to unlock passes, intel, and discounts.",
        hint: "Ask bartenders and Johnsons about useful people; every contact you hold is listed with their offers on the People tab.",
        unlock: Done("start-02"),
        complete: Some(Is(Contacts(3))),
    },
    Goal {
        id: "side-04",
        group: Side,
        title: "Run ghoul hunts for karma",
        body: "Take ghoul hunt bounties from Gunderson or clear the abandoned building in Redmond Barrens to build karma for attributes and skills.",
        hint: "The abandoned building sits at the top right of Redmond Barrens; bring spare clips or a hired runner before diving in.",
        unlock: Done("start-01"),
        complete: None,
    },
    Goal {
        id: "side-05",
        group: Side,
        title: "Save Stark with Fuchi's prototype cyber-heart",
        body: "After finding Stark dying in the wilderness, speak with Dr. Haversheen at Seattle General, steal the prototype cyber-heart from Fuchi in Penumbra, and return it.",
        hint: "Fuchi Industrial Electronics is in the Penumbra District; once Dr. Haversheen saves Stark, you can recruit him at Underground 93 in Puyallup.",
        unlock: Any(&[Is(Story(24)), Is(Story(25)), Is(Tip(50)), Is(Tip(51)), Is(Story(14)), Is(Story(29))]),
        complete: Some(Is(Story(29))),
    },
    Goal {
        id: "side-06",
        group: Side,
        title: "Collect the five corporate passcode fragments",
        body: "Download the NewsNet datafile from Renraku, Mitsuhama, Ares, Fuchi, and Aztechnology Matrix hosts to assemble the nine-letter passcode.",
        hint: "Each of the five megacorp hosts holds one NewsNet fragment in Tips & Clues; together they spell CHERNOBYL.",
        unlock: Any(&[Done("start-02"), Is(Tip(90)), Is(Tip(91)), Is(Tip(92)), Is(Tip(93)), Is(Tip(94))]),
        complete: Some(All(&[Is(Tip(90)), Is(Tip(91)), Is(Tip(92)), Is(Tip(93)), Is(Tip(94))])),
    },
    Goal {
        id: "side-07",
        group: Side,
        title: "Stop the Shiawase nuclear plant virus",
        body: "Use the five-part passcode (CHERNOBYL) to jack into the UCAS Federal Government host and delete the virus threatening Redmond's Shiawase plant.",
        hint: "You need all five corporate NewsNet fragments, a strong cyberdeck, and high Computer skill; deleting the virus saves Redmond Barrens and pays 50,000 nuyen.",
        unlock: Any(&[Done("side-06"), Is(Tip(95))]),
        complete: Some(Is(Tip(95))),
    },
];

#[cfg(test)]
mod tests {
    #[test]
    fn the_goals_are_whole() {
        shared::goals::check(super::GOALS);
    }
}
