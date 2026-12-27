// Buck Rogers: Countdown to Doomsday: what the team has been asked to do, how far it has come and which
// places it can fly to, from the game's own story marks in work RAM. It holds spoilers: `now` says no
// more than the game has told; `way` and `missed` reach the player only at a tap. In our own words. Pure.
//
// Which mark goes with which scene was read from the game's scripts, unpacked by its own loader.

import { AREA } from "./facts.ts";

type Ram = Uint8Array;
interface Step {
  /** The step is done once this holds; the last of a goal has none. */
  done?(r: Ram): boolean;
  now: string;
  way: string;
}
interface Goal {
  id: string;
  title: string;
  open(r: Ram): boolean;
  done(r: Ram): boolean;
  steps: Step[];
  missed: string[];
}

const has = (at: number, bits: number) => (r: Ram) => (r[at] & bits) !== 0;
const isn = (at: number, n: number) => (r: Ram) => r[at] >= n;
const inArea =
  (...areas: number[]) =>
  (r: Ram) =>
    areas.includes(r[AREA]);

// The marks of the main story, each set when its part is done.
export const SPY_SHIP = 0x9824;
export const CERES = 0x9876;
export const TALON = 0x9877;
export const MARS = 0x9855;
export const VENUS = 0x98b0;
export const WEAPON = 0x98c3;
const TO_BRIEF = 0x9806;
const always = () => true;

