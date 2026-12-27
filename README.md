<img align="right" width="96" height="96" alt="MD Companion" src="docs/icon.png">

# MD Companion

**A free, open-source Mega Drive/Genesis emulator for Android and Windows. Version 0.71 for Android has enhancements or quality of life improvements for 104 games.**

[Downloads](https://github.com/MDCompanion/md-companion/releases) · [Supported games](docs/SUPPORTED-GAMES.md) · [Install and update](docs/INSTALL.md) · [What’s new](docs/CHANGELOG.md)

Windows and desktop Linux have extras for most of the same games. Some panels differ from Android. The [Linux builds](docs/INSTALL.md#experimental-linux-builds) for BananaOS handhelds and x64 PCs are experimental.

## Why does this exist?

This started as a personal project in November 2026. I wanted to play the Mega Drive version of *Starflight* on my PC. I also wanted to build a companion app for it.

I’d seen what [Gold Box Companion](https://gbc.zorbus.net/) could do with the classic *Dungeons & Dragons* games from TSR and SSI. I knew it was possible to pull information straight from a game’s memory in real time, so I tried it with *Starflight*.

That first version was pretty rough, but it was great fun to play with so much more information in front of me.

Then I got my Retroid Pocket Duo. I’ve been using Retroid devices for a while and I’ve had my Pocket Flip 2 for well over a year, but now I had a second screen.

When I saw [GBA DS](https://github.com/kyannon/gba-ds), I thought, “Why not bring the companion to Android?” About a week into development, I came across [RetroDS](https://github.com/iosue-iulianus/retro-ds) and knew there was some interest in this sort of thing in the community.

Why 0.70? Because although it was the first public release, it was the 70th version of the app I’d made and tested since I started.

I’m a full-time, professional game developer. I am all for AI-assisted development, coding and bug fixing with human oversight and steering. I used AI tools extensively throughout the development and testing of MD Companion.

## What kind of enhancements are there?

For the first release I picked a bunch of my favourite games, along with a few I always wanted to play but never really had the chance to get into back in the ’90s when I had my Mega Drive.

**Phantasy Star IV** has probably had the most work:

* You can play in the original aspect ratio or in widescreen, with several zoom levels.
* On the second screen you can drag the map around, pinch to zoom and hide places you haven’t explored yet.
* In battle, you can see your party’s commands alongside each enemy’s health and the weaknesses you’ve discovered.
* One thing I’m very happy to finally have in a *Phantasy Star* game is the shop comparison. Highlight an item you are thinking of buying and you can see what each character would gain or lose before you spend any meseta.
* There's also the option to walk twice as fast because back in the day traversal was sometimes extremely slow in these old JRPGs.
* You can also reduce the grind by changing the rate at which random encounters happen and proportionately increasing the experience and meseta rewards. Boss rewards stay the same.

Some enhancements to other games:

- **Desert Strike** has a live map that follows your helicopter and shows mission objectives, fuel, ammunition and other pickups. You can switch between a simple map and the game’s own artwork.
- In **Ecco the Dolphin**, zoom out to see the whole level and plan your route through the caves. Tap **Tip** for advice when you’re running low on air or health.
- You can play **Dune: The Battle for Arrakis** by touch. Tap a unit, then tap where you want it to go or which enemy to attack. You can also choose what to build and where to put it.

An optional time-saver in **Starflight**, **Shining Force II** and a few other games is being able to type a name on the device’s keyboard. Tap **Done** and MD Companion speeds up to do the name entry on the Mega Drive for you.

Most games have **Tweaks** you can mix and match.

You can try games that aren’t on the list too. MD Companion has its own emulator core. If it doesn’t recognise your ROM, it’ll try to run it without game-specific panels.

## Getting started

You’ll need your own Mega Drive or Genesis ROMs. Most ZIP and 7z files can stay compressed.

- **Android 11 or later, 64-bit ARM** — Open the APK on your device. If you’re on 0.70, choose **Update**.<br>If Android asks you to uninstall, stop. If your device doesn’t meet these requirements, keep [0.70](https://github.com/MDCompanion/md-companion/releases/tag/v0.70) installed.
- **Windows x64** — Extract the portable ZIP and open `MDCompanion.exe`. To [update from 0.70](docs/INSTALL.md#desktop-saves), close the app and extract the ZIP into the folder containing `MDCompanion.exe`. Choose **Replace the files** when asked.

On Android and Windows, choose **Add games**, tick the ones you want and choose **Add selected**.

## Do I need two screens?

No. I’ve tested some of these games on my Retroid Pocket Flip 2. The same panels you’d see on the Duo’s lower screen appear over the game on single-screen devices. By default, the game pauses until you close the panel.

On Android 0.71 you can also keep the panels beside the game. Choose **Display → Second screen → Panels → Beside the game**.

On a single-screen Android handheld, tap L2 or R2 to open a panel and flick through the others. B closes the panel or cancels an open prompt first. On a touchscreen, tap the panel button.

On Windows, press **F9** for a panel over the game. On Windows and desktop Linux, choose **Display → Second screen → Panels → In its own window** for a window you can move.

Where widescreen is available, **Fill** shows more of the level by default. For the original Mega Drive view, choose **Display → View → Original**.

## Backing up your saves

On Android, [export your saves](docs/INSTALL.md#export-your-saves) before moving to another device, uninstalling the app or clearing its storage. You don’t need to do this for a normal update.

## Feedback and source

If you spot a bug, open an issue and I’ll try to get to it. Let me know which game you were playing and on what device.

GitHub issues are public. If you attach a test report, read it first. It can include your ROM’s filename.

If there’s a game you’d love me to work on, what would you put on the second screen? What tweaks or quality of life improvements would you like?

<details>
<summary>Building MD Companion and contributing</summary>

Android and BananaOS use the native Rust code in `native`. Windows and desktop Linux use TypeScript and Electron. For the exact 0.70 source, use the [v0.70 tag](https://github.com/MDCompanion/md-companion/tree/v0.70).

For the TypeScript version, use Node.js 24.24.0 or later. Run `npm ci` from the project folder, then `npm start` to open the player in your browser.

- **Windows** — Run `npm run desktop` to try the app. To make a portable ZIP, run `npm run desktop:pack -- --out=release --zip` with a new or empty `release` folder.
- **Desktop Linux x64** — Run `npm run desktop:pack -- --linux` to make a `.tar.gz` archive.
- **Android and BananaOS** — [`native/BUILD.txt`](native/BUILD.txt) lists what you need and the commands.
- **Tests** — Run `cargo test --release` in `native`, and `npm test` for the TypeScript parts. Game tests are skipped if the ROM they need is missing.

If you’re planning a big change, open an issue first. Tell me what you changed, how you tested it and where you used AI tools. Please review the code yourself. Only submit work you can share under GPL-3.0-only. Keep third-party credits intact and leave out ROMs, game assets, saves and personal information.

</details>

Copyright © 2026 The MD Companion authors · [GNU GPL version 3 only](LICENSE) · [Third-party credits](docs/THIRD_PARTY.md)
