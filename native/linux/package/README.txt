MD Companion for Linux handhelds with two screens
=================================================

An early test version. It has been run on a simulated Anbernic RG DS and RG DS
Plus only, never on a real one. Keep a copy of your saves.

Made for: Anbernic RG DS and RG DS Plus with BananaOS (64-bit ARM).

MD Companion plays your own Mega Drive and Genesis games on the upper screen
and shows maps, status and more on the lower one. No games are included.


Install
-------
1. Put the memory card in a computer.
2. Unpack this archive into the folder roms/ports on the card. You then have
   roms/ports/MD Companion.sh and the folder roms/ports/MDCompanion.
3. Your games go into roms/megadrive. All of them are in the list, also those
   in roms/megadrive on a second card.
4. On the handheld, open Ports and start MD Companion.


Playing
-------
- A chooses, B goes back, by the letters on the handheld.
- F opens the menu, and so does Select. F + Start leaves MD Companion.
- Select + R1 saves a state, Select + L1 loads it.
- The lower screen is worked by touch.


Saves
-----
- Saves, states and settings are in roms/ports/MDCompanion, in the folders
  saves and own. Copy both to keep them safe.
- A game's own save reaches the card within about two seconds. Wait that long
  after saving before you close the lid.
- To update, unpack the newer archive over the old one. Your saves stay.
- To remove it, delete "MD Companion.sh" and the folder MDCompanion.


If it does not start, or something looks wrong
----------------------------------------------
Please send roms/ports/MDCompanion/MDCompanion.log (the time before that:
MDCompanion.old.log), with what you saw. In a game, Menu > Advanced > Test
report writes a report into the same folder. Both can hold the names of your
game files. Please never send games or saves.


Licences
--------
MD Companion: LICENSE.txt. Work it builds on: NOTICES.txt, and every licence in
full under Menu > Advanced > About > Licences.