/** The story in its order: the first that is not done is the one in hand. */
const STORY: Goal[] = [
  {
    id: "spaceport",
    title: "Save Chicagorg",
    open: always,
    done: (r) => r[AREA] !== 0x10,
    steps: [
      {
        now: "The missile defences are down. Switch them on by hand.",
        way: "Go into the west building by its door at the east side, along the south corridor to the east building, then north to the door for staff only. Heal and ready weapons before you open it. Charge the technician: shots can wreck the panel. Then smother his grenade.",
      },
    ],
    missed: ["The burning tarmac hurts you. Stay off the squares near the wrecks.", "The canteen in the west building is an ambush."],
  },
  {
    id: "derelict",
    title: "The debris round Earth",
    open: always,
    done: isn(SPY_SHIP, 1),
    steps: [
      {
        done: inArea(0x20, 0x21),
        now: "Take the tug out and look into anything unusual.",
        way: "See headquarters at the west end of Salvation III, buy gear at the depot, then launch from the rocket bay at the east end.",
      },
      {
        done: has(0x9844, 0x40),
        now: "Find out what happened on this ship.",
        way: "Climb the ladders to deck 5. In its computer room a hologram, Scot, asks for help.",
      },
      {
        done: has(0x9844, 0x80),
        now: "Join Scot to the next console.",
        way: "Step to the console beside his, on deck 5.",
      },
      {
        done: has(0x9841, 0x40),
        now: "Find records of how to stop the creatures.",
        way: "Take the small computer in the medical lab on deck 4. Scot reads it at once if he is free, or at his consoles.",
      },
      { done: has(0x9841, 0x80), now: "Find argon.", way: "The tank is in the equipment store on deck 1." },
      { done: has(0x9842, 8), now: "Feed the argon to the air pumps.", way: "The air sampling room is on deck 2, in the south." },
      {
        done: has(0x9848, 4),
        now: "Undo the override in engineering.",
        way: "Engineering is on deck 1. Send whoever is best at piloting to jury-rig it, and stand your ground: the gas works in time. If you run, twelve of them attack.",
      },
      {
        now: "Reach the control room on deck 6.",
        way: "Take the ladders up to deck 6. If a countdown has begun, go straight there: it runs with your steps. Shoot the last creature in the airlock.",
      },
    ],
    missed: [
      "The creatures grow as you wait: with too many steps they come out stronger.",
      "An airshaft joins the decks, but one member may have to fight alone in it.",
      "The robot surgeon on deck 4 takes out brain parasites. It wants a number from the living: a name in a log on deck 3, or on a tape on deck 2.",
      "A rogue can shut the security robots down on deck 5.",
      "The garden on deck 2 holds a plant that kills whoever just watches: attack it.",
    ],
  },
  {
    id: "ceres",
    title: "The asteroid base near Ceres",
    open: always,
    done: isn(CERES, 1),
    steps: [
      {
        done: inArea(0x30, 0x31),
        now: "Search the RAM base near Ceres.",
        way: "Get a briefing, launch, fly to Ceres in the belt and choose the asteroid base.",
      },
      {
        done: has(0x9861, 8),
        now: "Find out what the alarm is about.",
        way: "An official meets you at the dock. A fast talker can pass the team off as the experts he expects: no fight, and the guards let you by.",
      },
      {
        done: inArea(0x31),
        now: "Children are trapped on the lower level.",
        way: "The briefing room is through the north door. Go south to the lift in the south-west; a warrior on the way hands out explosives and ropes.",
      },
      {
        done: has(0x9864, 8),
        now: "Find the children.",
        way: "They hide in the middle of the lower level, in the south half.",
      },
      {
        done: has(0x9864, 0x10),
        now: "Get into the base's computer.",
        way: "You need a keycard: one lies in the room of reflectors in the west, another is in the lab in the south-east.",
      },
      {
        now: "Read the base's computer.",
        way: "The computer room is along the north wall. Put in the keycard; the password is DNA. Then leave by the lift in the south, up the rope, and take the children to the dock in the north-east.",
      },
    ],
    missed: [
      "Fly to the asteroid near Psyche before you finish here: it is gone from the list after.",
      "Behind the barricaded lab door is experience: a demolition charge opens it.",
      "Free the rabbits, heal the poisoned workers upstairs and bring Jim's grandfather: each pays at the dock.",
      "Heal and ready weapons before you leave. A pirate cruiser waits outside.",
    ],
  },
  {
    id: "talon",
    title: "Talon's cruiser",
    open: inArea(0x32),
    done: (r) => r[TALON] !== 0 || r[AREA] !== 0x32,
    steps: [
      {
        done: isn(0x9870, 10),
        now: "You are Talon's prisoners. Get out of the cell.",
        way: "Try to bypass or reprogram the field, or just wait: help comes. Or take up Talon's challenge: win the duel and the team walks free.",
      },
      {
        done: isn(0x9809, 1),
        now: "Get off the ship: the airlock is sealed from engineering.",
        way: "Engineering is the bottom level. First wire the galley on the level above the cells with a demolition charge: it draws the guards away. The armoury on that level is full of gear. Then smash every panel in engineering.",
      },
      { now: "Leave by the boarding tube.", way: "It is on level 2, one above the cells." },
    ],
    missed: [
      "Your friend has hidden charges and stun grenades near the cells.",
      "Leave through the airlock, not by the duel, to learn where Talon keeps his cargo.",
      "Talon and his best armour are on the bridge, the top level. Go after the galley has blown.",
      "Let your friend open the trapped door of Talon's rooms.",
    ],
  },
  {
    id: "mars",
    title: "Gradivus Mons on Mars",
    open: always,
    done: isn(MARS, 1),
    steps: [
      {
        done: isn(0x987e, 1),
        now: "Land on Mars and find out what RAM is after.",
        way: "Fly to Mars and choose the high desert. Win the ship fight, land, and find the walled village. Step forward when challenged. Then seek out the war leader in the main square, clear the town, and find the radio and the explosives in its houses.",
      },
      {
        done: isn(0x987f, 1),
        now: "Meet the desert runners at the blue rock.",
        way: "The rock is in the north of the desert. Take Tuskon with you: desert apes listen to him.",
      },
      {
        done: isn(0x9894, 1),
        now: "Open the base's front gate from inside.",
        way: "You come in by the cellar. Climb the ladder in its south-east, then go to the panel beside the big front doors. Freeing all four cages in the cellar sends the guards running.",
      },
      {
        done: isn(0x9895, 1),
        now: "Destroy the small doomsday laser.",
        way: "Meet Atha on the ground floor: she has the lift open. Ride it up; the controls are north of the laser.",
      },
      {
        now: "Get out before it blows.",
        way: "Warn the desert runners from an intercom first, for more experience. Then leave by the front doors.",
      },
    ],
    missed: [
      "Desert runners respect whoever looks them in the eye and fights.",
      "The cellar store holds stun grenades.",
      "The medical station heals the team when a programmer works it.",
    ],
  },
  {
    id: "venus",
    title: "The RAM base on Venus",
    open: always,
    done: isn(VENUS, 1),
    steps: [
      {
        done: isn(0x98a6, 1),
        now: "Land in the lowlands of Venus and look for the RAM base.",
        way: "Fly to Venus and choose the lowlands. The village is past the acid swamp to the north. At the acid lake let your best in tactics befriend the frogs.",
      },
      {
        done: isn(0x98ac, 1),
        now: "Find the base.",
        way: "The village has clues and helpers; the base lies between two hills far in the south-west. The ruins by the way lead into it too, with a security card.",
      },
      {
        done: isn(0x98af, 1),
        now: "Find out what the base makes.",
        way: "Lowlander scientists are held on floor 3, in the west. They teach you a code.",
      },
      {
        done: isn(0x98af, 2),
        now: "Find Landon, who got away.",
        way: "He hides on floor 4, in the east. Tap the code on the wall there.",
      },
      { now: "Fetch the retinal lockpick.", way: "It is under a floor panel in laboratory 2 on floor 1, in the west." },
    ],
    missed: [
      "The crying child in the village is Landon's son. Take him along: his father gives more.",
      "The bag of frog food in the village shed makes the acid frogs fight for you.",
      "The survivors in the village's north-east want a medical kit. The keys are on the sleeping officer; the code is 683.",
      "The gliders under the ruins blow up with a keycard and a control box, from two rooms there.",
      "Go back to Landon with the lockpick, find the secret door on floor 4 and bring him the scientists.",
      "Wear goggles on Venus: acid blinds.",
    ],
  },
  {
    id: "mercury",
    title: "The doomsday weapon",
    open: always,
    done: isn(WEAPON, 1),
    steps: [
      {
        done: inArea(0x60, 0x61, 0x62),
        now: "Fly to Mariposa Three at Mercury and destroy the weapon.",
        way: "Buy grenades and demolition charges, get your briefing, then choose Mercury and Mariposa Three.",
      },
      {
        done: inArea(0x61, 0x62),
        now: "Find the way into the core.",
        way: "Past the first security gate Wilma takes your passes. Keep away from the other gates and the stock exchange, and make for the core. Talk your way past patrols.",
      },
      {
        done: isn(0x98c7, 3),
        now: "Get past the weapons in the core.",
        way: "Only the Sun King can turn them off. He wants three medallions: copper, silver and gold, one from each level below. Tell him yes each time he asks: you speak French, you are the dancers, you will bring him the weapon.",
      },
      {
        done: inArea(0x62),
        now: "Go up the core to the weapon.",
        way: "From the core choose to go up. Heal first: there is a countdown.",
      },
      {
        done: isn(0x98c4, 1),
        now: "Cut the power before the countdown ends.",
        way: "Take the emergency stairs in the north. The power room is in the west of the weapons level; send your best climber.",
      },
      {
        now: "Set the weapon to destroy itself.",
        way: "With the power cut the weapons control doors open. Hold the room until the count is done.",
      },
    ],
    missed: [
      "Atha is held near Juno. You are told to leave her: nothing stops you going first.",
      "The silver medallion is in a closet: keep searching, three times.",
      "Bring a demolition charge for the escape pod's door.",
    ],
  },
  {
    id: "escape",
    title: "Get off the station",
    open: always,
    done: has(0x985c, 0x20),
    steps: [
      {
        now: "The station is breaking up. Reach an escape pod.",
        way: "Take the stairs to the pod level. Use the console in the pod control centre for clearance, then a pod. A demolition charge opens a pod's door too, at a risk.",
      },
    ],
    missed: [],
  },
];

