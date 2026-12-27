#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-only
"""Makes the archive for a card's roms/ports: package.py <the built program> <archive>

The archive is reproducible: the times in it are fixed. It has no links, which exFAT does not support."""

import pathlib
import sys
import zipfile

here = pathlib.Path(__file__).resolve().parent
native = here.parent
program, archive = map(pathlib.Path, sys.argv[1:3])
files = {
    "MD Companion.sh": here / "package/MD Companion.sh",
    "MDCompanion/LICENSE.txt": native / "licences/GPL-3.0.txt",
    "MDCompanion/NOTICES.txt": native / "NOTICES.txt",
    "MDCompanion/README.txt": here / "package/README.txt",
    "MDCompanion/mdcompanion": program,
}
if program.read_bytes()[:20][18:] != b"\xb7\x00":
    sys.exit(f"{program} is no program for 64-bit ARM")
if str(pathlib.Path.home()).encode() in program.read_bytes():
    sys.exit(f"{program} names your own folders: build it with the flags in BUILD.txt")
with zipfile.ZipFile(archive, "x", zipfile.ZIP_DEFLATED) as out:
    for name, source in files.items():
        entry = zipfile.ZipInfo(name, (2026, 1, 1, 0, 0, 0))
        entry.create_system = 3
        entry.external_attr = (0o755 if name.endswith((".sh", "mdcompanion")) else 0o644) << 16
        entry.compress_type = zipfile.ZIP_DEFLATED
        out.writestr(entry, source.read_bytes())
