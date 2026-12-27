// The games this project has a module for. Pure.
//
// The server and the tools ask here which module goes with a ROM. `path` is where the module
// lies in the repository, so that the browser page can be told which file to load.

import { NO_GAME } from "../machine/src/game.ts";
import type { GameIdentity, GameModule } from "../machine/src/game.ts";
import { game as phantasyStar4 } from "./phantasy-star-4/module.ts";
import { game as phantasyStar2 } from "./phantasy-star-2/module.ts";
import { game as phantasyStar3 } from "./phantasy-star-3/module.ts";
import { game as gauntlet4 } from "./gauntlet-4/module.ts";
import * as catalogue from "./catalogue/games.ts";
import { pagePanels as sonicOnePanels } from "./sonic-1/pagepanels.ts";
import { game as sonic1 } from "./sonic-1/module.ts";
import { game as sonic2 } from "./sonic-2/module.ts";
import { pagePanels as sonic2Panels } from "./sonic-2/companion/pagepanels.ts";
import { game as shinobi3 } from "./shinobi-3/module.ts";
import { pagePanels as sonic3kPanels } from "./sonic-3k/companion/pagepanels.ts";
import { game as sonic3k } from "./sonic-3k/module.ts";
import { game as shiningForce2 } from "./shining-force-2/module.ts";
import { pagePanels as kidPanels } from "./kid-chameleon/companion/pagepanels.ts";
import { game as kidChameleon } from "./kid-chameleon/module.ts";
import { game as faeryTale } from "./faery-tale-adventure/module.ts";
import { pagePanels as faeryTalePanels } from "./faery-tale-adventure/companion/pagepanels.ts";
import { game as lemmings } from "./lemmings/module.ts";
import { pagePanels as lemmingsPanels } from "./lemmings/companion/pagepanels.ts";
import { game as lemmings2 } from "./lemmings-2/module.ts";
import { pagePanels as lemmings2Panels } from "./lemmings-2/companion/pagepanels.ts";
import { game as cannonFodder } from "./cannon-fodder/module.ts";
import { pagePanels as cannonFodderPanels } from "./cannon-fodder/companion/pagepanels.ts";
import { game as humans } from "./the-humans/module.ts";
import { pagePanels as humansPanels } from "./the-humans/companion/pagepanels.ts";
import { game as landstalker } from "./landstalker/module.ts";
import { pagePanels as landstalkerPanels } from "./landstalker/companion/pagepanels.ts";
import { game as eccoTides } from "./ecco-tides-of-time/module.ts";
import { game as eccoJr } from "./ecco-jr/module.ts";
import { pagePanels as eccoJrPanels } from "./ecco-jr/companion/pagepanels.ts";
import { game as monsterWorld } from "./wonder-boy-in-monster-world/module.ts";
import { pagePanels as ysPanels } from "./ys-3/status.ts";
import { game as ys3 } from "./ys-3/module.ts";
import { game as desertStrike } from "./desert-strike/module.ts";
import { game as jungleStrike } from "./jungle-strike/module.ts";
import { game as ecco } from "./ecco-the-dolphin/module.ts";
import { pagePanels as eccoPanels } from "./ecco-the-dolphin/companion/pagepanels.ts";
import { pagePanels as eccoTidesPanels } from "./ecco-tides-of-time/companion/pagepanels.ts";
import { pagePanels as crackPanels } from "./crack-down/companion/pagepanels.ts";
import { game as crackDown } from "./crack-down/module.ts";
import { game as greendog } from "./greendog/module.ts";
import { pagePanels as gunstarPanels } from "./gunstar-heroes/companion/pagepanels.ts";
import { game as gunstarHeroes } from "./gunstar-heroes/module.ts";
import { game as mightAndMagic2 } from "./might-and-magic-2/module.ts";
import { game as battletech } from "./battletech/module.ts";
import { pagePanels as roloPanels } from "./rolo-to-the-rescue/companion/pagepanels.ts";
import { game as rolo } from "./rolo-to-the-rescue/module.ts";
import { game as castlevaniaBloodlines } from "./castlevania-bloodlines/module.ts";
import { game as dune } from "./dune/module.ts";
import { pagePanels as ddPanels } from "./dd-warriors-eternal-sun/companion/pagepanels.ts";
import { game as ddWarriors } from "./dd-warriors-eternal-sun/module.ts";
import { game as strider } from "./strider/module.ts";
import { pagePanels as striderPanels } from "./strider/companion/pagepanels.ts";
import { pagePanels as riskyWoodsPanels } from "./risky-woods/companion/pagepanels.ts";
import { game as riskyWoods } from "./risky-woods/module.ts";
import { game as ristar } from "./ristar/module.ts";
import { pagePanels as ristarPanels } from "./ristar/companion/pagepanels.ts";
import { pagePanels as fantasiaPanels } from "./fantasia/companion/pagepanels.ts";
import { game as fantasia } from "./fantasia/module.ts";
import { pagePanels as hookPanels } from "./hook/companion/pagepanels.ts";
import { game as hook } from "./hook/module.ts";
import { pagePanels as jamesPond2Panels } from "./james-pond-2/companion/pagepanels.ts";
import { game as jamesPond2 } from "./james-pond-2/module.ts";
import { pagePanels as rockNRollRacingPanels } from "./rock-n-roll-racing/companion/pagepanels.ts";
import { game as rockNRollRacing } from "./rock-n-roll-racing/module.ts";
import { game as rocketKnightAdventures } from "./rocket-knight-adventures/module.ts";
import { pagePanels as rocketKnightAdventuresPanels } from "./rocket-knight-adventures/pagepanels.ts";
import { game as ringsOfPower } from "./rings-of-power/module.ts";
import { game as shadowrun } from "./shadowrun/module.ts";
import { game as tazMania } from "./taz-mania/module.ts";
import { pagePanels as quackPanels } from "./quackshot/pagepanels.ts";
import { game as quackShot } from "./quackshot/module.ts";
import { game as bart } from "./bart-vs-the-space-mutants/module.ts";
import { pagePanels as tinyPanels } from "./tiny-toon-busters-hidden-treasure/pagepanels.ts";
import { game as tinyToon } from "./tiny-toon-busters-hidden-treasure/module.ts";
import { pagePanels as godsPanels } from "./gods/companion/pagepanels.ts";
import { game as gods } from "./gods/module.ts";
import { game as fantasticDizzy } from "./fantastic-dizzy/module.ts";
import { game as aladdin } from "./aladdin/module.ts";
import { game as starflight } from "./starflight/module.ts";
import { game as beyondOasis } from "./beyond-oasis/module.ts";
import { game as shiningInTheDarkness } from "./shining-in-the-darkness/module.ts";
import { game as swordOfVermilion } from "./sword-of-vermilion/module.ts";
import { game as lightCrusader } from "./light-crusader/module.ts";
import { game as aerobiz } from "./aerobiz/module.ts";
import { pagePanels as aerobizPanels } from "./aerobiz/companion/pagepanels.ts";
import { game as speedball2 } from "./speedball-2/module.ts";
import { pagePanels as speedball2Panels } from "./speedball-2/companion/pagepanels.ts";
import { game as aerobizSupersonic } from "./aerobiz-supersonic/module.ts";
import { game as shiningForce } from "./shining-force/module.ts";
import { game as herzogZwei } from "./herzog-zwei/module.ts";
import { game as spaceHarrier2 } from "./space-harrier-2/module.ts";
import { pagePanels as monsterLairPanels } from "./wonder-boy-3-monster-lair/companion/pagepanels.ts";
import { game as monsterLair } from "./wonder-boy-3-monster-lair/module.ts";
import { pagePanels as ghoulsNGhostsPanels } from "./ghouls-n-ghosts/companion/pagepanels.ts";
import { game as ghoulsNGhosts } from "./ghouls-n-ghosts/module.ts";
import { pagePanels as alexKiddPanels } from "./alex-kidd-enchanted-castle/companion/pagepanels.ts";
import { game as alexKidd } from "./alex-kidd-enchanted-castle/module.ts";
import { game as alien3 } from "./alien-3/module.ts";
import { pagePanels as alien3Panels } from "./alien-3/pagepanels.ts";
import { game as themePark } from "./theme-park/module.ts";
import { pagePanels as themeParkPanels } from "./theme-park/pagepanels.ts";
import { game as toejamAndEarl } from "./toejam-and-earl/module.ts";
import { pagePanels as toejamAndEarlPanels } from "./toejam-and-earl/pagepanels.ts";
import { game as monsterWorld4 } from "./monster-world-4/module.ts";
import { pagePanels as monsterWorld4Panels } from "./monster-world-4/pagepanels.ts";
import { game as centy } from "./crusader-of-centy/module.ts";
import { game as contraHardCorps } from "./contra-hard-corps/module.ts";
import { pagePanels as contraHardCorpsPanels } from "./contra-hard-corps/status.ts";
import { pagePanels as castlePanels } from "./castle-of-illusion/status.ts";
import { game as castleOfIllusion } from "./castle-of-illusion/module.ts";
import { pagePanels as alienSoldierPanels } from "./alien-soldier/companion/pagepanels.ts";
import { game as alienSoldier } from "./alien-soldier/module.ts";
import { pagePanels as chakanPanels } from "./chakan/companion/pagepanels.ts";
import { pagePanels as alisiaDragoonPanels } from "./alisia-dragoon/companion/pagepanels.ts";
import { game as alisiaDragoon } from "./alisia-dragoon/module.ts";
import { game as chakan } from "./chakan/module.ts";
import { pagePanels as microMachinesPanels } from "./micro-machines/companion/pagepanels.ts";
import { game as microMachines } from "./micro-machines/module.ts";
import { pagePanels as newZealandStoryPanels } from "./new-zealand-story/companion/pagepanels.ts";
import { game as newZealandStory } from "./new-zealand-story/module.ts";
import { pagePanels as chuckRockPanels } from "./chuck-rock/companion/pagepanels.ts";
import { game as chuckRock } from "./chuck-rock/module.ts";
import { pagePanels as chuckRock2Panels } from "./chuck-rock-2/companion/pagepanels.ts";
import { game as chuckRock2 } from "./chuck-rock-2/module.ts";
import { pagePanels as revengeOfShinobiPanels } from "./revenge-of-shinobi/companion/pagepanels.ts";
import { game as revengeOfShinobi } from "./revenge-of-shinobi/module.ts";
import { pagePanels as spinballPanels } from "./sonic-spinball/companion/pagepanels.ts";
import { game as sonicSpinball } from "./sonic-spinball/module.ts";
import { pagePanels as jurassicParkPanels } from "./jurassic-park/companion/pagepanels.ts";
import { game as jurassicPark } from "./jurassic-park/module.ts";
import { pagePanels as crueBallPanels } from "./crue-ball/companion/pagepanels.ts";
import { game as crueBall } from "./crue-ball/module.ts";
import { pagePanels as shadowDancerPanels } from "./shadow-dancer/companion/pagepanels.ts";
import { game as shadowDancer } from "./shadow-dancer/module.ts";
import { pagePanels as rangerXPanels } from "./ranger-x/companion/pagepanels.ts";
import { game as rangerX } from "./ranger-x/module.ts";
import { pagePanels as galahadPanels } from "./legend-of-galahad/companion/pagepanels.ts";
import { game as legendOfGalahad } from "./legend-of-galahad/module.ts";
import { pagePanels as terminatorPanels } from "./the-terminator/companion/pagepanels.ts";
import { game as theTerminator } from "./the-terminator/module.ts";
import { pagePanels as robocopPanels } from "./robocop-versus-the-terminator/companion/pagepanels.ts";
import { game as robocop } from "./robocop-versus-the-terminator/module.ts";
import { pagePanels as worldPanels } from "./world-of-illusion/status.ts";
import { pagePanels as vectormanPanels } from "./vectorman/companion/pagepanels.ts";
import { game as vectorman } from "./vectorman/module.ts";
import { game as worldOfIllusion } from "./world-of-illusion/module.ts";
import { pagePanels as rescuePanels } from "./asterix-and-the-great-rescue/companion/pagepanels.ts";
import { pagePanels as bramStokersDraculaPanels } from "./bram-stokers-dracula/companion/pagepanels.ts";
import { game as bramStokersDracula } from "./bram-stokers-dracula/module.ts";
import { pagePanels as bubsyPanels } from "./bubsy/companion/pagepanels.ts";
import { game as bubsy } from "./bubsy/module.ts";
import { pagePanels as bubsy2Panels } from "./bubsy-2/companion/pagepanels.ts";
import { game as bubsy2 } from "./bubsy-2/module.ts";
import { game as buckRogers } from "./buck-rogers/module.ts";
import { pagePanels as buckRogersPanels } from "./buck-rogers/companion/pagepanels.ts";
import { game as asterixAndTheGreatRescue } from "./asterix-and-the-great-rescue/module.ts";
import { pagePanels as vikingsPanels } from "./the-lost-vikings/pagepanels.ts";
import { game as theLostVikings } from "./the-lost-vikings/module.ts";
import { pagePanels as axePanels } from "./golden-axe/status.ts";
import { game as goldenAxe } from "./golden-axe/module.ts";
import { pagePanels as axe2Panels } from "./golden-axe-2/status.ts";
import { game as goldenAxe2 } from "./golden-axe-2/module.ts";
import { pagePanels as axe3Panels } from "./golden-axe-3/status.ts";
import { game as goldenAxe3 } from "./golden-axe-3/module.ts";
import { pagePanels as streetsOfRagePanels } from "./streets-of-rage/status.ts";
import { game as streetsOfRage } from "./streets-of-rage/module.ts";
import { game as thunderForce2 } from "./thunder-force-2/module.ts";
import { pagePanels as thunderForce2Panels } from "./thunder-force-2/status.ts";
import { pagePanels as streetsOfRage2Panels } from "./streets-of-rage-2/status.ts";
import { game as streetsOfRage2 } from "./streets-of-rage-2/module.ts";
import { pagePanels as thunderForce3Panels } from "./thunder-force-3/status.ts";
import { game as thunderForce3 } from "./thunder-force-3/module.ts";
import { pagePanels as streetsOfRage3Panels } from "./streets-of-rage-3/status.ts";
import { game as streetsOfRage3 } from "./streets-of-rage-3/module.ts";
import { game as xMen2 } from "./x-men-2/module.ts";
import { game as comixZone } from "./comix-zone/module.ts";
import { pagePanels as phantasyStar4Panels } from "./phantasy-star-4/companion/pagepanels.ts";
import { pagePanels as shiningForce2Panels } from "./shining-force-2/companion/pagepanels.ts";
import { pagePanels as mightAndMagic2Panels } from "./might-and-magic-2/companion/pagepanels.ts";
import { pagePanels as phantasyStar2Panels } from "./phantasy-star-2/companion/pagepanels.ts";
import { pagePanels as phantasyStar3Panels } from "./phantasy-star-3/companion/pagepanels.ts";
import { pagePanels as desertStrikePanels } from "./desert-strike/companion/pagepanels.ts";
import { pagePanels as jungleStrikePanels } from "./jungle-strike/companion/pagepanels.ts";
import { pagePanels as battletechPanels } from "./battletech/companion/pagepanels.ts";
import { pagePanels as dunePanels } from "./dune/companion/pagepanels.ts";
import { pagePanels as gauntlet4Panels } from "./gauntlet-4/companion/pagepanels.ts";
import { pagePanels as fantasticDizzyPanels } from "./fantastic-dizzy/companion/pagepanels.ts";
import { pagePanels as shadowrunPanels } from "./shadowrun/companion/pagepanels.ts";
import { pagePanels as starflightPanels } from "./starflight/companion/pagepanels.ts";
import { pagePanels as beyondOasisPanels } from "./beyond-oasis/companion/pagepanels.ts";
import { pagePanels as centyPanels } from "./crusader-of-centy/companion/pagepanels.ts";
import { pagePanels as shiningInTheDarknessPanels } from "./shining-in-the-darkness/companion/pagepanels.ts";
import { pagePanels as swordOfVermilionPanels } from "./sword-of-vermilion/companion/pagepanels.ts";
import { pagePanels as monsterWorldPanels } from "./wonder-boy-in-monster-world/companion/pagepanels.ts";
import { pagePanels as bartPanels } from "./bart-vs-the-space-mutants/companion/pagepanels.ts";
import { pagePanels as bloodlinesPanels } from "./castlevania-bloodlines/companion/pagepanels.ts";
import { pagePanels as ringsPanels } from "./rings-of-power/companion/pagepanels.ts";
import { pagePanels as tazPanels } from "./taz-mania/companion/pagepanels.ts";
import { pagePanels as shinobiPanels } from "./shinobi-3/companion/pagepanels.ts";
import { pagePanels as aladdinPanels } from "./aladdin/companion/pagepanels.ts";
import { pagePanels as lightCrusaderPanels } from "./light-crusader/companion/pagepanels.ts";
import { pagePanels as aerobizSupersonicPanels } from "./aerobiz-supersonic/companion/pagepanels.ts";
import { pagePanels as shiningForcePanels } from "./shining-force/companion/pagepanels.ts";
import { pagePanels as herzogZweiPanels } from "./herzog-zwei/companion/pagepanels.ts";
import { pagePanels as xMen2Panels } from "./x-men-2/companion/pagepanels.ts";
import { pagePanels as comixZonePanels } from "./comix-zone/companion/pagepanels.ts";
import type { PagePanels } from "../companion-kit/src/pagepanels.ts";

