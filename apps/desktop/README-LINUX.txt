MD Companion for Linux (x64)

Experimental. It has not been tried on a real Linux PC yet. Keep a copy of your saves.
It may not start. If something goes wrong, please tell us: see CONTACT at the end.


START

1. Unpack the archive into a folder you may write to, such as one in your home folder.
   Nothing is installed.
2. Open the "MD Companion" folder and double-click MDCompanion.
   Or open a terminal in that folder and type:

       ./MDCompanion

3. Choose Add games. It looks in the ROMs folder beside the program; Change ROM folder picks
   another. Tick the games you want, then choose Add selected. No games come with the program.


YOUR FILES

The first start makes these beside MDCompanion:

    mdcompanion.cfg   a small text file that names the three folders below
    ROMs              a place for your ROM files; you may choose another folder
    Saves             your saves. Copy this folder to keep them safe.
    Settings          your settings

For a newer version, first copy the whole "MD Companion" folder somewhere safe. Then unpack
the new archive over the old folder. Your files stay.
Or unpack it into a new folder beside the old one: MD Companion then asks if it should bring
your saves over. The old folder stays as it is.


THE PANELS ON A SECOND SCREEN

1. In the game's menu, choose Display, then Second screen, and set Panels to
   "In its own window".
2. Drag that window to your other screen.
3. Click in it, then press F11 for full screen. F11 again goes back.
   On some laptops it is Fn and F11.

On many Linux desktops (those that use Wayland) a program may not place its own windows, so
the panels open as an ordinary window and you move them yourself.


IF IT DOES NOT START

Open a terminal in the "MD Companion" folder, type ./MDCompanion and copy the message. Take
out your user name and any folder names. Then send it (see CONTACT) with the name and version
of your Linux.

If the message says a file ending in .so cannot be opened, a package is missing. These are
the ones it needs, by their names in Ubuntu 24.04. Most desktops have them already:

    libnss3  libgtk-3-0t64  libasound2t64  libgbm1  libcups2t64  libatspi2.0-0t64
    libxkbcommon0

Older Ubuntu versions have the same names without "t64" at the end.


IF THE MESSAGE NAMES THE SANDBOX

The sandbox is a wall around the part of the program that draws pages, so that a fault there
cannot reach your files. The program does not run without it. Ubuntu 23.10 and later may stop
a program that was unpacked from an archive from building that wall.

The safe way is to allow it for this one program, with an AppArmor profile. AppArmor is the
part of Ubuntu that decides this. You need your administrator password.

1. Make a text file named mdcompanion with the lines below. Change the path in the "profile"
   line to where your MDCompanion file is. Keep the quotation marks.

abi <abi/4.0>,
include <tunables/global>

profile mdcompanion "/home/yourname/MD Companion/MDCompanion" flags=(unconfined) {
  userns,
  include if exists <local/mdcompanion>
}

2. In a terminal in the folder with that text file, type:

       sudo cp mdcompanion /etc/apparmor.d/mdcompanion
       sudo apparmor_parser -r /etc/apparmor.d/mdcompanion

3. Start MDCompanion again. If you move the folder, change the path and do step 2 again.

Any program put at that exact path gets the same permission, so keep the folder your own.
Do not switch the protection off for the whole computer, and do not start the program with
its sandbox switched off. If this does not help, ask first (see CONTACT).

This follows Chromium's own page:
https://chromium.googlesource.com/chromium/src/+/main/docs/security/apparmor-userns-restrictions.md


THE TEST REPORT

If a game is slow, flickers or looks wrong:

1. In the game's menu, choose Advanced, Test report, Mark this moment (or press F6).
2. Then choose Advanced, Test report, Save report. This makes a plain text file.
3. Open it and read it. Copy only the lines about the problem into your message, and take out
   anything you do not want others to see.

It holds the speed, screen and settings, and no game data or saves. Folder names are taken
out, but the name of a game file can be in it.


CONTACT

If somebody gave you this build to try, answer that person.
Or describe the problem at https://github.com/MDCompanion/md-companion/issues
That page is public: everybody can read what you write there. You need a GitHub account.
Never send games or saves.


LICENCE

MD Companion is free software: see LICENSE.txt. The work of others in it is named in
THIRD_PARTY.md, LICENSE.electron.txt and LICENSES.chromium.html.