const inSpaceAge = isn(SPY_SHIP, 1);

const SIDE: Goal[] = [
  {
    id: "dupare",
    title: "Rescue Jason Dupare",
    open: has(0x985a, 0x20),
    done: has(0x985a, 0x10),
    steps: [
      {
        done: has(0x9838, 1),
        now: "He is held in the radium mines on Thule.",
        way: "Choose Thule, then the prison. A programmer can win over the defences at the console in the mine; the cells are in the north-east.",
      },
      { now: "Bring him home.", way: "Land at Salvation III." },
    ],
    missed: ["The mine's rays hurt: do not linger."],
  },
  {
    id: "robeno",
    title: "Justin Robeno's prototype",
    open: (r) => has(0x985b, 0x05)(r) || has(0x985c, 2)(r),
    done: has(0x985b, 0x10),
    steps: [
      { done: has(0x985b, 1), now: "A lone ship fled to Ceres with RAM behind it.", way: "Mingle in the bar at Ceres." },
      { done: has(0x985b, 4), now: "Robeno took a ship to Fortuna.", way: "Mingle in the bar at Fortuna and fight off the guards." },
      {
        done: has(0x985b, 8),
        now: "Take him to the library on Pavonis.",
        way: "Choose Mars, then Pavonis, and search the library. Two big fights follow.",
      },
      { now: "Bring the prototype to Salvation III.", way: "Land at Salvation III." },
    ],
    missed: [],
  },
  {
    id: "canisters",
    title: "Talon's hidden canisters",
    open: isn(TALON, 1),
    done: has(0x9852, 0x20),
    steps: [
      {
        done: has(0x985b, 0x80),
        now: "A man named Garrity on Pallas may know the place.",
        way: "Mingle in the bar at Pallas and pay him.",
      },
      { now: "Talon's base is somewhere in the belt.", way: "Fly to Aurora: the password opens the base." },
    ],
    missed: [],
  },
  {
    id: "asteroid",
    title: "A weak distress signal",
    open: (r) => has(0x985a, 2)(r) && r[CERES] === 0,
    done: isn(0x9850, 1),
    steps: [
      {
        now: "It comes from a small asteroid near Psyche.",
        way: "Dock, clear the mine, then set the explosives in the east room. Give yourself 30 or more, and walk straight back to the ship.",
      },
    ],
    missed: ["The explosives in the east room are yours to keep but for one."],
  },
  {
    id: "listeners",
    title: "Someone listens near Hygeia",
    open: has(0x985a, 0x80),
    done: has(0x9837, 8),
    steps: [
      {
        now: "A base on a small asteroid watches your ship.",
        way: "Choose Hygeia, then the communications centre. Follow its commander from room to room and smash the sets.",
      },
    ],
    missed: ["Look round the west side: grenades are hidden there."],
  },
  {
    id: "wilma",
    title: "Chez Luna on Tycho",
    open: has(0x985a, 8),
    done: has(0x985b, 0x40),
    steps: [
      {
        now: "NEO asks you to visit the restaurant.",
        way: "Choose Earth, then Tycho, and mingle there. Destroy the robot for the woman who speaks to you.",
      },
    ],
    missed: [],
  },
  {
    id: "atha",
    title: "Atha is a prisoner",
    open: has(0x985c, 4),
    done: has(0x9838, 4),
    steps: [
      {
        now: "RAM holds her near Juno. Your orders are to go to Mercury first.",
        way: "Choose Juno, then the rendezvous. You can land there once. Her cage is in the west: listen to the voice for warmer and colder.",
      },
    ],
    missed: [],
  },
];