export interface KnownGame {
  game: GameModule;
  /** The module file, relative to the repository root, with forward slashes. */
  path: string;
  /** The name under which that file exports the module. */
  exported: string;
  /**
   * The file (Node only) that receives the game's companion feed, relative to the repository
   * root, if the game has one. It exports createCompanionHost({ rom, dataDir }), which returns
   * { sink, status() }: see packages/player/server.ts.
   */
  host?: string;
  /**
   * The game's panels fed inside the page (the page host, packages/standalone/pagehost.ts): on
   * Android, and on the PC in the standalone page.
   */
  // biome-ignore lint/suspicious/noExplicitAny: each game has its own views type; the list holds them all
  pagePanels?: PagePanels<any>;
}

export const GAMES: KnownGame[] = [
  {
    game: phantasyStar4,
    path: "packages/games/phantasy-star-4/module.ts",
    exported: "game",
    host: "packages/games/phantasy-star-4/host.ts",
    pagePanels: phantasyStar4Panels,
  },
  {
    game: phantasyStar2,
    path: "packages/games/phantasy-star-2/module.ts",
    exported: "game",
    host: "packages/games/phantasy-star-2/host.ts",
    pagePanels: phantasyStar2Panels,
  },
  {
    game: phantasyStar3,
    path: "packages/games/phantasy-star-3/module.ts",
    exported: "game",
    host: "packages/games/phantasy-star-3/host.ts",
    pagePanels: phantasyStar3Panels,
  },
  { game: gauntlet4, path: "packages/games/gauntlet-4/module.ts", exported: "game", pagePanels: gauntlet4Panels },
  { game: shinobi3, path: "packages/games/shinobi-3/module.ts", exported: "game", pagePanels: shinobiPanels },
  { game: sonic1, pagePanels: sonicOnePanels, path: "packages/games/sonic-1/module.ts", exported: "game" },
  { game: sonic2, path: "packages/games/sonic-2/module.ts", exported: "game", pagePanels: sonic2Panels },
  { game: sonic3k, pagePanels: sonic3kPanels, path: "packages/games/sonic-3k/module.ts", exported: "game" },
  {
    game: shiningForce2,
    path: "packages/games/shining-force-2/module.ts",
    exported: "game",
    host: "packages/games/shining-force-2/host.ts",
    pagePanels: shiningForce2Panels,
  },
  { game: kidChameleon, path: "packages/games/kid-chameleon/module.ts", exported: "game", pagePanels: kidPanels },
  { game: landstalker, path: "packages/games/landstalker/module.ts", exported: "game", pagePanels: landstalkerPanels },
  { game: eccoTides, path: "packages/games/ecco-tides-of-time/module.ts", exported: "game", pagePanels: eccoTidesPanels },
  { game: eccoJr, path: "packages/games/ecco-jr/module.ts", exported: "game", pagePanels: eccoJrPanels },
  { game: monsterWorld, path: "packages/games/wonder-boy-in-monster-world/module.ts", exported: "game", pagePanels: monsterWorldPanels },
  { game: ys3, path: "packages/games/ys-3/module.ts", exported: "game", pagePanels: ysPanels },
  {
    game: desertStrike,
    path: "packages/games/desert-strike/module.ts",
    exported: "game",
    host: "packages/games/desert-strike/host.ts",
    pagePanels: desertStrikePanels,
  },
  {
    game: jungleStrike,
    path: "packages/games/jungle-strike/module.ts",
    exported: "game",
    host: "packages/games/jungle-strike/host.ts",
    pagePanels: jungleStrikePanels,
  },
  { game: ecco, path: "packages/games/ecco-the-dolphin/module.ts", exported: "game", pagePanels: eccoPanels },
  { game: crackDown, pagePanels: crackPanels, path: "packages/games/crack-down/module.ts", exported: "game" },
  { game: greendog, path: "packages/games/greendog/module.ts", exported: "game" },
  { game: gunstarHeroes, path: "packages/games/gunstar-heroes/module.ts", exported: "game", pagePanels: gunstarPanels },
  {
    game: mightAndMagic2,
    path: "packages/games/might-and-magic-2/module.ts",
    exported: "game",
    host: "packages/games/might-and-magic-2/host.ts",
    pagePanels: mightAndMagic2Panels,
  },
  {
    game: battletech,
    path: "packages/games/battletech/module.ts",
    exported: "game",
    host: "packages/games/battletech/host.ts",
    pagePanels: battletechPanels,
  },
  { game: rolo, pagePanels: roloPanels, path: "packages/games/rolo-to-the-rescue/module.ts", exported: "game" },
  { game: castlevaniaBloodlines, path: "packages/games/castlevania-bloodlines/module.ts", exported: "game", pagePanels: bloodlinesPanels },
  { game: dune, path: "packages/games/dune/module.ts", exported: "game", host: "packages/games/dune/host.ts", pagePanels: dunePanels },
  {
    game: ddWarriors,
    pagePanels: ddPanels,
    path: "packages/games/dd-warriors-eternal-sun/module.ts",
    exported: "game",
    host: "packages/games/dd-warriors-eternal-sun/host.ts",
  },
  { game: strider, path: "packages/games/strider/module.ts", exported: "game", pagePanels: striderPanels },
  { game: riskyWoods, path: "packages/games/risky-woods/module.ts", exported: "game", pagePanels: riskyWoodsPanels },
  { game: lemmings, path: "packages/games/lemmings/module.ts", exported: "game", pagePanels: lemmingsPanels },
  { game: lemmings2, path: "packages/games/lemmings-2/module.ts", exported: "game", pagePanels: lemmings2Panels },
  { game: cannonFodder, path: "packages/games/cannon-fodder/module.ts", exported: "game", pagePanels: cannonFodderPanels },
  {
    game: faeryTale,
    path: "packages/games/faery-tale-adventure/module.ts",
    exported: "game",
    pagePanels: faeryTalePanels,
  },
  { game: humans, path: "packages/games/the-humans/module.ts", exported: "game", pagePanels: humansPanels },
  { game: ristar, path: "packages/games/ristar/module.ts", exported: "game", pagePanels: ristarPanels },
  { game: rockNRollRacing, path: "packages/games/rock-n-roll-racing/module.ts", exported: "game", pagePanels: rockNRollRacingPanels },
  { game: hook, path: "packages/games/hook/module.ts", exported: "game", pagePanels: hookPanels },
  { game: jamesPond2, path: "packages/games/james-pond-2/module.ts", exported: "game", pagePanels: jamesPond2Panels },
  { game: fantasia, path: "packages/games/fantasia/module.ts", exported: "game", pagePanels: fantasiaPanels },
  {
    game: rocketKnightAdventures,
    path: "packages/games/rocket-knight-adventures/module.ts",
    exported: "game",
    pagePanels: rocketKnightAdventuresPanels,
  },
  {
    game: ringsOfPower,
    path: "packages/games/rings-of-power/module.ts",
    exported: "game",
    host: "packages/games/rings-of-power/host.ts",
    pagePanels: ringsPanels,
  },
  {
    game: shadowrun,
    path: "packages/games/shadowrun/module.ts",
    exported: "game",
    host: "packages/games/shadowrun/host.ts",
    pagePanels: shadowrunPanels,
  },
  { game: tazMania, path: "packages/games/taz-mania/module.ts", exported: "game", pagePanels: tazPanels },
  { game: quackShot, pagePanels: quackPanels, path: "packages/games/quackshot/module.ts", exported: "game" },
  { game: bart, path: "packages/games/bart-vs-the-space-mutants/module.ts", exported: "game", pagePanels: bartPanels },
  { game: tinyToon, pagePanels: tinyPanels, path: "packages/games/tiny-toon-busters-hidden-treasure/module.ts", exported: "game" },
  { game: gods, path: "packages/games/gods/module.ts", exported: "game", pagePanels: godsPanels },
  {
    game: fantasticDizzy,
    path: "packages/games/fantastic-dizzy/module.ts",
    exported: "game",
    host: "packages/games/fantastic-dizzy/host.ts",
    pagePanels: fantasticDizzyPanels,
  },
  { game: aladdin, path: "packages/games/aladdin/module.ts", exported: "game", pagePanels: aladdinPanels },
  {
    game: beyondOasis,
    path: "packages/games/beyond-oasis/module.ts",
    exported: "game",
    host: "packages/games/beyond-oasis/host.ts",
    pagePanels: beyondOasisPanels,
  },
  {
    game: shiningInTheDarkness,
    path: "packages/games/shining-in-the-darkness/module.ts",
    exported: "game",
    host: "packages/games/shining-in-the-darkness/host.ts",
    pagePanels: shiningInTheDarknessPanels,
  },
  { game: swordOfVermilion, path: "packages/games/sword-of-vermilion/module.ts", exported: "game", pagePanels: swordOfVermilionPanels },
  {
    game: lightCrusader,
    path: "packages/games/light-crusader/module.ts",
    exported: "game",
    host: "packages/games/light-crusader/host.ts",
    pagePanels: lightCrusaderPanels,
  },
  { game: speedball2, path: "packages/games/speedball-2/module.ts", exported: "game", pagePanels: speedball2Panels },
  { game: aerobiz, path: "packages/games/aerobiz/module.ts", exported: "game", pagePanels: aerobizPanels },
  {
    game: aerobizSupersonic,
    path: "packages/games/aerobiz-supersonic/module.ts",
    exported: "game",
    pagePanels: aerobizSupersonicPanels,
  },
  {
    game: shiningForce,
    path: "packages/games/shining-force/module.ts",
    exported: "game",
    pagePanels: shiningForcePanels,
  },
  { game: herzogZwei, path: "packages/games/herzog-zwei/module.ts", exported: "game", pagePanels: herzogZweiPanels },
  { game: xMen2, path: "packages/games/x-men-2/module.ts", exported: "game", pagePanels: xMen2Panels },
  { game: spaceHarrier2, path: "packages/games/space-harrier-2/module.ts", exported: "game" },
  { game: monsterLair, path: "packages/games/wonder-boy-3-monster-lair/module.ts", exported: "game", pagePanels: monsterLairPanels },
  { game: ghoulsNGhosts, path: "packages/games/ghouls-n-ghosts/module.ts", exported: "game", pagePanels: ghoulsNGhostsPanels },
  { game: alexKidd, path: "packages/games/alex-kidd-enchanted-castle/module.ts", exported: "game", pagePanels: alexKiddPanels },
  { game: alien3, path: "packages/games/alien-3/module.ts", exported: "game", pagePanels: alien3Panels },
  { game: themePark, path: "packages/games/theme-park/module.ts", exported: "game", pagePanels: themeParkPanels },
  {
    game: toejamAndEarl,
    path: "packages/games/toejam-and-earl/module.ts",
    exported: "game",
    pagePanels: toejamAndEarlPanels,
  },
  {
    game: monsterWorld4,
    path: "packages/games/monster-world-4/module.ts",
    exported: "game",
    pagePanels: monsterWorld4Panels,
  },
  {
    game: centy,
    path: "packages/games/crusader-of-centy/module.ts",
    exported: "game",
    host: "packages/games/crusader-of-centy/host.ts",
    pagePanels: centyPanels,
  },
  {
    game: contraHardCorps,
    pagePanels: contraHardCorpsPanels,
    path: "packages/games/contra-hard-corps/module.ts",
    exported: "game",
  },
  { game: alienSoldier, path: "packages/games/alien-soldier/module.ts", exported: "game", pagePanels: alienSoldierPanels },
  { game: alisiaDragoon, path: "packages/games/alisia-dragoon/module.ts", exported: "game", pagePanels: alisiaDragoonPanels },
  { game: chakan, path: "packages/games/chakan/module.ts", exported: "game", pagePanels: chakanPanels },
  { game: microMachines, path: "packages/games/micro-machines/module.ts", exported: "game", pagePanels: microMachinesPanels },
  { game: newZealandStory, path: "packages/games/new-zealand-story/module.ts", exported: "game", pagePanels: newZealandStoryPanels },
  { game: chuckRock, path: "packages/games/chuck-rock/module.ts", exported: "game", pagePanels: chuckRockPanels },
  { game: chuckRock2, path: "packages/games/chuck-rock-2/module.ts", exported: "game", pagePanels: chuckRock2Panels },
  { game: revengeOfShinobi, path: "packages/games/revenge-of-shinobi/module.ts", exported: "game", pagePanels: revengeOfShinobiPanels },
  { game: sonicSpinball, path: "packages/games/sonic-spinball/module.ts", exported: "game", pagePanels: spinballPanels },
  { game: jurassicPark, path: "packages/games/jurassic-park/module.ts", exported: "game", pagePanels: jurassicParkPanels },
  { game: crueBall, path: "packages/games/crue-ball/module.ts", exported: "game", pagePanels: crueBallPanels },
  { game: shadowDancer, path: "packages/games/shadow-dancer/module.ts", exported: "game", pagePanels: shadowDancerPanels },
  { game: rangerX, path: "packages/games/ranger-x/module.ts", exported: "game", pagePanels: rangerXPanels },
  { game: legendOfGalahad, path: "packages/games/legend-of-galahad/module.ts", exported: "game", pagePanels: galahadPanels },
  { game: theTerminator, path: "packages/games/the-terminator/module.ts", exported: "game", pagePanels: terminatorPanels },
  { game: robocop, path: "packages/games/robocop-versus-the-terminator/module.ts", exported: "game", pagePanels: robocopPanels },
  {
    game: castleOfIllusion,
    pagePanels: castlePanels,
    path: "packages/games/castle-of-illusion/module.ts",
    exported: "game",
  },
  { game: vectorman, path: "packages/games/vectorman/module.ts", exported: "game", pagePanels: vectormanPanels },
  {
    game: worldOfIllusion,
    pagePanels: worldPanels,
    path: "packages/games/world-of-illusion/module.ts",
    exported: "game",
  },
  {
    game: asterixAndTheGreatRescue,
    pagePanels: rescuePanels,
    path: "packages/games/asterix-and-the-great-rescue/module.ts",
    exported: "game",
  },
  {
    game: theLostVikings,
    pagePanels: vikingsPanels,
    path: "packages/games/the-lost-vikings/module.ts",
    exported: "game",
  },
  {
    game: goldenAxe,
    pagePanels: axePanels,
    path: "packages/games/golden-axe/module.ts",
    exported: "game",
  },
  {
    game: goldenAxe2,
    pagePanels: axe2Panels,
    path: "packages/games/golden-axe-2/module.ts",
    exported: "game",
  },
  {
    game: goldenAxe3,
    pagePanels: axe3Panels,
    path: "packages/games/golden-axe-3/module.ts",
    exported: "game",
  },
  {
    game: streetsOfRage,
    pagePanels: streetsOfRagePanels,
    path: "packages/games/streets-of-rage/module.ts",
    exported: "game",
  },
  {
    game: thunderForce2,
    pagePanels: thunderForce2Panels,
    path: "packages/games/thunder-force-2/module.ts",
    exported: "game",
  },
  {
    game: streetsOfRage2,
    pagePanels: streetsOfRage2Panels,
    path: "packages/games/streets-of-rage-2/module.ts",
    exported: "game",
  },
  {
    game: thunderForce3,
    pagePanels: thunderForce3Panels,
    path: "packages/games/thunder-force-3/module.ts",
    exported: "game",
  },
  {
    game: streetsOfRage3,
    pagePanels: streetsOfRage3Panels,
    path: "packages/games/streets-of-rage-3/module.ts",
    exported: "game",
  },
  { game: comixZone, path: "packages/games/comix-zone/module.ts", exported: "game", pagePanels: comixZonePanels },
  {
    game: buckRogers,
    path: "packages/games/buck-rogers/module.ts",
    exported: "game",
    pagePanels: buckRogersPanels,
  },
  {
    game: bramStokersDracula,
    path: "packages/games/bram-stokers-dracula/module.ts",
    exported: "game",
    pagePanels: bramStokersDraculaPanels,
  },
  { game: bubsy, path: "packages/games/bubsy/module.ts", exported: "game", pagePanels: bubsyPanels },
  { game: bubsy2, path: "packages/games/bubsy-2/module.ts", exported: "game", pagePanels: bubsy2Panels },
  // Kept last: its module test checks that.
  {
    game: starflight,
    path: "packages/games/starflight/module.ts",
    exported: "game",
    host: "packages/games/starflight/host.ts",
    pagePanels: starflightPanels,
  },
];

