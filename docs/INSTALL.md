# Install and update MD Companion

Download MD Companion from [Releases](https://github.com/MDCompanion/md-companion/releases). You’ll need your own Mega Drive or Genesis ROMs.

**Already on 0.70?** Go straight to [Android updates](#update-or-move-to-another-device) or [Windows updates](#desktop-saves).

## First install

- **Android 11 or later, 64-bit ARM** — Open the APK on your device. Allow installs from your browser or file manager if asked.
- **Windows x64** — Extract the whole ZIP to a writable folder. Open `MDCompanion.exe` beside the `App` folder. The app is unsigned, so Windows may warn you the first time.
- **Linux** — See [BananaOS and desktop Linux](#experimental-linux-builds).

## Add your games

- **Android** — Choose **Add games**, pick your ROM folder and allow access if asked.
- **Windows** — Choose **Change ROM folder** or put your games in `ROMs` beside `MDCompanion.exe`. Then choose **Add games**.

Tick your games and choose **Add selected**. Choose **Back to the games** and pick one to play.

Leave your ROMs in place. Most ZIP and 7z files can stay compressed.

**Changing ROMs?** Different editions of the same game can share saves and save slots. Back up your saves before switching editions.

## Experimental Linux builds

### BananaOS on Anbernic RG DS and RG DS Plus

Use the **BananaOS ARM64 ZIP**. The app has only been tested in simulation on this platform.

1. Extract the ZIP into `roms/ports` on your card. You should see `MD Companion.sh` and the `MDCompanion` folder there.
2. Put your games in `roms/megadrive`.
3. Open **Ports → MD Companion**. Your games appear automatically.

Press **F** or **Select** for the menu and **F + Start** to quit. Back up both `saves` and `own` inside `roms/ports/MDCompanion` before updating.

### Desktop Linux x64

Use the **Linux x64 .tar.gz** archive.

1. Extract the archive into a writable folder, such as your home folder.
2. Open the **MD Companion** folder and run `./MDCompanion` in a terminal there.
3. Put your games in `ROMs` beside the program or choose **Change ROM folder**. Choose **Add games**, tick the games you want and choose **Add selected**.

If it won’t start, see `README-LINUX.txt` in the same folder.

## Update or move to another device

**Android** — 0.71 requires Android 11 or later and 64-bit ARM. If your device doesn’t meet both requirements, keep [0.70](https://github.com/MDCompanion/md-companion/releases/tag/v0.70) installed. Your saves stay with it.

On your device, open the new APK and choose **Update**.

The app brings over your saves, game list and app settings on first launch. This can take a few seconds. If 0.70 didn’t recognise a game, you’ll need to set any custom options for that game again.

If you have saves under both the game’s name and the ROM’s checksum, the autosaves under the checksum stay stored separately.

**If Android asks you to uninstall, stop.** Uninstalling or clearing app storage deletes the saves stored in the app.

**Shared saves on Android** — Let both devices sync before switching from one to the other. If you play on both while offline, an older autosave can take priority when they sync. The app keeps a separate copy of the cartridge save in this case, but not the autosaves.

### Desktop saves

**Updating on Windows** — Close MD Companion. Extract the 0.71 ZIP into your existing MD Companion folder, the one with `MDCompanion.exe` in it, and choose **Replace the files** when asked. Open `MDCompanion.exe` as usual. Your saves, settings and games stay in place.

**Prefer a separate folder?** Extract 0.71 beside the old folder. On first launch, check the folder named under **Bring your saves over?** and choose **Yes, bring them over**. If 0.70 is still open, close it and choose **Try again**. When you see **Your saves are here**, choose **Start MD Companion**.

This copies saves, play time, settings, the game list and game files. The old folder stays unchanged. Allow room for a second copy of your games. If the app reports there wasn’t enough space for them, keep the old folder.

Either folder can also be inside the other, or one folder deeper. If the folders are far apart or you chose **No, start fresh**, close the app and extract 0.71 over the old installation instead.

If you used a frontend that stored your 0.70 saves in its own folder, 0.71 can only find them if that folder is nearby. If progress is missing, keep the original folders intact and check before saving again.

On Windows and desktop Linux, keep the `Settings` folder private. It can contain the full path to the app on your computer.

### Export your saves

On Android, use this if you’re moving to another device, uninstalling the app or clearing its storage. Save your progress first. From the game list, choose **Export or import saves → Export saves**.

The `.json` file includes saves, save states, settings and explored maps. Copy it across if you’re switching devices.

### Restore a backup

On Android, follow these steps.

1. Choose **Export or import saves** from the game list or **Import saves** on the **Add games** screen.
2. Choose **Import saves** on the next screen. Select your `.json` file, check what it’ll replace and choose **Import**.
3. [Add your games](#add-your-games) if needed.

**Load save states with the same ROM.** A different region or revision can freeze the game. Some states need the app version that created them.