export interface GoalView {
  id: string;
  title: string;
  now: string;
  way: string;
  missed: string[];
}
export interface GoalsView {
  main: GoalView | null;
  /** Of the story's parts, how many are behind the team, and how many there are. */
  behind: number;
  of: number;
  side: GoalView[];
  /** What the ship can fly to, once it can. */
  places: { at: string; land: string[] }[];
  won: boolean;
}

const view = (g: Goal, r: Ram): GoalView => {
  const step = g.steps.find((s) => !s.done?.(r)) ?? g.steps[g.steps.length - 1];
  return { id: g.id, title: g.title, now: step.now, way: step.way, missed: g.missed };
};

const BRIEF = {
  now: "Report to headquarters: no launch without a briefing.",
  way: "Headquarters is at the west end of Salvation III. Its staff train members there too. Heal at medical and shop first if you like.",
};

/** Where the ship can go, by the marks the game's own list of places asks for. */
function places(r: Ram): GoalsView["places"] {
  const to = (at: string, ...land: (string | false)[]) => ({ at, land: land.filter((l): l is string => l !== false) });
  return [
    to("Mercury", "Hielo", r[CERES] !== 0 && r[MARS] !== 0 && r[VENUS] !== 0 && "Mariposa Three"),
    to("Venus", "New Elysium", "Lowlands"),
    to("Earth", "Salvation III", "Tycho"),
    to("Mars", "Pavonis", "High desert"),
    to("Ceres", "Port", "Asteroid base"),
    to("Vesta", "Port"),
    to("Fortuna", "Port"),
    to("Pallas", "Port"),
    to("Psyche", "Port", r[CERES] === 0 && r[0x9850] !== 1 && has(0x985a, 2)(r) && "Asteroid"),
    to("Juno", "Port", has(0x985c, 4)(r) && !has(0x985c, 8)(r) && "Rendezvous"),
    to("Hygeia", "Port", has(0x985a, 0x80)(r) && "Communications centre"),
    to("Aurora", "Port", has(0x985b, 0x80)(r) && r[TALON] !== 0 && "Talon's base"),
    to("Thule", "Port", has(0x985a, 0x40)(r) && "Prison"),
  ];
}

export function goals(r: Ram): GoalsView {
  const flying = inSpaceAge(r);
  const at = STORY.findIndex((g) => g.open(r) && !g.done(r));
  const main = at < 0 ? null : view(STORY[at], r);
  // At the home station the game lets nobody launch before it has given the next orders.
  if (main && r[AREA] === 0x11 && r[TO_BRIEF] !== 0) Object.assign(main, BRIEF);
  return {
    main,
    behind: STORY.filter((g) => g.id !== "talon" && g.done(r)).length,
    of: STORY.length - 1,
    side: flying ? SIDE.filter((g) => g.open(r) && !g.done(r)).map((g) => view(g, r)) : [],
    places: flying && !isn(WEAPON, 1)(r) ? places(r) : [],
    won: has(0x985c, 0x20)(r),
  };
}

export const allGoals = (): readonly Goal[] => [...STORY, ...SIDE];