/**
 * The lines of catalogue/games.ts that stand alone, for games with no module of their own: every
 * generic feature, nothing game-specific. Kept apart from GAMES, whose order and contents other
 * code relies on, and asked after them, so no game with a module answers differently. In title
 * order. A line whose id a module has taken over is left out, so the game is listed once.
 */
export const CATALOGUE: KnownGame[] = Object.entries(catalogue)
  .filter(([, game]) => !GAMES.some((g) => g.game.id === game.id))
  .map(([exported, game]) => ({ game, path: "packages/games/catalogue/games.ts", exported }))
  .sort((a, b) => (a.game.title < b.game.title ? -1 : a.game.title > b.game.title ? 1 : 0));

/**
 * True when the chooser shows the game's product name rather than the cartridge header's title:
 * a catalogue line, or a module made from one (whose header may name another product, as the
 * locked-on Sonic 3 & Knuckles file's names Sonic & Knuckles).
 */
export function namedByProduct(known: KnownGame): boolean {
  return CATALOGUE.includes(known) || Object.values(catalogue).some((line) => line.id === known.game.id);
}

/**
 * True when this module adds something a plain emulator does not: a wide view, at least one
 * Tweak (`houseRules`), right-stick actions, panels or a companion host. A catalogue line has none
 * of these. The chooser lists every game and tags these (copies.ts, featureTag).
 */
export function hasOwnFeatures(known: KnownGame): boolean {
  if (known.game.rightStick) return true;
  return typeof known.game.wideView === "function" || (known.game.houseRules?.length ?? 0) > 0 || !!known.host || !!known.pagePanels;
}

/** Every game this project can list: the ones with modules first, then the catalogue. */
export const ALL_GAMES: KnownGame[] = [...GAMES, ...CATALOGUE];

export const PLAIN: KnownGame = { game: NO_GAME, path: "packages/machine/src/game.ts", exported: "NO_GAME" };

/** The module that recognises this ROM (and what it says about it), or the plain player. */
export function gameFor(rom: Uint8Array): { known: KnownGame; identity: GameIdentity } {
  // One product code can hold another (T-113036 holds 1303): a game that only refuses the copy
  // gives way to one that knows it.
  let refused: { known: KnownGame; identity: GameIdentity } | null = null;
  for (const known of ALL_GAMES) {
    const identity = known.game.identify(rom);
    if (identity.support === "unsupported") refused ??= { known, identity };
    else if (identity.support !== "not-this-game") return { known, identity };
  }
  if (refused) return refused;
  // With one game in the project, its own "this is not it" is the most useful thing to say.
  const identity = GAMES.length === 1 ? GAMES[0].game.identify(rom) : NO_GAME.identify(rom);
  return { known: PLAIN, identity };
}
